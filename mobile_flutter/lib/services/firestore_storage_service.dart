import 'dart:io';
import 'dart:math';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:google_sign_in/google_sign_in.dart';
import '../firebase_options.dart';
import '../models/signali_models.dart';
import '../utils/signali_crypto.dart';

class FirestoreServiceException implements Exception {
  final String message;
  final int statusCode;
  final String code;

  const FirestoreServiceException({
    required this.message,
    required this.statusCode,
    required this.code,
  });

  @override
  String toString() => message;
}

class CitizenSessionData {
  final CitizenUser? user;
  final double balanceTnd;
  final List<CitizenReport> reports;
  final List<WithdrawalRecord> withdrawals;

  const CitizenSessionData({
    required this.user,
    required this.balanceTnd,
    required this.reports,
    required this.withdrawals,
  });
}

class AuthorityQueueData {
  final List<CitizenReport> reports;
  final Map<String, CitizenAuthoritySummary> citizenSummaries;
  final SignaliStats stats;

  const AuthorityQueueData({
    required this.reports,
    required this.citizenSummaries,
    required this.stats,
  });
}

class FirestoreResetResult {
  final int clearedUsers;
  final int clearedReports;
  final int clearedComments;
  final int clearedWithdrawals;
  final int clearedLocks;
  final int clearedMediaFiles;

  const FirestoreResetResult({
    required this.clearedUsers,
    required this.clearedReports,
    required this.clearedComments,
    required this.clearedWithdrawals,
    required this.clearedLocks,
    required this.clearedMediaFiles,
  });
}

class FirestoreStorageService {
  static const int maxImageBytes = 5 * 1024 * 1024;
  static const int maxVideoBytes = 25 * 1024 * 1024;

  FirebaseFirestore get _db => FirebaseFirestore.instanceFor(
        app: Firebase.app(),
        databaseId: SignaliFirebaseOptions.firestoreDatabaseId,
      );

  FirebaseStorage get _storage => FirebaseStorage.instanceFor(
        app: Firebase.app(),
        bucket: 'gs://${SignaliFirebaseOptions.storageBucket}',
      );

  FirebaseAuth get _auth => FirebaseAuth.instance;

  String _generateId(String prefix) {
    final rng = Random.secure();
    final bytes = List<int>.generate(6, (_) => rng.nextInt(256));
    return '$prefix-${SignaliCrypto.bytesToHex(bytes).toUpperCase()}';
  }

  int _timestampToMs(dynamic val) {
    if (val is Timestamp) return val.millisecondsSinceEpoch;
    if (val is DateTime) return val.millisecondsSinceEpoch;
    if (val is String) {
      final parsed = DateTime.tryParse(val);
      return parsed?.millisecondsSinceEpoch ?? 0;
    }
    return 0;
  }

  String _normalizePhoneStrict(String raw) {
    final compact = raw.replaceAll(RegExp(r'[\s()-]'), '').trim();
    if (compact.startsWith('00')) return '+${compact.substring(2)}';
    if (compact.startsWith('+')) return compact;
    if (RegExp(r'^\d{8}$').hasMatch(compact)) return '+216$compact';
    return compact;
  }

  CitizenUser _mapCitizenDoc(String uid, Map<String, dynamic> data) {
    return CitizenUser.fromJson({...data, 'uid': uid, 'id': uid});
  }

  CitizenReport _mapReportDoc(String id, Map<String, dynamic> data) {
    return CitizenReport.fromJson({...data, 'id': id});
  }

  WithdrawalRecord _mapWithdrawalDoc(String id, Map<String, dynamic> data) {
    return WithdrawalRecord.fromJson({...data, 'id': id});
  }

  Future<void> _validateEvidenceFile(String localPath, EvidenceMediaType mediaType) async {
    final file = File(localPath);
    if (!await file.exists()) {
      throw const FirestoreServiceException(
        message: 'Le média capturé est introuvable sur l’appareil.',
        statusCode: 400,
        code: 'MISSING_LOCAL_FILE',
      );
    }
    final byteLength = await file.length();
    final maxAllowed = mediaType == EvidenceMediaType.video ? maxVideoBytes : maxImageBytes;
    if (byteLength <= 0 || byteLength > maxAllowed) {
      throw FirestoreServiceException(
        message: mediaType == EvidenceMediaType.video
            ? 'Vidéo invalide ou supérieure à 25 Mo.'
            : 'Image invalide ou supérieure à 5 Mo.',
        statusCode: 413,
        code: 'INVALID_MEDIA_SIZE',
      );
    }
  }

  Future<void> checkSignupAvailability({
    required String cin,
    required String intlPhone,
  }) async {
    final cleanCin = cin.trim();
    final cleanPhone = _normalizePhoneStrict(intlPhone);
    final phoneHash = SignaliCrypto.sha256Hex(cleanPhone);

    final cinSnap = await _db.collection('cin_locks').doc(cleanCin).get();
    if (cinSnap.exists) {
      throw const FirestoreServiceException(
        message: 'Un compte Signali existe déjà avec ce numéro de CIN. Utilisez l’onglet Connexion.',
        statusCode: 409,
        code: 'CIN_ALREADY_EXISTS',
      );
    }

    final phoneSnap = await _db.collection('phone_locks').doc(phoneHash).get();
    if (phoneSnap.exists) {
      throw const FirestoreServiceException(
        message: 'Ce numéro de téléphone est déjà associé à un compte Signali. Utilisez l’onglet Connexion.',
        statusCode: 409,
        code: 'PHONE_ALREADY_EXISTS',
      );
    }
  }

  Future<bool> checkCinRegistered(String cin) async {
    final cleanCin = cin.trim();
    if (!SignaliValidators.isValidCin(cleanCin)) return false;
    final snap = await _db.collection('cin_locks').doc(cleanCin).get();
    return snap.exists;
  }

  Future<CitizenSessionData> completeCitizenSignup({
    required String cin,
    required String intlPhone,
    required String firstName,
    required String lastName,
    required String birthDate,
    required String birthPlace,
    required String address,
    required String password,
    required PayoutChannel payoutChannel,
    required String payoutDestination,
    required String cinRectoLocalPath,
    required String cinVersoLocalPath,
  }) async {
    final firebaseUser = _auth.currentUser;
    if (firebaseUser == null) {
      throw const FirestoreServiceException(
        message: 'Session Firebase Phone Auth requise avant finalisation.',
        statusCode: 401,
        code: 'UNAUTHENTICATED',
      );
    }
    final uid = firebaseUser.uid;
    final cleanCin = cin.trim();
    final cleanPhone = _normalizePhoneStrict(firebaseUser.phoneNumber ?? intlPhone);
    final phoneHash = SignaliCrypto.sha256Hex(cleanPhone);

    await _validateEvidenceFile(cinRectoLocalPath, EvidenceMediaType.image);
    await _validateEvidenceFile(cinVersoLocalPath, EvidenceMediaType.image);

    final existingCin = await _db.collection('cin_locks').doc(cleanCin).get();
    if (existingCin.exists && existingCin.data()?['uid'] != uid) {
      throw const FirestoreServiceException(
        message: 'Un compte Signali existe déjà avec ce numéro de CIN.',
        statusCode: 409,
        code: 'CIN_ALREADY_EXISTS',
      );
    }

    final existingPhone = await _db.collection('phone_locks').doc(phoneHash).get();
    if (existingPhone.exists && existingPhone.data()?['uid'] != uid) {
      throw const FirestoreServiceException(
        message: 'Ce numéro de téléphone est déjà associé à un autre compte.',
        statusCode: 409,
        code: 'PHONE_ALREADY_EXISTS',
      );
    }

    // 1. Envoi des photos CIN Recto & Verso vers Firebase Storage
    final cinRectoPath = 'cin_documents/$uid/recto.jpg';
    final cinVersoPath = 'cin_documents/$uid/verso.jpg';
    final rectoRef = _storage.ref(cinRectoPath);
    final versoRef = _storage.ref(cinVersoPath);

    await rectoRef.putFile(
      File(cinRectoLocalPath),
      SettableMetadata(contentType: 'image/jpeg'),
    );
    await versoRef.putFile(
      File(cinVersoLocalPath),
      SettableMetadata(contentType: 'image/jpeg'),
    );

    final cinRectoUrl = await rectoRef.getDownloadURL();
    final cinVersoUrl = await versoRef.getDownloadURL();

    final capturedAt = DateTime.now().toUtc().toIso8601String();
    final passwordVerifier = SignaliCrypto.hashPasswordPbkdf2(password);
    final cleanFirst = firstName.trim();
    final cleanLast = lastName.trim();
    final fullName = '$cleanFirst $cleanLast'.trim();
    final cleanDest = payoutDestination.replaceAll(RegExp(r'\s+'), '');
    final channelStr = SignaliValidators.channelLabel(payoutChannel);

    final existingUserSnap = await _db.collection('users').doc(uid).get();
    final batch = _db.batch();

    if (existingUserSnap.exists) {
      batch.update(_db.collection('users').doc(uid), {
        'firstName': cleanFirst,
        'lastName': cleanLast,
        'fullName': fullName,
        'birthDate': birthDate.trim(),
        'birthPlace': birthPlace.trim(),
        'address': address.trim(),
        'payoutChannel': channelStr,
        'payoutDestination': cleanDest,
        'passwordVerifier': passwordVerifier,
        'cinRectoPath': cinRectoPath,
        'cinVersoPath': cinVersoPath,
        'cinRectoUrl': cinRectoUrl,
        'cinVersoUrl': cinVersoUrl,
        'cinPhotosVerified': true,
        'cinPhotosCapturedAt': capturedAt,
        'updatedAt': FieldValue.serverTimestamp(),
      });
    } else {
      batch.set(_db.collection('users').doc(uid), {
        'uid': uid,
        'cin': cleanCin,
        'phone': cleanPhone,
        'firstName': cleanFirst,
        'lastName': cleanLast,
        'fullName': fullName,
        'birthDate': birthDate.trim(),
        'birthPlace': birthPlace.trim(),
        'address': address.trim(),
        'trustScore': 85,
        'payoutChannel': channelStr,
        'payoutDestination': cleanDest,
        'verified': true,
        'balanceTnd': 0.0,
        'passwordVerifier': passwordVerifier,
        'cinRectoPath': cinRectoPath,
        'cinVersoPath': cinVersoPath,
        'cinRectoUrl': cinRectoUrl,
        'cinVersoUrl': cinVersoUrl,
        'cinPhotosVerified': true,
        'cinPhotosCapturedAt': capturedAt,
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });
      batch.set(_db.collection('cin_locks').doc(cleanCin), {
        'uid': uid,
        'createdAt': FieldValue.serverTimestamp(),
      });
      batch.set(_db.collection('phone_locks').doc(phoneHash), {
        'uid': uid,
        'createdAt': FieldValue.serverTimestamp(),
      });
    }

    await batch.commit();

    return await loadCitizenSession(uid);
  }

  Future<CitizenSessionData> loadCitizenSession(String uid) async {
    final userSnap = await _db.collection('users').doc(uid).get();
    if (!userSnap.exists || userSnap.data() == null) {
      return const CitizenSessionData(
        user: null,
        balanceTnd: 0.0,
        reports: [],
        withdrawals: [],
      );
    }

    final user = _mapCitizenDoc(uid, userSnap.data()!);

    final reportsSnap = await _db
        .collection('reports')
        .where('citizenId', isEqualTo: uid)
        .limit(50)
        .get();
    final withdrawalsSnap = await _db
        .collection('withdrawals')
        .where('citizenId', isEqualTo: uid)
        .limit(50)
        .get();

    final reportEntries = reportsSnap.docs
        .map((d) => MapEntry(_timestampToMs(d.data()['createdAt']), _mapReportDoc(d.id, d.data())))
        .toList()
      ..sort((a, b) => b.key.compareTo(a.key));

    final withdrawalEntries = withdrawalsSnap.docs
        .map((d) =>
            MapEntry(_timestampToMs(d.data()['createdAt']), _mapWithdrawalDoc(d.id, d.data())))
        .toList()
      ..sort((a, b) => b.key.compareTo(a.key));

    return CitizenSessionData(
      user: user,
      balanceTnd: user.balanceTnd,
      reports: reportEntries.map((e) => e.value).toList(),
      withdrawals: withdrawalEntries.map((e) => e.value).toList(),
    );
  }

  Future<CitizenSessionData> loginCitizenWithFirestore({
    required String identifier,
    required String password,
  }) async {
    if (!SignaliValidators.isValidCitizenIdentifier(identifier)) {
      throw const FirestoreServiceException(
        message: 'Entrez un numéro CIN (8 chiffres) ou numéro de téléphone (+216...).',
        statusCode: 400,
        code: 'INVALID_IDENTIFIER',
      );
    }

    final compact = identifier.replaceAll(RegExp(r'[\s()-]'), '').trim();
    final isCin = SignaliValidators.isValidCin(compact);
    final currentUid = _auth.currentUser?.uid;

    if (currentUid == null) {
      if (isCin) {
        final exists = await checkCinRegistered(compact);
        if (!exists) {
          throw const FirestoreServiceException(
            message: 'Aucun compte Signali trouvé pour ce numéro de CIN.',
            statusCode: 404,
            code: 'USER_NOT_FOUND',
          );
        }
      }
      throw const FirestoreServiceException(
        message:
            'Vérification SMS Firebase requise pour ouvrir votre session Firestore sécurisée sur cet appareil.',
        statusCode: 401,
        code: 'NEEDS_FIREBASE_PHONE_AUTH',
      );
    }

    final QuerySnapshot<Map<String, dynamic>> snap;
    if (isCin) {
      snap = await _db
          .collection('users')
          .where('uid', isEqualTo: currentUid)
          .where('cin', isEqualTo: compact)
          .limit(1)
          .get();
    } else {
      final phoneIntl = _normalizePhoneStrict(identifier);
      snap = await _db
          .collection('users')
          .where('uid', isEqualTo: currentUid)
          .where('phone', isEqualTo: phoneIntl)
          .limit(1)
          .get();
    }

    if (snap.docs.isEmpty) {
      throw const FirestoreServiceException(
        message: 'Identifiant (CIN ou téléphone) introuvable pour ce compte vérifié.',
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
      );
    }

    final docSnap = snap.docs.first;
    final verifier = (docSnap.data()['passwordVerifier'] ?? '').toString();
    if (!SignaliCrypto.verifyPasswordPbkdf2(password, verifier)) {
      throw const FirestoreServiceException(
        message: 'Mot de passe incorrect.',
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
      );
    }

    return await loadCitizenSession(docSnap.id);
  }

  Future<CitizenReport> submitReport({
    required String uid,
    required InfractionCategory category,
    required String subCategory,
    required String location,
    required String gpsCoords,
    required String timestamp,
    required String localEvidencePath,
    required EvidenceMediaType mediaType,
    required String authorLabel,
    String? licensePlate,
    String? note,
  }) async {
    await _validateEvidenceFile(localEvidencePath, mediaType);

    final reportId = _generateId('SIG');
    final lowerPath = localEvidencePath.toLowerCase();
    final isVideo = mediaType == EvidenceMediaType.video;
    final ext = isVideo
        ? (lowerPath.endsWith('.webm') ? 'webm' : 'mp4')
        : (lowerPath.endsWith('.png')
            ? 'png'
            : lowerPath.endsWith('.webp')
                ? 'webp'
                : 'jpg');
    final contentType = isVideo
        ? (ext == 'webm' ? 'video/webm' : 'video/mp4')
        : (ext == 'png'
            ? 'image/png'
            : ext == 'webp'
                ? 'image/webp'
                : 'image/jpeg');

    final storagePath = 'reports/$reportId/evidence.$ext';
    final storageRef = _storage.ref(storagePath);
    await storageRef.putFile(
      File(localEvidencePath),
      SettableMetadata(contentType: contentType),
    );
    final evidenceUrl = await storageRef.getDownloadURL();

    final spec = kSignaliCategories[category]!;
    final split = FineDistribution.compute(spec.defaultFineTnd);
    final cleanNote = note?.trim();
    final cleanPlate = licensePlate != null && licensePlate.trim().isNotEmpty
        ? SignaliValidators.normalizePlate(licensePlate)
        : null;

    final docData = <String, dynamic>{
      'id': reportId,
      'citizenId': uid,
      'category': category.name,
      'subCategory': subCategory.trim(),
      'title': subCategory.trim(),
      'location': location.trim(),
      'gpsCoords': gpsCoords.trim(),
      'timestamp': timestamp.trim(),
      'status': 'en_attente',
      'totalFineTnd': split.totalFineTnd,
      'citizenRewardTnd': split.citizenShareTnd,
      'evidenceStoragePath': storagePath,
      'evidenceImage': evidenceUrl,
      'evidenceMediaType': mediaType.name,
      'createdAt': FieldValue.serverTimestamp(),
      'updatedAt': FieldValue.serverTimestamp(),
    };
    if (cleanPlate != null) docData['licensePlate'] = cleanPlate;
    if (cleanNote != null && cleanNote.isNotEmpty) docData['note'] = cleanNote;

    final batch = _db.batch();
    batch.set(_db.collection('reports').doc(reportId), docData);
    if (cleanNote != null && cleanNote.isNotEmpty) {
      final commentId = _generateId('COM');
      final safeLabel = authorLabel.trim().isEmpty
          ? 'Citoyen'
          : (authorLabel.trim().length > 80
              ? authorLabel.trim().substring(0, 80)
              : authorLabel.trim());
      final safeBody =
          cleanNote.length > 500 ? cleanNote.substring(0, 500) : cleanNote;
      batch.set(
        _db.collection('reports').doc(reportId).collection('comments').doc(commentId),
        {
          'id': commentId,
          'reportId': reportId,
          'authorUid': uid,
          'authorRole': 'citizen',
          'authorLabel': safeLabel,
          'body': safeBody,
          'createdAt': FieldValue.serverTimestamp(),
        },
      );
    }
    await batch.commit();

    return CitizenReport(
      id: reportId,
      citizenId: uid,
      category: category,
      subCategory: subCategory.trim(),
      location: location.trim(),
      gpsCoords: gpsCoords.trim(),
      timestamp: timestamp.trim(),
      licensePlate: cleanPlate,
      note: cleanNote,
      status: ReportStatus.enAttente,
      totalFineTnd: split.totalFineTnd,
      citizenRewardTnd: split.citizenShareTnd,
      evidenceStoragePath: storagePath,
      evidenceUrl: evidenceUrl,
      evidenceMediaType: mediaType,
    );
  }

  Future<List<ReportComment>> listReportComments(String reportId) async {
    final snap = await _db
        .collection('reports')
        .doc(reportId)
        .collection('comments')
        .limit(30)
        .get();

    final entries = snap.docs.map((d) {
      final data = d.data();
      final ms = _timestampToMs(data['createdAt']);
      final label = ms > 0
          ? DateTime.fromMillisecondsSinceEpoch(ms)
              .toLocal()
              .toIso8601String()
              .substring(0, 16)
              .replaceFirst('T', ' · ')
          : 'À l’instant';
      return MapEntry(
        ms,
        ReportComment(
          id: d.id,
          reportId: (data['reportId'] ?? reportId).toString(),
          authorUid: (data['authorUid'] ?? '').toString(),
          authorRole: (data['authorRole'] ?? 'citizen').toString(),
          authorLabel: (data['authorLabel'] ?? 'Citoyen').toString(),
          body: (data['body'] ?? '').toString(),
          createdAtLabel: label,
        ),
      );
    }).toList()
      ..sort((a, b) => a.key.compareTo(b.key));

    return entries.map((e) => e.value).toList();
  }

  Future<ReportComment> addReportComment({
    required String reportId,
    required String authorRole,
    required String authorLabel,
    required String body,
  }) async {
    final uid = _auth.currentUser?.uid;
    if (uid == null) {
      throw const FirestoreServiceException(
        message: 'Connexion requise pour publier un commentaire.',
        statusCode: 401,
        code: 'UNAUTHENTICATED',
      );
    }
    final commentId = _generateId('COM');
    final trimmedBody = body.trim();
    final safeBody = trimmedBody.length > 500 ? trimmedBody.substring(0, 500) : trimmedBody;
    final trimmedLabel = authorLabel.trim().isEmpty ? 'Utilisateur' : authorLabel.trim();
    final safeLabel = trimmedLabel.length > 80 ? trimmedLabel.substring(0, 80) : trimmedLabel;

    await _db
        .collection('reports')
        .doc(reportId)
        .collection('comments')
        .doc(commentId)
        .set({
      'id': commentId,
      'reportId': reportId,
      'authorUid': uid,
      'authorRole': authorRole,
      'authorLabel': safeLabel,
      'body': safeBody,
      'createdAt': FieldValue.serverTimestamp(),
    });

    return ReportComment(
      id: commentId,
      reportId: reportId,
      authorUid: uid,
      authorRole: authorRole,
      authorLabel: safeLabel,
      body: safeBody,
      createdAtLabel: 'À l’instant',
    );
  }

  Future<Map<String, dynamic>> requestWithdrawal({
    required String uid,
    required double currentBalanceTnd,
    required double amountTnd,
    required PayoutChannel channel,
    required String destination,
  }) async {
    final cleanDest = destination.replaceAll(RegExp(r'\s+'), '');
    final rounded = double.parse(amountTnd.toStringAsFixed(2));
    if (rounded < 10.0 || rounded > currentBalanceTnd) {
      throw const FirestoreServiceException(
        message: 'Montant de retrait invalide ou solde insuffisant.',
        statusCode: 400,
        code: 'INVALID_WITHDRAWAL',
      );
    }

    final newBalance = double.parse(
      (currentBalanceTnd - rounded).clamp(0.0, 999999.0).toStringAsFixed(2),
    );
    final withdrawalId = _generateId('RET');
    final channelStr = SignaliValidators.channelLabel(channel);
    final maskedDest = channel == PayoutChannel.rib
        ? 'RIB •••• ${cleanDest.substring(cleanDest.length - 4)}'
        : '$channelStr · ${cleanDest.substring(0, 2)} ••• ${cleanDest.substring(cleanDest.length - 3)}';
    final now = DateTime.now();
    final dateLabel = '${now.day.toString().padLeft(2, '0')}/${now.month.toString().padLeft(2, '0')}/${now.year}';
    final randNum = Random.secure().nextInt(900000) + 100000;
    final reference = 'TN-${channelStr.toUpperCase()}-$randNum';

    final batch = _db.batch();
    batch.update(_db.collection('users').doc(uid), {
      'balanceTnd': newBalance,
      'payoutChannel': channelStr,
      'payoutDestination': cleanDest,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    batch.set(_db.collection('withdrawals').doc(withdrawalId), {
      'id': withdrawalId,
      'citizenId': uid,
      'amountTnd': rounded,
      'channel': channelStr,
      'destination': maskedDest,
      'dateLabel': dateLabel,
      'status': 'en_cours',
      'reference': reference,
      'createdAt': FieldValue.serverTimestamp(),
    });
    await batch.commit();

    return {
      'newBalanceTnd': newBalance,
      'record': WithdrawalRecord(
        id: withdrawalId,
        citizenId: uid,
        amountTnd: rounded,
        channel: channel,
        destination: maskedDest,
        dateLabel: dateLabel,
        status: WithdrawalStatus.enCours,
        reference: reference,
      ),
    };
  }

  Future<String> authenticateAdminWithGoogle() async {
    final googleSignIn = GoogleSignIn(scopes: ['email']);
    final account = await googleSignIn.signIn();
    if (account == null) {
      throw const FirestoreServiceException(
        message: 'Connexion Google annulée.',
        statusCode: 401,
        code: 'GOOGLE_SIGNIN_CANCELLED',
      );
    }

    final googleAuth = await account.authentication;
    final credential = GoogleAuthProvider.credential(
      accessToken: googleAuth.accessToken,
      idToken: googleAuth.idToken,
    );
    final userCred = await _auth.signInWithCredential(credential);
    final user = userCred.user;
    if (user == null) {
      throw const FirestoreServiceException(
        message: 'Impossible d’ouvrir la session Firebase Autorités.',
        statusCode: 401,
        code: 'AUTH_FAILED',
      );
    }

    final email = (user.email ?? '').toLowerCase();
    var isAdmin = email == SignaliFirebaseOptions.adminAuthorityEmail;
    if (!isAdmin) {
      final adminDoc = await _db.collection('admins').doc(user.uid).get();
      isAdmin = adminDoc.exists;
    }

    if (!isAdmin) {
      await googleSignIn.signOut();
      await _auth.signOut();
      throw FirestoreServiceException(
        message:
            'Compte non autorisé ($email). Connectez-vous avec ${SignaliFirebaseOptions.adminAuthorityEmail}.',
        statusCode: 403,
        code: 'FORBIDDEN_ADMIN',
      );
    }

    return user.uid;
  }

  Future<AuthorityQueueData> loadAuthorityQueue() async {
    final reportsSnap = await _db.collection('reports').limit(100).get();
    final usersSnap = await _db.collection('users').limit(200).get();
    final withdrawalsSnap = await _db.collection('withdrawals').limit(100).get();

    final reportEntries = reportsSnap.docs
        .map((d) => MapEntry(_timestampToMs(d.data()['createdAt']), _mapReportDoc(d.id, d.data())))
        .toList()
      ..sort((a, b) => b.key.compareTo(a.key));
    final reports = reportEntries.map((e) => e.value).toList();

    final citizenSummaries = <String, CitizenAuthoritySummary>{};
    for (final uDoc in usersSnap.docs) {
      final data = uDoc.data();
      final cin = (data['cin'] ?? '').toString();
      citizenSummaries[uDoc.id] = CitizenAuthoritySummary(
        id: uDoc.id,
        cinLast4: cin.length >= 4 ? cin.substring(cin.length - 4) : cin,
        trustScore: (data['trustScore'] as num?)?.toInt() ?? 85,
        fullName: data['fullName']?.toString(),
        cinRectoUrl: data['cinRectoUrl']?.toString(),
        cinVersoUrl: data['cinVersoUrl']?.toString(),
      );
    }

    final validated = reports.where((r) => r.status == ReportStatus.valide).toList();
    final pending = reports.where((r) => r.status == ReportStatus.enAttente).toList();
    final rejected = reports.where((r) => r.status == ReportStatus.rejete).toList();

    final totalCitizenPaid = double.parse(
      validated.fold<double>(0.0, (sum, r) => sum + r.citizenRewardTnd).toStringAsFixed(2),
    );
    final totalStateCollected = double.parse(
      validated
          .fold<double>(
            0.0,
            (sum, r) => sum + double.parse((r.totalFineTnd * 0.25).toStringAsFixed(2)),
          )
          .toStringAsFixed(2),
    );

    return AuthorityQueueData(
      reports: reports,
      citizenSummaries: citizenSummaries,
      stats: SignaliStats(
        totalUsers: usersSnap.size,
        totalReports: reports.length,
        pendingReports: pending.length,
        validatedReports: validated.length,
        rejectedReports: rejected.length,
        totalWithdrawals: withdrawalsSnap.size,
        totalCitizenPaidTnd: totalCitizenPaid,
        totalStateCollectedTnd: totalStateCollected,
      ),
    );
  }

  Future<FineDistribution> validateReport({
    required String reportId,
    required double approvedFineTnd,
  }) async {
    final reportRef = _db.collection('reports').doc(reportId);
    final reportSnap = await reportRef.get();
    if (!reportSnap.exists || reportSnap.data() == null) {
      throw const FirestoreServiceException(
        message: 'Signalement introuvable.',
        statusCode: 404,
        code: 'REPORT_NOT_FOUND',
      );
    }
    final citizenId = (reportSnap.data()!['citizenId'] ?? '').toString();
    final split = FineDistribution.compute(approvedFineTnd);

    var currentTrust = 85;
    if (citizenId.isNotEmpty) {
      final userSnap = await _db.collection('users').doc(citizenId).get();
      if (userSnap.exists && userSnap.data() != null) {
        currentTrust = (userSnap.data()!['trustScore'] as num?)?.toInt() ?? 85;
      }
    }

    final batch = _db.batch();
    batch.update(reportRef, {
      'status': 'valide',
      'totalFineTnd': split.totalFineTnd,
      'citizenRewardTnd': split.citizenShareTnd,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    if (citizenId.isNotEmpty) {
      batch.update(_db.collection('users').doc(citizenId), {
        'balanceTnd': FieldValue.increment(split.citizenShareTnd),
        'trustScore': min(100, currentTrust + 2),
        'updatedAt': FieldValue.serverTimestamp(),
      });
    }
    await batch.commit();

    return split;
  }

  Future<void> rejectReport({
    required String reportId,
    required String reason,
  }) async {
    final uid = _auth.currentUser?.uid ?? 'authority';
    final cleanReason = reason.trim();
    final commentId = _generateId('COM');
    final body = 'Dossier rejeté : $cleanReason';

    final batch = _db.batch();
    batch.update(_db.collection('reports').doc(reportId), {
      'status': 'rejete',
      'citizenRewardTnd': 0.0,
      'rejectionReason': cleanReason,
      'updatedAt': FieldValue.serverTimestamp(),
    });
    batch.set(
      _db.collection('reports').doc(reportId).collection('comments').doc(commentId),
      {
        'id': commentId,
        'reportId': reportId,
        'authorUid': uid,
        'authorRole': 'authority',
        'authorLabel': _auth.currentUser?.email ?? 'Autorité municipale',
        'body': body.length > 500 ? body.substring(0, 500) : body,
        'createdAt': FieldValue.serverTimestamp(),
      },
    );
    await batch.commit();
  }

  Future<int> _deleteStoragePrefixRecursive(Reference prefixRef) async {
    var deleted = 0;
    final listing = await prefixRef.listAll();
    for (final item in listing.items) {
      await item.delete();
      deleted++;
    }
    for (final folder in listing.prefixes) {
      deleted += await _deleteStoragePrefixRecursive(folder);
    }
    return deleted;
  }

  Future<FirestoreResetResult> resetAllFirestoreAndStorageTestData() async {
    var clearedUsers = 0;
    var clearedReports = 0;
    var clearedComments = 0;
    var clearedWithdrawals = 0;
    var clearedLocks = 0;
    var clearedMediaFiles = 0;

    try {
      clearedMediaFiles += await _deleteStoragePrefixRecursive(_storage.ref('cin_documents'));
    } catch (_) {
      // ignorer si absent
    }
    try {
      clearedMediaFiles += await _deleteStoragePrefixRecursive(_storage.ref('reports'));
    } catch (_) {
      // ignorer si absent
    }

    final reportsSnap = await _db.collection('reports').limit(500).get();
    for (final rDoc in reportsSnap.docs) {
      final commentsSnap =
          await _db.collection('reports').doc(rDoc.id).collection('comments').limit(200).get();
      if (commentsSnap.docs.isNotEmpty) {
        final cBatch = _db.batch();
        for (final cDoc in commentsSnap.docs) {
          cBatch.delete(cDoc.ref);
          clearedComments++;
        }
        await cBatch.commit();
      }
    }
    if (reportsSnap.docs.isNotEmpty) {
      final rBatch = _db.batch();
      for (final rDoc in reportsSnap.docs) {
        rBatch.delete(rDoc.ref);
        clearedReports++;
      }
      await rBatch.commit();
    }

    final withdrawalsSnap = await _db.collection('withdrawals').limit(500).get();
    if (withdrawalsSnap.docs.isNotEmpty) {
      final wBatch = _db.batch();
      for (final wDoc in withdrawalsSnap.docs) {
        wBatch.delete(wDoc.ref);
        clearedWithdrawals++;
      }
      await wBatch.commit();
    }

    final usersSnap = await _db.collection('users').limit(500).get();
    if (usersSnap.docs.isNotEmpty) {
      final uBatch = _db.batch();
      for (final uDoc in usersSnap.docs) {
        final data = uDoc.data();
        final cin = (data['cin'] ?? '').toString();
        final phone = (data['phone'] ?? '').toString();
        if (cin.isNotEmpty) {
          uBatch.delete(_db.collection('cin_locks').doc(cin));
          clearedLocks++;
        }
        if (phone.isNotEmpty) {
          final pHash = SignaliCrypto.sha256Hex(phone);
          uBatch.delete(_db.collection('phone_locks').doc(pHash));
          clearedLocks++;
        }
        uBatch.delete(uDoc.ref);
        clearedUsers++;
      }
      await uBatch.commit();
    }

    return FirestoreResetResult(
      clearedUsers: clearedUsers,
      clearedReports: clearedReports,
      clearedComments: clearedComments,
      clearedWithdrawals: clearedWithdrawals,
      clearedLocks: clearedLocks,
      clearedMediaFiles: clearedMediaFiles,
    );
  }
}
