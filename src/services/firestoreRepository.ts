import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  listAll,
  ref,
  uploadBytes,
  type StorageReference,
} from 'firebase/storage';
import type {
  CitizenReport,
  CitizenUser,
  EvidenceMediaType,
  InfractionCategory,
  PayoutChannel,
  ReportComment,
  ReportStatus,
  WithdrawalRecord,
  WithdrawalStatus,
} from '../types/signali';
import {
  getFirebaseDb,
  getFirebaseStorageInstance,
  getFirebaseWebAuth,
  handleFirestoreError,
  hashPasswordClient,
  OperationType,
  sha256HexClient,
  verifyPasswordClient,
} from '../utils/firebaseClient';
import {
  CATEGORY_CATALOG,
  calculateFineDistribution,
  validateCitizenIdentifier,
  validateTunisianCin,
} from '../utils/signaliLogic';

export class FirestoreAppError extends Error {
  readonly code: string;

  constructor(message: string, code = 'FIRESTORE_APP_ERROR') {
    super(message);
    this.name = 'FirestoreAppError';
    this.code = code;
  }
}

export interface AuthorityStats {
  totalUsers: number;
  totalReports: number;
  pendingReports: number;
  validatedReports: number;
  rejectedReports: number;
  totalWithdrawals: number;
  totalCitizenPaidTnd: number;
  totalStateCollectedTnd: number;
}

export interface ResetFirestoreResult {
  clearedUsers: number;
  clearedReports: number;
  clearedComments: number;
  clearedWithdrawals: number;
  clearedLocks: number;
  clearedStorageFiles: number;
}

function isPermissionOrSystemError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    code.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions') ||
    msg.includes('permission_denied')
  );
}

function timestampToMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function mapCitizenDoc(uid: string, data: DocumentData): CitizenUser {
  return {
    id: uid,
    uid,
    firebaseUid: uid,
    fullName: String(data.fullName ?? ''),
    firstName: typeof data.firstName === 'string' ? data.firstName : undefined,
    lastName: typeof data.lastName === 'string' ? data.lastName : undefined,
    birthDate: typeof data.birthDate === 'string' ? data.birthDate : undefined,
    birthPlace: typeof data.birthPlace === 'string' ? data.birthPlace : undefined,
    address: typeof data.address === 'string' ? data.address : undefined,
    cin: String(data.cin ?? ''),
    phone: String(data.phone ?? ''),
    trustScore: Number(data.trustScore ?? 85),
    payoutChannel: (data.payoutChannel as PayoutChannel) ?? 'D17',
    payoutDestination: String(data.payoutDestination ?? ''),
    verified: Boolean(data.verified),
    balanceTnd: Number(data.balanceTnd ?? 0),
    cinRectoPath: typeof data.cinRectoPath === 'string' ? data.cinRectoPath : undefined,
    cinVersoPath: typeof data.cinVersoPath === 'string' ? data.cinVersoPath : undefined,
    cinRectoUrl: typeof data.cinRectoUrl === 'string' ? data.cinRectoUrl : undefined,
    cinVersoUrl: typeof data.cinVersoUrl === 'string' ? data.cinVersoUrl : undefined,
    cinPhotosVerified: Boolean(data.cinPhotosVerified),
    cinPhotosCapturedAt: typeof data.cinPhotosCapturedAt === 'string' ? data.cinPhotosCapturedAt : undefined,
  };
}

function mapReportDoc(id: string, data: DocumentData): CitizenReport & { _sortMs: number } {
  return {
    id,
    citizenId: typeof data.citizenId === 'string' ? data.citizenId : undefined,
    category: (data.category as InfractionCategory) ?? 'circulation',
    subCategory: typeof data.subCategory === 'string' ? data.subCategory : undefined,
    title: String(data.title ?? ''),
    location: String(data.location ?? ''),
    gpsCoords: String(data.gpsCoords ?? ''),
    timestamp: String(data.timestamp ?? ''),
    licensePlate: typeof data.licensePlate === 'string' ? data.licensePlate : undefined,
    note: typeof data.note === 'string' ? data.note : undefined,
    status: (data.status as ReportStatus) ?? 'en_attente',
    totalFineTnd: Number(data.totalFineTnd ?? 0),
    citizenRewardTnd: Number(data.citizenRewardTnd ?? 0),
    evidenceStoragePath: typeof data.evidenceStoragePath === 'string' ? data.evidenceStoragePath : undefined,
    evidenceImage: String(data.evidenceImage ?? ''),
    evidenceMediaType: (data.evidenceMediaType as EvidenceMediaType) ?? 'image',
    rejectionReason: typeof data.rejectionReason === 'string' ? data.rejectionReason : undefined,
    _sortMs: timestampToMs(data.createdAt),
  };
}

function mapWithdrawalDoc(id: string, data: DocumentData): WithdrawalRecord & { _sortMs: number } {
  return {
    id,
    citizenId: typeof data.citizenId === 'string' ? data.citizenId : undefined,
    amountTnd: Number(data.amountTnd ?? 0),
    channel: (data.channel as PayoutChannel) ?? 'D17',
    destination: String(data.destination ?? ''),
    dateLabel: String(data.dateLabel ?? ''),
    status: (data.status as WithdrawalStatus) ?? 'en_cours',
    reference: String(data.reference ?? ''),
    _sortMs: timestampToMs(data.createdAt),
  };
}

function generateId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${prefix}-${hex}`;
}

function normalizePhoneStrict(raw: string): string {
  const compact = raw.replace(/[\s()-]/g, '').trim();
  if (compact.startsWith('00')) return `+${compact.slice(2)}`;
  if (compact.startsWith('+')) return compact;
  if (/^\d{8}$/.test(compact)) return `+216${compact}`;
  return compact;
}

async function deleteStoragePrefixRecursive(prefixRef: StorageReference): Promise<number> {
  let deleted = 0;
  const listing = await listAll(prefixRef);
  for (const item of listing.items) {
    await deleteObject(item);
    deleted += 1;
  }
  for (const folder of listing.prefixes) {
    deleted += await deleteStoragePrefixRecursive(folder);
  }
  return deleted;
}

export const firestoreRepository = {
  async checkSignupAvailability(cin: string, phone: string): Promise<void> {
    const db = getFirebaseDb();
    const cleanCin = cin.trim();
    const cleanPhone = normalizePhoneStrict(phone);
    const phoneHash = await sha256HexClient(cleanPhone);

    try {
      const cinSnap = await getDoc(doc(db, 'cin_locks', cleanCin));
      if (cinSnap.exists()) {
        throw new FirestoreAppError(
          'Un compte Signali existe déjà avec ce numéro de CIN. Utilisez l’onglet Connexion.',
          'CIN_ALREADY_EXISTS'
        );
      }
    } catch (err) {
      if (err instanceof FirestoreAppError) throw err;
      if (isPermissionOrSystemError(err)) {
        handleFirestoreError(err, OperationType.GET, `cin_locks/${cleanCin}`);
      }
      throw err;
    }

    try {
      const phoneSnap = await getDoc(doc(db, 'phone_locks', phoneHash));
      if (phoneSnap.exists()) {
        throw new FirestoreAppError(
          'Ce numéro de téléphone est déjà associé à un compte Signali. Utilisez l’onglet Connexion.',
          'PHONE_ALREADY_EXISTS'
        );
      }
    } catch (err) {
      if (err instanceof FirestoreAppError) throw err;
      if (isPermissionOrSystemError(err)) {
        handleFirestoreError(err, OperationType.GET, `phone_locks/${phoneHash}`);
      }
      throw err;
    }
  },

  async checkCinRegistered(cin: string): Promise<boolean> {
    const db = getFirebaseDb();
    const cleanCin = cin.trim();
    if (!validateTunisianCin(cleanCin).valid) return false;
    try {
      const snap = await getDoc(doc(db, 'cin_locks', cleanCin));
      return snap.exists();
    } catch (err) {
      if (isPermissionOrSystemError(err)) {
        handleFirestoreError(err, OperationType.GET, `cin_locks/${cleanCin}`);
      }
      return false;
    }
  },

  async completeCitizenSignup(params: {
    uid: string;
    phone: string;
    cin: string;
    firstName: string;
    lastName: string;
    birthDate: string;
    birthPlace: string;
    address: string;
    password: string;
    payoutChannel: PayoutChannel;
    payoutDestination: string;
    cinRectoBlob: Blob;
    cinVersoBlob: Blob;
  }): Promise<{
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }> {
    const db = getFirebaseDb();
    const storage = getFirebaseStorageInstance();
    const auth = getFirebaseWebAuth();
    const uid = auth.currentUser?.uid || params.uid;
    if (!uid) {
      throw new FirestoreAppError('Session Firebase Phone Auth requise.', 'UNAUTHENTICATED');
    }

    const cleanCin = params.cin.trim();
    const cleanPhone = normalizePhoneStrict(auth.currentUser?.phoneNumber || params.phone);
    const phoneHash = await sha256HexClient(cleanPhone);

    // Vérifier unicité avant écriture
    const existingCin = await getDoc(doc(db, 'cin_locks', cleanCin)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `cin_locks/${cleanCin}`)
    );
    if (existingCin.exists() && existingCin.data()?.uid !== uid) {
      throw new FirestoreAppError('Un compte Signali existe déjà avec ce numéro de CIN.', 'CIN_ALREADY_EXISTS');
    }

    const existingPhone = await getDoc(doc(db, 'phone_locks', phoneHash)).catch((err) =>
      handleFirestoreError(err, OperationType.GET, `phone_locks/${phoneHash}`)
    );
    if (existingPhone.exists() && existingPhone.data()?.uid !== uid) {
      throw new FirestoreAppError('Ce numéro de téléphone est déjà associé à un autre compte.', 'PHONE_ALREADY_EXISTS');
    }

    // 1. Envoi des photos CIN recto/verso vers Firebase Storage (cin_documents/{uid}/recto.jpg & verso.jpg)
    const cinRectoPath = `cin_documents/${uid}/recto.jpg`;
    const cinVersoPath = `cin_documents/${uid}/verso.jpg`;
    const rectoRef = ref(storage, cinRectoPath);
    const versoRef = ref(storage, cinVersoPath);

    await uploadBytes(rectoRef, params.cinRectoBlob, {
      contentType: params.cinRectoBlob.type || 'image/jpeg',
    });
    await uploadBytes(versoRef, params.cinVersoBlob, {
      contentType: params.cinVersoBlob.type || 'image/jpeg',
    });

    const [cinRectoUrl, cinVersoUrl] = await Promise.all([
      getDownloadURL(rectoRef),
      getDownloadURL(versoRef),
    ]);

    const capturedAt = new Date().toISOString();
    const passwordVerifier = await hashPasswordClient(params.password);
    const firstName = params.firstName.trim();
    const lastName = params.lastName.trim();
    const fullName = `${firstName} ${lastName}`.trim();

    const userPayload = {
      uid,
      cin: cleanCin,
      phone: cleanPhone,
      firstName,
      lastName,
      fullName,
      birthDate: params.birthDate.trim(),
      birthPlace: params.birthPlace.trim(),
      address: params.address.trim(),
      trustScore: 85,
      payoutChannel: params.payoutChannel,
      payoutDestination: params.payoutDestination.replace(/\s+/g, ''),
      verified: true,
      balanceTnd: 0,
      passwordVerifier,
      cinRectoPath,
      cinVersoPath,
      cinRectoUrl,
      cinVersoUrl,
      cinPhotosVerified: true,
      cinPhotosCapturedAt: capturedAt,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', uid), userPayload);
      batch.set(doc(db, 'cin_locks', cleanCin), { uid, createdAt: serverTimestamp() });
      batch.set(doc(db, 'phone_locks', phoneHash), { uid, createdAt: serverTimestamp() });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }

    return {
      user: {
        id: uid,
        uid,
        firebaseUid: uid,
        cin: cleanCin,
        phone: cleanPhone,
        firstName,
        lastName,
        fullName,
        birthDate: params.birthDate.trim(),
        birthPlace: params.birthPlace.trim(),
        address: params.address.trim(),
        trustScore: 85,
        payoutChannel: params.payoutChannel,
        payoutDestination: params.payoutDestination.replace(/\s+/g, ''),
        verified: true,
        balanceTnd: 0,
        cinRectoPath,
        cinVersoPath,
        cinRectoUrl,
        cinVersoUrl,
        cinPhotosVerified: true,
        cinPhotosCapturedAt: capturedAt,
      },
      balanceTnd: 0,
      reports: [],
      withdrawals: [],
    };
  },

  async loadCitizenSession(uid: string): Promise<{
    user: CitizenUser | null;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }> {
    const db = getFirebaseDb();
    let userSnap;
    try {
      userSnap = await getDoc(doc(db, 'users', uid));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${uid}`);
    }
    if (!userSnap.exists()) {
      return { user: null, balanceTnd: 0, reports: [], withdrawals: [] };
    }

    const user = mapCitizenDoc(uid, userSnap.data());

    let reportsSnap;
    try {
      reportsSnap = await getDocs(
        query(collection(db, 'reports'), where('citizenId', '==', uid), limit(50))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'reports');
    }

    let withdrawalsSnap;
    try {
      withdrawalsSnap = await getDocs(
        query(collection(db, 'withdrawals'), where('citizenId', '==', uid), limit(50))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'withdrawals');
    }

    const reports = reportsSnap.docs
      .map((d) => mapReportDoc(d.id, d.data()))
      .sort((a, b) => b._sortMs - a._sortMs)
      .map(({ _sortMs: _, ...r }) => r);

    const withdrawals = withdrawalsSnap.docs
      .map((d) => mapWithdrawalDoc(d.id, d.data()))
      .sort((a, b) => b._sortMs - a._sortMs)
      .map(({ _sortMs: _, ...w }) => w);

    return {
      user,
      balanceTnd: user.balanceTnd ?? 0,
      reports,
      withdrawals,
    };
  },

  async loginCitizenWithFirestore(params: {
    identifier: string;
    password: string;
  }): Promise<{
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }> {
    const check = validateCitizenIdentifier(params.identifier);
    if (!check.valid) {
      throw new FirestoreAppError(check.error ?? 'Identifiant invalide.', 'INVALID_IDENTIFIER');
    }

    const auth = getFirebaseWebAuth();
    const currentUid = auth.currentUser?.uid;
    const isCinLookup = check.kind === 'cin' && Boolean(check.cleaned);
    const cinCandidate = check.kind === 'cin' ? check.cleaned : undefined;
    const phoneCandidate =
      check.kind === 'phone' && check.cleaned
        ? normalizePhoneStrict(check.cleaned)
        : normalizePhoneStrict(params.identifier);

    if (!currentUid) {
      if (isCinLookup && cinCandidate) {
        const exists = await this.checkCinRegistered(cinCandidate);
        if (!exists) {
          throw new FirestoreAppError(
            'Aucun compte Signali trouvé pour ce numéro de CIN.',
            'USER_NOT_FOUND'
          );
        }
      }
      throw new FirestoreAppError(
        'Vérification SMS Firebase requise pour ouvrir votre session Firestore sécurisée sur cet appareil.',
        'NEEDS_FIREBASE_PHONE_AUTH'
      );
    }

    const db = getFirebaseDb();
    let userSnap;
    try {
      const q =
        isCinLookup && cinCandidate
          ? query(
              collection(db, 'users'),
              where('uid', '==', currentUid),
              where('cin', '==', cinCandidate),
              limit(1)
            )
          : query(
              collection(db, 'users'),
              where('uid', '==', currentUid),
              where('phone', '==', phoneCandidate),
              limit(1)
            );
      userSnap = await getDocs(q);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }

    if (userSnap.empty) {
      throw new FirestoreAppError(
        'Identifiant (CIN ou téléphone) introuvable pour ce compte vérifié.',
        'INVALID_CREDENTIALS'
      );
    }

    const userDoc = userSnap.docs[0];
    const data = userDoc.data();
    const verifier = String(data.passwordVerifier ?? '');
    const passwordValid = await verifyPasswordClient(params.password, verifier);
    if (!passwordValid) {
      throw new FirestoreAppError('Mot de passe incorrect.', 'INVALID_CREDENTIALS');
    }

    const session = await this.loadCitizenSession(userDoc.id);
    if (!session.user) {
      throw new FirestoreAppError('Profil citoyen introuvable dans Firestore.', 'USER_NOT_FOUND');
    }
    return {
      user: session.user,
      balanceTnd: session.balanceTnd,
      reports: session.reports,
      withdrawals: session.withdrawals,
    };
  },

  async submitReport(params: {
    uid: string;
    category: InfractionCategory;
    subCategory: string;
    location: string;
    gpsCoords: string;
    timestamp: string;
    licensePlate?: string;
    note?: string;
    evidenceBlob: Blob;
    mediaType: EvidenceMediaType;
    authorLabel: string;
  }): Promise<CitizenReport> {
    const db = getFirebaseDb();
    const storage = getFirebaseStorageInstance();
    const reportId = generateId('SIG');
    const isVideo = params.mediaType === 'video' || params.evidenceBlob.type.startsWith('video/');
    const ext = isVideo
      ? params.evidenceBlob.type.includes('mp4')
        ? 'mp4'
        : 'webm'
      : params.evidenceBlob.type.includes('png')
      ? 'png'
      : params.evidenceBlob.type.includes('webp')
      ? 'webp'
      : 'jpg';

    const storagePath = `reports/${reportId}/evidence.${ext}`;
    const storageRef = ref(storage, storagePath);

    await uploadBytes(storageRef, params.evidenceBlob, {
      contentType: params.evidenceBlob.type || (isVideo ? 'video/webm' : 'image/jpeg'),
    });
    const evidenceUrl = await getDownloadURL(storageRef);

    const defaultFine = CATEGORY_CATALOG[params.category].estimatedFineTnd;
    const split = calculateFineDistribution(defaultFine);
    const cleanNote = params.note?.trim();
    const cleanPlate = params.licensePlate?.trim().toUpperCase();

    const docPayload: Record<string, unknown> = {
      id: reportId,
      citizenId: params.uid,
      category: params.category,
      subCategory: params.subCategory.trim(),
      title: params.subCategory.trim(),
      location: params.location.trim(),
      gpsCoords: params.gpsCoords.trim(),
      timestamp: params.timestamp.trim(),
      status: 'en_attente',
      totalFineTnd: split.totalFineTnd,
      citizenRewardTnd: split.citizenShareTnd,
      evidenceStoragePath: storagePath,
      evidenceImage: evidenceUrl,
      evidenceMediaType: isVideo ? 'video' : 'image',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanPlate) docPayload.licensePlate = cleanPlate;
    if (cleanNote) docPayload.note = cleanNote;

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'reports', reportId), docPayload);
      if (cleanNote) {
        const commentId = generateId('COM');
        batch.set(doc(db, 'reports', reportId, 'comments', commentId), {
          id: commentId,
          reportId,
          authorUid: params.uid,
          authorRole: 'citizen',
          authorLabel: params.authorLabel.trim().slice(0, 80) || 'Citoyen',
          body: cleanNote.slice(0, 500),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `reports/${reportId}`);
    }

    return {
      id: reportId,
      citizenId: params.uid,
      category: params.category,
      subCategory: params.subCategory.trim(),
      title: params.subCategory.trim(),
      location: params.location.trim(),
      gpsCoords: params.gpsCoords.trim(),
      timestamp: params.timestamp.trim(),
      licensePlate: cleanPlate || undefined,
      note: cleanNote || undefined,
      status: 'en_attente',
      totalFineTnd: split.totalFineTnd,
      citizenRewardTnd: split.citizenShareTnd,
      evidenceStoragePath: storagePath,
      evidenceImage: evidenceUrl,
      evidenceMediaType: isVideo ? 'video' : 'image',
    };
  },

  async listReportComments(reportId: string): Promise<ReportComment[]> {
    const db = getFirebaseDb();
    try {
      const snap = await getDocs(
        query(collection(db, 'reports', reportId, 'comments'), limit(30))
      );
      return snap.docs
        .map((d) => {
          const data = d.data();
          const ms = timestampToMs(data.createdAt);
          return {
            id: d.id,
            reportId: String(data.reportId ?? reportId),
            authorUid: String(data.authorUid ?? ''),
            authorRole: (data.authorRole as 'citizen' | 'authority') ?? 'citizen',
            authorLabel: String(data.authorLabel ?? 'Citoyen'),
            body: String(data.body ?? ''),
            createdAtLabel: ms
              ? new Date(ms).toLocaleString('fr-FR', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'À l’instant',
            _ms: ms,
          };
        })
        .sort((a, b) => a._ms - b._ms)
        .map(({ _ms: _, ...c }) => c);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, `reports/${reportId}/comments`);
    }
  },

  async addReportComment(params: {
    reportId: string;
    authorRole: 'citizen' | 'authority';
    authorLabel: string;
    body: string;
  }): Promise<ReportComment> {
    const db = getFirebaseDb();
    const auth = getFirebaseWebAuth();
    const uid = auth.currentUser?.uid;
    if (!uid) {
      throw new FirestoreAppError('Connexion requise pour publier un commentaire.', 'UNAUTHENTICATED');
    }
    const commentId = generateId('COM');
    const cleanBody = params.body.trim().slice(0, 500);
    try {
      await setDoc(doc(db, 'reports', params.reportId, 'comments', commentId), {
        id: commentId,
        reportId: params.reportId,
        authorUid: uid,
        authorRole: params.authorRole,
        authorLabel: params.authorLabel.trim().slice(0, 80) || 'Utilisateur',
        body: cleanBody,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `reports/${params.reportId}/comments/${commentId}`
      );
    }
    return {
      id: commentId,
      reportId: params.reportId,
      authorUid: uid,
      authorRole: params.authorRole,
      authorLabel: params.authorLabel,
      body: cleanBody,
      createdAtLabel: 'À l’instant',
    };
  },

  async requestWithdrawal(params: {
    uid: string;
    currentBalanceTnd: number;
    amountTnd: number;
    channel: PayoutChannel;
    destination: string;
  }): Promise<{ newBalanceTnd: number; record: WithdrawalRecord }> {
    const db = getFirebaseDb();
    const cleanDest = params.destination.replace(/\s+/g, '');
    const roundedAmount = Math.round(params.amountTnd * 100) / 100;
    if (roundedAmount < 10 || roundedAmount > params.currentBalanceTnd) {
      throw new FirestoreAppError('Montant de retrait invalide ou solde insuffisant.', 'INVALID_WITHDRAWAL');
    }

    const newBalanceTnd = Math.max(
      0,
      Math.round((params.currentBalanceTnd - roundedAmount) * 100) / 100
    );
    const withdrawalId = generateId('RET');
    const maskedDest =
      params.channel === 'RIB'
        ? `RIB •••• ${cleanDest.slice(-4)}`
        : `${params.channel} · ${cleanDest.slice(0, 2)} ••• ${cleanDest.slice(-3)}`;
    const dateLabel = new Date().toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const reference = `TN-${params.channel.toUpperCase()}-${crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000}`;

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', params.uid), {
        balanceTnd: newBalanceTnd,
        payoutChannel: params.channel,
        payoutDestination: cleanDest,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'withdrawals', withdrawalId), {
        id: withdrawalId,
        citizenId: params.uid,
        amountTnd: roundedAmount,
        channel: params.channel,
        destination: maskedDest,
        dateLabel,
        status: 'en_cours',
        reference,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `withdrawals/${withdrawalId}`);
    }

    return {
      newBalanceTnd,
      record: {
        id: withdrawalId,
        citizenId: params.uid,
        amountTnd: roundedAmount,
        channel: params.channel,
        destination: maskedDest,
        dateLabel,
        status: 'en_cours',
        reference,
      },
    };
  },

  async loadAuthorityQueue(): Promise<{
    reports: Array<CitizenReport & { citizenId?: string }>;
    citizenSummaries: Record<
      string,
      {
        id: string;
        cinLast4: string;
        trustScore: number;
        fullName?: string;
        cinRectoUrl?: string;
        cinVersoUrl?: string;
      }
    >;
    stats: AuthorityStats;
  }> {
    const db = getFirebaseDb();
    let reportsSnap;
    let usersSnap;
    let withdrawalsSnap;
    try {
      reportsSnap = await getDocs(query(collection(db, 'reports'), limit(100)));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'reports');
    }
    try {
      usersSnap = await getDocs(query(collection(db, 'users'), limit(200)));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
    try {
      withdrawalsSnap = await getDocs(query(collection(db, 'withdrawals'), limit(100)));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'withdrawals');
    }

    const reports = reportsSnap.docs
      .map((d) => mapReportDoc(d.id, d.data()))
      .sort((a, b) => b._sortMs - a._sortMs)
      .map(({ _sortMs: _, ...r }) => r);

    const citizenSummaries: Record<
      string,
      {
        id: string;
        cinLast4: string;
        trustScore: number;
        fullName?: string;
        cinRectoUrl?: string;
        cinVersoUrl?: string;
      }
    > = {};

    for (const uDoc of usersSnap.docs) {
      const data = uDoc.data();
      const cin = String(data.cin ?? '');
      citizenSummaries[uDoc.id] = {
        id: uDoc.id,
        cinLast4: cin.slice(-4),
        trustScore: Number(data.trustScore ?? 85),
        fullName: typeof data.fullName === 'string' ? data.fullName : undefined,
        cinRectoUrl: typeof data.cinRectoUrl === 'string' ? data.cinRectoUrl : undefined,
        cinVersoUrl: typeof data.cinVersoUrl === 'string' ? data.cinVersoUrl : undefined,
      };
    }

    const validated = reports.filter((r) => r.status === 'valide');
    const pending = reports.filter((r) => r.status === 'en_attente');
    const rejected = reports.filter((r) => r.status === 'rejete');
    const totalCitizenPaidTnd =
      Math.round(validated.reduce((acc, r) => acc + r.citizenRewardTnd, 0) * 100) / 100;
    const totalStateCollectedTnd =
      Math.round(
        validated.reduce((acc, r) => acc + Math.round(r.totalFineTnd * 0.25 * 100) / 100, 0) * 100
      ) / 100;

    return {
      reports,
      citizenSummaries,
      stats: {
        totalUsers: usersSnap.size,
        totalReports: reports.length,
        pendingReports: pending.length,
        validatedReports: validated.length,
        rejectedReports: rejected.length,
        totalWithdrawals: withdrawalsSnap.size,
        totalCitizenPaidTnd,
        totalStateCollectedTnd,
      },
    };
  },

  async validateAuthorityReport(
    reportId: string,
    approvedFineTnd: number
  ): Promise<{ citizenCreditTnd: number }> {
    const db = getFirebaseDb();
    let reportSnap;
    try {
      reportSnap = await getDoc(doc(db, 'reports', reportId));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `reports/${reportId}`);
    }
    if (!reportSnap.exists()) {
      throw new FirestoreAppError('Signalement introuvable.', 'REPORT_NOT_FOUND');
    }
    const rData = reportSnap.data();
    const citizenId = String(rData.citizenId ?? '');
    const split = calculateFineDistribution(approvedFineTnd);

    let currentTrust = 85;
    if (citizenId) {
      try {
        const userSnap = await getDoc(doc(db, 'users', citizenId));
        if (userSnap.exists()) {
          currentTrust = Number(userSnap.data().trustScore ?? 85);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${citizenId}`);
      }
    }

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'reports', reportId), {
        status: 'valide',
        totalFineTnd: split.totalFineTnd,
        citizenRewardTnd: split.citizenShareTnd,
        updatedAt: serverTimestamp(),
      });
      if (citizenId) {
        batch.update(doc(db, 'users', citizenId), {
          balanceTnd: increment(split.citizenShareTnd),
          trustScore: Math.min(100, currentTrust + 2),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
    }

    return { citizenCreditTnd: split.citizenShareTnd };
  },

  async rejectAuthorityReport(reportId: string, reason: string): Promise<void> {
    const db = getFirebaseDb();
    const auth = getFirebaseWebAuth();
    const uid = auth.currentUser?.uid ?? 'authority';
    const cleanReason = reason.trim();
    const commentId = generateId('COM');

    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'reports', reportId), {
        status: 'rejete',
        citizenRewardTnd: 0,
        rejectionReason: cleanReason,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'reports', reportId, 'comments', commentId), {
        id: commentId,
        reportId,
        authorUid: uid,
        authorRole: 'authority',
        authorLabel: auth.currentUser?.email || 'Autorité municipale',
        body: `Dossier rejeté : ${cleanReason}`.slice(0, 500),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
    }
  },

  async resetAllFirestoreAndStorageTestData(): Promise<ResetFirestoreResult> {
    const db = getFirebaseDb();
    const storage = getFirebaseStorageInstance();

    let clearedUsers = 0;
    let clearedReports = 0;
    let clearedComments = 0;
    let clearedWithdrawals = 0;
    let clearedLocks = 0;
    let clearedStorageFiles = 0;

    // 1. Purge Firebase Storage (cin_documents/ et reports/)
    try {
      clearedStorageFiles += await deleteStoragePrefixRecursive(ref(storage, 'cin_documents'));
    } catch {
      // ignore if prefix does not exist yet
    }
    try {
      clearedStorageFiles += await deleteStoragePrefixRecursive(ref(storage, 'reports'));
    } catch {
      // ignore if prefix does not exist yet
    }

    // 2. Purge Firestore reports & comments subcollections, withdrawals, users & locks
    try {
      const reportsSnap = await getDocs(query(collection(db, 'reports'), limit(500)));
      for (const reportDoc of reportsSnap.docs) {
        const commentsSnap = await getDocs(
          query(collection(db, 'reports', reportDoc.id, 'comments'), limit(200))
        );
        if (!commentsSnap.empty) {
          const cBatch = writeBatch(db);
          for (const cDoc of commentsSnap.docs) {
            cBatch.delete(cDoc.ref);
            clearedComments += 1;
          }
          await cBatch.commit();
        }
      }
      if (!reportsSnap.empty) {
        const rBatch = writeBatch(db);
        for (const reportDoc of reportsSnap.docs) {
          rBatch.delete(reportDoc.ref);
          clearedReports += 1;
        }
        await rBatch.commit();
      }

      const withdrawalsSnap = await getDocs(query(collection(db, 'withdrawals'), limit(500)));
      if (!withdrawalsSnap.empty) {
        const wBatch = writeBatch(db);
        for (const wDoc of withdrawalsSnap.docs) {
          wBatch.delete(wDoc.ref);
          clearedWithdrawals += 1;
        }
        await wBatch.commit();
      }

      const usersSnap = await getDocs(query(collection(db, 'users'), limit(500)));
      if (!usersSnap.empty) {
        const uBatch = writeBatch(db);
        for (const uDoc of usersSnap.docs) {
          const uData = uDoc.data();
          const cin = typeof uData.cin === 'string' ? uData.cin : '';
          const phone = typeof uData.phone === 'string' ? uData.phone : '';
          if (cin) {
            uBatch.delete(doc(db, 'cin_locks', cin));
            clearedLocks += 1;
          }
          if (phone) {
            const pHash = await sha256HexClient(phone);
            uBatch.delete(doc(db, 'phone_locks', pHash));
            clearedLocks += 1;
          }
          uBatch.delete(uDoc.ref);
          clearedUsers += 1;
        }
        await uBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'resetTestData');
    }

    return {
      clearedUsers,
      clearedReports,
      clearedComments,
      clearedWithdrawals,
      clearedLocks,
      clearedStorageFiles,
    };
  },
};
