import crypto from 'node:crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  RateLimiter,
  hashSecret,
  signBearerToken,
  timingSafeStringMatch,
  verifyBearerToken,
  verifySecretHash,
  type AuthTokenPayload,
} from './auth.ts';
import {
  verifyFirebasePhoneIdToken,
  type FirebaseIdTokenVerifier,
} from './firebaseToken.ts';
import {
  CinOcrError,
  extractTunisianCinWithGemini,
  type CinOcrExtractor,
} from './cinOcr.ts';
import {
  defaultStore,
  type SignaliStoreEngine,
  type StoredCitizen,
  type StoredReport,
} from './store.ts';
import {
  ALLOWED_CATEGORIES,
  MAX_IMAGE_BYTES,
  computeFineSplit,
  detectImageFormat,
  isValidCin,
  isValidCitizenPassword,
  isValidOtp,
  isValidPayoutDestination,
  isValidPlate,
  isValidTunisianPhone,
  normalizePhone,
  normalizePlate,
  parseAndValidateGps,
  parseCitizenIdentifier,
  validateKycProfileFields,
  type InfractionCategory,
  type PayoutChannel,
} from './validation.ts';

const DUMMY_CITIZEN_HASH = hashSecret('SignaliTimingGuardPlaceholder!');

function sanitizeCitizen(citizen: StoredCitizen) {
  const { passwordHash: _passwordHash, cinPhotos, ...safe } = citizen;
  return {
    ...safe,
    cinPhotosVerified: Boolean(cinPhotos?.rectoFile && cinPhotos?.versoFile),
    cinPhotosCapturedAt: cinPhotos?.capturedAt,
  };
}

interface AuthenticatedRequest extends Request {
  auth?: AuthTokenPayload;
}

const DEFAULT_FINES: Record<InfractionCategory, number> = {
  circulation: 60,
  proprete: 100,
  urbanisme: 200,
};

function getBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim();
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost',
    'https://localhost',
    'capacitor://localhost',
  ]);
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    try {
      origins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // ignore malformed APP_URL
    }
  }
  const extra = process.env.SIGNALI_ALLOWED_ORIGINS ?? '';
  for (const item of extra.split(',')) {
    const trimmed = item.trim();
    if (trimmed) origins.add(trimmed);
  }
  return origins;
}

export function createSignaliApp(options?: {
  store?: SignaliStoreEngine;
  isProduction?: boolean;
  verifyFirebaseIdToken?: FirebaseIdTokenVerifier;
  extractCinFromImages?: CinOcrExtractor;
}) {
  const store = options?.store ?? defaultStore;
  const isProduction = options?.isProduction ?? process.env.NODE_ENV === 'production';
  const verifyFirebaseToken = options?.verifyFirebaseIdToken ?? verifyFirebasePhoneIdToken;
  const extractCinFromImages = options?.extractCinFromImages ?? extractTunisianCinWithGemini;
  const app = express();
  const rateLimiter = new RateLimiter();
  const allowedOrigins = getAllowedOrigins();

  // Sécurité globale & en-têtes HTTP (compatible iframe preview)
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self)');

    const origin = req.headers.origin;
    if (origin) {
      const hostOrigin = req.headers.host ? `https://${req.headers.host}` : '';
      const httpHostOrigin = req.headers.host ? `http://${req.headers.host}` : '';
      if (
        allowedOrigins.has(origin) ||
        origin === hostOrigin ||
        origin === httpHostOrigin
      ) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-Requested-With, X-Admin-Reset-Key'
        );
      } else if (req.path.startsWith('/api/')) {
        res.status(403).json({ error: 'Origine CORS non autorisée.', code: 'CORS_FORBIDDEN' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_IMAGE_BYTES,
      files: 1,
    },
  });

  const kycUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_IMAGE_BYTES,
      files: 2,
    },
  });

  const maybeKycMultipart = (req: Request, res: Response, next: NextFunction) => {
    if (req.is('multipart/form-data')) {
      kycUpload.fields([
        { name: 'cinRecto', maxCount: 1 },
        { name: 'cinVerso', maxCount: 1 },
      ])(req, res, next);
      return;
    }
    next();
  };

  const requireCitizen = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const payload = verifyBearerToken(getBearerToken(req));
    if (!payload || payload.role !== 'citizen') {
      res.status(401).json({ error: 'Session citoyenne requise.', code: 'UNAUTHORIZED' });
      return;
    }
    req.auth = payload;
    next();
  };

  const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const payload = verifyBearerToken(getBearerToken(req));
    if (!payload || payload.role !== 'admin') {
      res.status(401).json({ error: 'Authentification autorité/admin requise.', code: 'ADMIN_UNAUTHORIZED' });
      return;
    }
    req.auth = payload;
    next();
  };

  // 1. Santé publique sans fuite de variables sensibles
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      environment: isProduction ? 'production' : 'development',
      stats: store.getAggregatedStats(),
    });
  });

  // 2. Bootstrap session (zéro donnée mock injectée en production ou après purge)
  app.get('/api/bootstrap', (req: AuthenticatedRequest, res) => {
    const payload = verifyBearerToken(getBearerToken(req));
    const db = store.readDb();
    if (!payload || payload.role !== 'citizen') {
      res.json({
        authenticated: false,
        environment: isProduction ? 'production' : 'development',
        user: null,
        balanceTnd: 0,
        reports: [],
        withdrawals: [],
        stats: store.getAggregatedStats(),
      });
      return;
    }

    const user = db.users.find((u) => u.id === payload.sub);
    if (!user) {
      res.json({
        authenticated: false,
        environment: isProduction ? 'production' : 'development',
        user: null,
        balanceTnd: 0,
        reports: [],
        withdrawals: [],
        stats: store.getAggregatedStats(),
      });
      return;
    }

    const reports = db.reports.filter((r) => r.citizenId === user.id);
    const withdrawals = db.withdrawals.filter((w) => w.citizenId === user.id);
    res.json({
      authenticated: true,
      environment: isProduction ? 'production' : 'development',
      user: sanitizeCitizen(user),
      balanceTnd: user.balanceTnd,
      reports,
      withdrawals,
      stats: store.getAggregatedStats(),
    });
  });

  // 3. Authentification Citoyenne & KYC (CIN + Téléphone + OTP SMS)
  app.post('/api/auth/request-otp', (req, res) => {
    const clientIp = req.ip ?? 'unknown';
    const cin = String(req.body?.cin ?? '').trim();
    const rawPhone = String(req.body?.phone ?? '').trim();
    const phone = normalizePhone(rawPhone);

    if (!isValidCin(cin)) {
      res.status(400).json({
        error: 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.',
        code: 'INVALID_CIN',
      });
      return;
    }
    if (!isValidTunisianPhone(phone)) {
      res.status(400).json({
        error: 'Numéro tunisien (+216) à 8 chiffres requis.',
        code: 'INVALID_PHONE',
      });
      return;
    }

    if (!rateLimiter.check(`otp:${clientIp}:${phone}`, 5, 10 * 60 * 1000)) {
      res.status(429).json({
        error: 'Trop de demandes OTP. Patientez quelques minutes.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const db = store.readDb();
    db.otpChallenges = db.otpChallenges.filter((c) => c.phone !== phone);
    db.otpChallenges.push({
      id: crypto.randomUUID(),
      cin,
      phone,
      codeHash: hashSecret(otpCode),
      expiresAt: Date.now() + 5 * 60 * 1000,
      attempts: 0,
    });
    db.tempLogs.push({
      id: crypto.randomUUID(),
      action: 'OTP_REQUESTED',
      actorRole: 'citizen',
      createdAt: new Date().toISOString(),
    });
    store.writeDb(db);

    const responsePayload: Record<string, unknown> = {
      sent: true,
      expiresInSeconds: 300,
    };
    // En dehors de la production uniquement si aucune passerelle SMS n'est branchée
    if (!isProduction && !process.env.SIGNALI_SMS_API_KEY) {
      responsePayload.sandboxOtpPreview = otpCode;
    }
    res.json(responsePayload);
  });

  app.post('/api/auth/verify-kyc', (req, res) => {
    const cin = String(req.body?.cin ?? '').trim();
    const phone = normalizePhone(String(req.body?.phone ?? '').trim());
    const otp = String(req.body?.otp ?? '').trim();
    const payoutChannel = String(req.body?.payoutChannel ?? '').trim() as PayoutChannel;
    const payoutDestination = String(req.body?.payoutDestination ?? '').replace(/\s+/g, '');
    const fullName = String(req.body?.fullName ?? 'Citoyen Vérifié').trim().slice(0, 80) || 'Citoyen Vérifié';
    const hasPassword = req.body?.password !== undefined;
    const rawPassword = hasPassword ? String(req.body.password) : '';

    if (!isValidCin(cin) || !isValidTunisianPhone(phone)) {
      res.status(400).json({ error: 'CIN ou téléphone tunisien invalide.', code: 'INVALID_IDENTITY' });
      return;
    }
    if (hasPassword && !isValidCitizenPassword(rawPassword)) {
      res.status(400).json({
        error: 'Le mot de passe doit contenir au moins 8 caractères.',
        code: 'INVALID_PASSWORD',
      });
      return;
    }
    if (!isValidOtp(otp)) {
      res.status(400).json({ error: 'Code OTP à 6 chiffres requis.', code: 'INVALID_OTP_FORMAT' });
      return;
    }
    if (!['D17', 'Flouci', 'RIB'].includes(payoutChannel)) {
      res.status(400).json({ error: 'Canal de retrait invalide (D17, Flouci ou RIB).', code: 'INVALID_CHANNEL' });
      return;
    }
    if (!isValidPayoutDestination(payoutChannel, payoutDestination)) {
      res.status(400).json({
        error:
          payoutChannel === 'RIB'
            ? 'Un RIB bancaire tunisien valide comporte 20 chiffres.'
            : `Numéro ${payoutChannel} à 8 chiffres requis.`,
        code: 'INVALID_PAYOUT_DEST',
      });
      return;
    }

    const db = store.readDb();
    const phoneOwner = db.users.find((u) => u.phone === phone && u.cin !== cin);
    if (phoneOwner) {
      res.status(409).json({
        error: 'Ce numéro de téléphone est déjà associé à un autre compte Signali.',
        code: 'PHONE_ALREADY_IN_USE',
      });
      return;
    }

    const challenge = db.otpChallenges.find((c) => c.phone === phone && c.cin === cin);
    if (!challenge) {
      res.status(401).json({ error: 'Aucun code OTP actif. Demandez un nouveau SMS.', code: 'OTP_NOT_FOUND' });
      return;
    }
    if (challenge.expiresAt < Date.now()) {
      db.otpChallenges = db.otpChallenges.filter((c) => c.id !== challenge.id);
      store.writeDb(db);
      res.status(401).json({ error: 'Code OTP expiré.', code: 'OTP_EXPIRED' });
      return;
    }
    if (challenge.attempts >= 5) {
      res.status(429).json({ error: 'Nombre maximal de tentatives OTP atteint.', code: 'OTP_LOCKED' });
      return;
    }

    if (!verifySecretHash(otp, challenge.codeHash)) {
      challenge.attempts += 1;
      store.writeDb(db);
      res.status(401).json({ error: 'Code OTP incorrect.', code: 'OTP_MISMATCH' });
      return;
    }

    db.otpChallenges = db.otpChallenges.filter((c) => c.id !== challenge.id);

    let citizen = db.users.find((u) => u.cin === cin);
    const passwordHash = hasPassword ? hashSecret(rawPassword) : undefined;
    if (!citizen) {
      citizen = {
        id: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        ...(passwordHash ? { passwordHash } : {}),
        fullName,
        cin,
        phone,
        trustScore: 85,
        payoutChannel,
        payoutDestination,
        verified: true,
        balanceTnd: 0,
        createdAt: new Date().toISOString(),
      };
      db.users.push(citizen);
    } else {
      if (passwordHash) citizen.passwordHash = passwordHash;
      citizen.phone = phone;
      citizen.fullName = fullName || citizen.fullName;
      citizen.payoutChannel = payoutChannel;
      citizen.payoutDestination = payoutDestination;
      citizen.verified = true;
    }

    db.tempLogs.push({
      id: crypto.randomUUID(),
      action: 'CITIZEN_KYC_VERIFIED',
      actorRole: 'citizen',
      createdAt: new Date().toISOString(),
    });
    store.writeDb(db);

    const token = signBearerToken({
      sub: citizen.id,
      role: 'citizen',
      cinLast4: citizen.cin.slice(-4),
    });

    res.json({
      token,
      user: sanitizeCitizen(citizen),
      balanceTnd: citizen.balanceTnd,
      reports: db.reports.filter((r) => r.citizenId === citizen!.id),
      withdrawals: db.withdrawals.filter((w) => w.citizenId === citizen!.id),
    });
  });

  // 3a-bis. Vérification préalable d'unicité Étape 1 (CIN + Téléphone + Mot de passe avant envoi OTP)
  app.post('/api/auth/signup/check', (req, res) => {
    const clientIp = req.ip ?? 'unknown';
    if (!rateLimiter.check(`signup-check:${clientIp}`, 20, 10 * 60 * 1000)) {
      res.status(429).json({
        error: 'Trop de vérifications. Patientez quelques minutes.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    const cin = String(req.body?.cin ?? '').replace(/\s+/g, '').trim();
    const rawPhone = String(req.body?.phone ?? '').replace(/[\s()-]/g, '').trim();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidCin(cin)) {
      res.status(400).json({
        error: 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.',
        code: 'INVALID_CIN',
      });
      return;
    }

    const intlCandidate = rawPhone.startsWith('00') ? `+${rawPhone.slice(2)}` : rawPhone;
    const isIntl = intlCandidate.startsWith('+');
    if (isIntl && !/^\+[1-9]\d{6,14}$/.test(intlCandidate)) {
      res.status(400).json({
        error: 'Format téléphonique international invalide (ex. +216 22458910).',
        code: 'INVALID_PHONE',
      });
      return;
    }

    const normalizedPhone =
      !isIntl || intlCandidate.startsWith('+216')
        ? normalizePhone(intlCandidate)
        : intlCandidate;

    if ((!isIntl || intlCandidate.startsWith('+216')) && !isValidTunisianPhone(normalizedPhone)) {
      res.status(400).json({
        error: 'Numéro tunisien (+216) à 8 chiffres requis.',
        code: 'INVALID_PHONE',
      });
      return;
    }

    if (!isValidCitizenPassword(password)) {
      res.status(400).json({
        error: 'Le mot de passe doit contenir au moins 8 caractères.',
        code: 'INVALID_PASSWORD',
      });
      return;
    }

    const db = store.readDb();
    if (db.users.some((u) => u.cin === cin)) {
      res.status(409).json({
        error:
          'Un compte Signali existe déjà avec ce numéro de CIN. Utilisez l’onglet Connexion.',
        code: 'CIN_ALREADY_EXISTS',
      });
      return;
    }
    if (db.users.some((u) => u.phone === normalizedPhone)) {
      res.status(409).json({
        error:
          'Ce numéro de téléphone est déjà associé à un compte Signali. Utilisez l’onglet Connexion.',
        code: 'PHONE_ALREADY_EXISTS',
      });
      return;
    }

    res.json({ available: true });
  });

  // 3b-pre. Extraction OCR automatique des photos Recto / Verso de la CIN tunisienne
  app.post(
    '/api/auth/cin-ocr',
    kycUpload.fields([
      { name: 'recto', maxCount: 1 },
      { name: 'verso', maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      const clientIp = req.ip ?? 'unknown';
      if (!rateLimiter.check(`cin-ocr:${clientIp}`, 15, 10 * 60 * 1000)) {
        res.status(429).json({
          error: 'Trop de requêtes OCR. Complétez vos champs manuellement ou patientez quelques minutes.',
          code: 'RATE_LIMITED',
          allowManualFallback: true,
        });
        return;
      }

      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const rectoFile = files?.recto?.[0];
      const versoFile = files?.verso?.[0];

      if (!rectoFile?.buffer || !versoFile?.buffer) {
        res.status(400).json({
          error: 'Les captures caméra Recto et Verso de la CIN sont requises pour l’OCR.',
          code: 'MISSING_CIN_PHOTOS',
          allowManualFallback: true,
        });
        return;
      }

      const rectoFmt = detectImageFormat(rectoFile.buffer);
      const versoFmt = detectImageFormat(versoFile.buffer);
      if (!rectoFmt.valid || !rectoFmt.mime || !versoFmt.valid || !versoFmt.mime) {
        res.status(415).json({
          error: 'Format d’image CIN non supporté (JPEG, PNG ou WebP requis).',
          code: 'UNSUPPORTED_IMAGE_FORMAT',
          allowManualFallback: true,
        });
        return;
      }

      try {
        const extracted = await extractCinFromImages({
          recto: { buffer: rectoFile.buffer, mimeType: rectoFmt.mime },
          verso: { buffer: versoFile.buffer, mimeType: versoFmt.mime },
        });
        res.json({ extracted, source: 'gemini' });
      } catch (err) {
        if (err instanceof CinOcrError) {
          res.status(err.status).json({
            error: err.message,
            code: err.code,
            allowManualFallback: true,
          });
          return;
        }
        res.status(502).json({
          error: 'Lecture OCR automatique impossible. Saisissez ou corrigez vos champs manuellement.',
          code: 'OCR_FAILED',
          allowManualFallback: true,
        });
      }
    }
  );

  // 3b. Synchronisation Firebase Phone Authentication + Profil complet + Photos CIN protégées
  app.post('/api/auth/firebase-kyc', maybeKycMultipart, async (req, res) => {
    const idToken = String(req.body?.idToken ?? '').trim();
    const cin = String(req.body?.cin ?? '').replace(/\s+/g, '').trim();
    const payoutChannel = String(req.body?.payoutChannel ?? '').trim() as PayoutChannel;
    const payoutDestination = String(req.body?.payoutDestination ?? '').replace(/\s+/g, '');
    const firstNameRaw = req.body?.firstName !== undefined ? String(req.body.firstName) : '';
    const lastNameRaw = req.body?.lastName !== undefined ? String(req.body.lastName) : '';
    const birthDateRaw = req.body?.birthDate !== undefined ? String(req.body.birthDate) : '';
    const birthPlaceRaw = req.body?.birthPlace !== undefined ? String(req.body.birthPlace) : '';
    const addressRaw = req.body?.address !== undefined ? String(req.body.address) : '';
    const combinedName = `${firstNameRaw.trim()} ${lastNameRaw.trim()}`.trim();
    const fullName =
      combinedName.slice(0, 80) ||
      String(req.body?.fullName ?? 'Citoyen Vérifié').trim().slice(0, 80) ||
      'Citoyen Vérifié';
    const hasPassword = req.body?.password !== undefined && String(req.body.password).length > 0;
    const rawPassword = hasPassword ? String(req.body.password) : '';
    const isSignupMode = req.body?.mode === 'signup';

    if (!idToken || idToken.length > 8192) {
      res.status(400).json({
        error: 'Jeton d’authentification Firebase manquant.',
        code: 'MISSING_FIREBASE_TOKEN',
      });
      return;
    }
    if (!isValidCin(cin)) {
      res.status(400).json({
        error: 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.',
        code: 'INVALID_CIN',
      });
      return;
    }
    if (hasPassword && !isValidCitizenPassword(rawPassword)) {
      res.status(400).json({
        error: 'Le mot de passe doit contenir au moins 8 caractères.',
        code: 'INVALID_PASSWORD',
      });
      return;
    }
    if (!['D17', 'Flouci', 'RIB'].includes(payoutChannel)) {
      res.status(400).json({
        error: 'Canal de retrait invalide (D17, Flouci ou RIB).',
        code: 'INVALID_CHANNEL',
      });
      return;
    }
    if (!isValidPayoutDestination(payoutChannel, payoutDestination)) {
      res.status(400).json({
        error:
          payoutChannel === 'RIB'
            ? 'Un RIB bancaire tunisien valide comporte 20 chiffres.'
            : `Numéro ${payoutChannel} à 8 chiffres requis.`,
        code: 'INVALID_PAYOUT_DEST',
      });
      return;
    }

    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const rectoFile = files?.cinRecto?.[0];
    const versoFile = files?.cinVerso?.[0];

    let sanitizedIdentity:
      | { lastName: string; firstName: string; birthDate: string; birthPlace: string; address: string }
      | undefined;
    let rectoFormat: { ext: '.jpg' | '.png' | '.webp' } | undefined;
    let versoFormat: { ext: '.jpg' | '.png' | '.webp' } | undefined;

    if (isSignupMode) {
      const identityCheck = validateKycProfileFields({
        lastName: lastNameRaw,
        firstName: firstNameRaw,
        birthDate: birthDateRaw,
        birthPlace: birthPlaceRaw,
        address: addressRaw,
      });
      if (!identityCheck.valid || !identityCheck.sanitized) {
        res.status(400).json({
          error: identityCheck.error ?? 'Informations d’identité CIN incomplètes.',
          code: 'INVALID_IDENTITY_FIELDS',
        });
        return;
      }
      sanitizedIdentity = identityCheck.sanitized;

      if (!rectoFile?.buffer || !versoFile?.buffer) {
        res.status(400).json({
          error: 'Les deux photos caméra en direct de votre CIN (Recto et Verso) sont obligatoires.',
          code: 'MISSING_CIN_PHOTOS',
        });
        return;
      }
      const rFmt = detectImageFormat(rectoFile.buffer);
      const vFmt = detectImageFormat(versoFile.buffer);
      if (!rFmt.valid || !rFmt.ext || !vFmt.valid || !vFmt.ext) {
        res.status(415).json({
          error: 'Format photo CIN invalide. Utilisez la caméra en direct (JPEG, PNG ou WebP).',
          code: 'UNSUPPORTED_IMAGE_FORMAT',
        });
        return;
      }
      rectoFormat = { ext: rFmt.ext };
      versoFormat = { ext: vFmt.ext };
    } else if (rectoFile?.buffer || versoFile?.buffer) {
      if (!rectoFile?.buffer || !versoFile?.buffer) {
        res.status(400).json({
          error: 'Fournissez à la fois le Recto et le Verso de la CIN.',
          code: 'MISSING_CIN_PHOTOS',
        });
        return;
      }
      const rFmt = detectImageFormat(rectoFile.buffer);
      const vFmt = detectImageFormat(versoFile.buffer);
      if (!rFmt.valid || !rFmt.ext || !vFmt.valid || !vFmt.ext) {
        res.status(415).json({
          error: 'Format photo CIN invalide (JPEG, PNG ou WebP requis).',
          code: 'UNSUPPORTED_IMAGE_FORMAT',
        });
        return;
      }
      rectoFormat = { ext: rFmt.ext };
      versoFormat = { ext: vFmt.ext };
    }

    let verifiedFirebase;
    try {
      verifiedFirebase = await verifyFirebaseToken(idToken);
    } catch (err) {
      res.status(401).json({
        error:
          err instanceof Error
            ? err.message
            : 'Jeton Firebase Phone Auth invalide ou expiré.',
        code: 'INVALID_FIREBASE_TOKEN',
      });
      return;
    }

    const normalizedPhone = verifiedFirebase.phoneNumber.startsWith('+216')
      ? normalizePhone(verifiedFirebase.phoneNumber)
      : verifiedFirebase.phoneNumber;

    const db = store.readDb();
    if (isSignupMode && db.users.some((u) => u.cin === cin)) {
      res.status(409).json({
        error: 'Un compte Signali existe déjà avec ce numéro de CIN.',
        code: 'CIN_ALREADY_EXISTS',
      });
      return;
    }
    const phoneOwner = db.users.find((u) => u.phone === normalizedPhone && (isSignupMode || u.cin !== cin));
    if (phoneOwner) {
      res.status(409).json({
        error: 'Ce numéro de téléphone est déjà associé à un autre compte Signali.',
        code: 'PHONE_ALREADY_IN_USE',
      });
      return;
    }

    let savedCinPhotos: { rectoFile: string; versoFile: string; capturedAt: string } | undefined;
    if (rectoFile?.buffer && versoFile?.buffer && rectoFormat && versoFormat) {
      const rectoName = `kyc-recto-${crypto.randomUUID()}${rectoFormat.ext}`;
      const versoName = `kyc-verso-${crypto.randomUUID()}${versoFormat.ext}`;
      savedCinPhotos = {
        rectoFile: store.saveKycCinPhoto(rectoName, rectoFile.buffer),
        versoFile: store.saveKycCinPhoto(versoName, versoFile.buffer),
        capturedAt: new Date().toISOString(),
      };
    }

    let citizen = db.users.find(
      (u) => u.firebaseUid === verifiedFirebase.uid || u.cin === cin
    );
    const passwordHash = hasPassword ? hashSecret(rawPassword) : undefined;

    if (!citizen) {
      citizen = {
        id: `USR-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
        firebaseUid: verifiedFirebase.uid,
        ...(passwordHash ? { passwordHash } : {}),
        fullName,
        ...(sanitizedIdentity ?? {}),
        cin,
        phone: normalizedPhone,
        trustScore: 85,
        payoutChannel,
        payoutDestination,
        verified: true,
        ...(savedCinPhotos ? { cinPhotos: savedCinPhotos } : {}),
        balanceTnd: 0,
        createdAt: new Date().toISOString(),
      };
      db.users.push(citizen);
    } else {
      citizen.firebaseUid = verifiedFirebase.uid;
      if (passwordHash) citizen.passwordHash = passwordHash;
      citizen.phone = normalizedPhone;
      citizen.fullName = fullName || citizen.fullName;
      if (sanitizedIdentity) {
        citizen.firstName = sanitizedIdentity.firstName;
        citizen.lastName = sanitizedIdentity.lastName;
        citizen.birthDate = sanitizedIdentity.birthDate;
        citizen.birthPlace = sanitizedIdentity.birthPlace;
        citizen.address = sanitizedIdentity.address;
      }
      if (savedCinPhotos) {
        citizen.cinPhotos = savedCinPhotos;
      }
      citizen.payoutChannel = payoutChannel;
      citizen.payoutDestination = payoutDestination;
      citizen.verified = true;
    }

    db.tempLogs.push({
      id: crypto.randomUUID(),
      action: 'CITIZEN_FIREBASE_KYC_VERIFIED',
      actorRole: 'citizen',
      createdAt: new Date().toISOString(),
    });
    store.writeDb(db);

    const token = signBearerToken({
      sub: citizen.id,
      role: 'citizen',
      cinLast4: citizen.cin.slice(-4),
    });

    res.json({
      token,
      user: sanitizeCitizen(citizen),
      balanceTnd: citizen.balanceTnd,
      reports: db.reports.filter((r) => r.citizenId === citizen!.id),
      withdrawals: db.withdrawals.filter((w) => w.citizenId === citizen!.id),
    });
  });

  // 3c. Connexion Citoyenne (CIN 8 chiffres ou Téléphone +216... + Mot de passe hashé)
  app.post('/api/auth/login', (req, res) => {
    const clientIp = req.ip ?? 'unknown';
    const rawIdentifier = String(req.body?.identifier ?? '').trim();
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    const parsed = parseCitizenIdentifier(rawIdentifier);
    if (!parsed.valid) {
      res.status(400).json({
        error: parsed.error ?? 'Identifiant invalide.',
        code: 'INVALID_IDENTIFIER',
      });
      return;
    }

    if (!rawPassword || rawPassword.length > 128) {
      res.status(400).json({
        error: 'Mot de passe requis.',
        code: 'MISSING_PASSWORD',
      });
      return;
    }

    if (!rateLimiter.check(`citizen-login:${clientIp}:${parsed.cleaned}`, 10, 10 * 60 * 1000)) {
      res.status(429).json({
        error: 'Trop de tentatives de connexion. Patientez quelques minutes.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    const db = store.readDb();
    const citizen = db.users.find((u) => {
      if (parsed.cinCandidate && u.cin === parsed.cinCandidate) return true;
      if (parsed.phoneCandidate && u.phone === parsed.phoneCandidate) return true;
      return u.phone === parsed.cleaned;
    });

    const hashToCheck = citizen?.passwordHash ?? DUMMY_CITIZEN_HASH;
    const passwordMatches = verifySecretHash(rawPassword, hashToCheck);

    if (!citizen || !citizen.passwordHash || !passwordMatches) {
      res.status(401).json({
        error: 'Identifiant (CIN / téléphone) ou mot de passe incorrect.',
        code: 'INVALID_CREDENTIALS',
      });
      return;
    }

    db.tempLogs.push({
      id: crypto.randomUUID(),
      action: 'CITIZEN_LOGIN',
      actorRole: 'citizen',
      createdAt: new Date().toISOString(),
    });
    store.writeDb(db);

    const token = signBearerToken({
      sub: citizen.id,
      role: 'citizen',
      cinLast4: citizen.cin.slice(-4),
    });

    res.json({
      token,
      user: sanitizeCitizen(citizen),
      balanceTnd: citizen.balanceTnd,
      reports: db.reports.filter((r) => r.citizenId === citizen.id),
      withdrawals: db.withdrawals.filter((w) => w.citizenId === citizen.id),
    });
  });

  // 4. Portefeuille & Retraits
  app.get('/api/wallet/summary', requireCitizen, (req: AuthenticatedRequest, res) => {
    const db = store.readDb();
    const user = db.users.find((u) => u.id === req.auth?.sub);
    if (!user) {
      res.status(404).json({ error: 'Compte citoyen introuvable.', code: 'USER_NOT_FOUND' });
      return;
    }
    res.json({
      balanceTnd: user.balanceTnd,
      trustScore: user.trustScore,
      payoutChannel: user.payoutChannel,
      payoutDestination: user.payoutDestination,
      withdrawals: db.withdrawals.filter((w) => w.citizenId === user.id),
    });
  });

  app.post('/api/wallet/withdraw', requireCitizen, (req: AuthenticatedRequest, res) => {
    const amountTnd = Number(req.body?.amountTnd);
    const channel = String(req.body?.channel ?? '').trim() as PayoutChannel;
    const destination = String(req.body?.destination ?? '').replace(/\s+/g, '');

    if (!Number.isFinite(amountTnd) || amountTnd < 10) {
      res.status(400).json({ error: 'Montant minimum de retrait : 10.00 TND.', code: 'INVALID_AMOUNT' });
      return;
    }
    if (!['D17', 'Flouci', 'RIB'].includes(channel)) {
      res.status(400).json({ error: 'Canal de retrait invalide.', code: 'INVALID_CHANNEL' });
      return;
    }
    if (!isValidPayoutDestination(channel, destination)) {
      res.status(400).json({ error: 'Destination de retrait invalide.', code: 'INVALID_DESTINATION' });
      return;
    }

    const db = store.readDb();
    const user = db.users.find((u) => u.id === req.auth?.sub);
    if (!user) {
      res.status(404).json({ error: 'Compte citoyen introuvable.', code: 'USER_NOT_FOUND' });
      return;
    }
    const roundedAmount = Math.round(amountTnd * 100) / 100;
    if (roundedAmount > user.balanceTnd) {
      res.status(422).json({ error: 'Solde retirable insuffisant.', code: 'INSUFFICIENT_BALANCE' });
      return;
    }

    user.balanceTnd = Math.max(0, Math.round((user.balanceTnd - roundedAmount) * 100) / 100);
    user.payoutChannel = channel;
    user.payoutDestination = destination;

    const record = {
      id: `RET-${crypto.randomInt(1000, 9999)}`,
      citizenId: user.id,
      amountTnd: roundedAmount,
      channel,
      destination:
        channel === 'RIB'
          ? `RIB •••• ${destination.slice(-4)}`
          : `${channel} · ${destination.slice(0, 2)} ••• ${destination.slice(-3)}`,
      dateLabel: new Date().toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }),
      status: 'en_cours' as const,
      reference: `TN-${channel.toUpperCase()}-${crypto.randomInt(100000, 999999)}`,
      createdAt: new Date().toISOString(),
    };

    db.withdrawals.unshift(record);
    store.writeDb(db);

    res.status(201).json({
      newBalanceTnd: user.balanceTnd,
      record,
    });
  });

  // 5. Création & Suivi des Signalements (upload multipart strict + validation GPS)
  app.get('/api/reports', requireCitizen, (req: AuthenticatedRequest, res) => {
    const db = store.readDb();
    res.json({
      reports: db.reports.filter((r) => r.citizenId === req.auth?.sub),
    });
  });

  app.post(
    '/api/reports',
    requireCitizen,
    upload.single('evidence'),
    (req: AuthenticatedRequest, res: Response) => {
      const category = String(req.body?.category ?? '').trim() as InfractionCategory;
      const subCategory = String(req.body?.subCategory ?? '').trim();
      const location = String(req.body?.location ?? 'Position GPS certifiée').trim().slice(0, 120);
      const rawGps = String(req.body?.gpsCoords ?? '').trim();
      const timestamp = String(req.body?.timestamp ?? '').trim();
      const rawPlate = String(req.body?.licensePlate ?? '').trim();

      if (!ALLOWED_CATEGORIES.includes(category)) {
        res.status(400).json({ error: 'Catégorie d’infraction invalide.', code: 'INVALID_CATEGORY' });
        return;
      }
      if (subCategory.length < 3 || subCategory.length > 120) {
        res.status(400).json({ error: 'Sous-catégorie obligatoire (3 à 120 caractères).', code: 'INVALID_SUBCATEGORY' });
        return;
      }

      const gpsCheck = parseAndValidateGps(rawGps);
      if (!gpsCheck.valid || !gpsCheck.formatted) {
        res.status(400).json({
          error: 'Coordonnées GPS invalides ou absentes.',
          code: 'INVALID_GPS',
        });
        return;
      }

      if (!timestamp || timestamp.length < 4 || timestamp.length > 64) {
        res.status(400).json({ error: 'Horodatage requis.', code: 'INVALID_TIMESTAMP' });
        return;
      }

      if (category === 'circulation') {
        if (!rawPlate || !isValidPlate(rawPlate)) {
          res.status(400).json({
            error: 'Matricule véhicule valide requis pour Circulation & Stationnement.',
            code: 'INVALID_LICENSE_PLATE',
          });
          return;
        }
      }

      if (!req.file || !req.file.buffer) {
        res.status(400).json({
          error: 'Preuve photo capturée par caméra obligatoire (champ multipart evidence).',
          code: 'MISSING_EVIDENCE_IMAGE',
        });
        return;
      }

      const formatCheck = detectImageFormat(req.file.buffer);
      if (!formatCheck.valid || !formatCheck.ext) {
        res.status(415).json({
          error: 'Format image non supporté. Seuls JPEG, PNG et WebP valides sont acceptés.',
          code: 'UNSUPPORTED_IMAGE_FORMAT',
        });
        return;
      }

      const fileName = `${crypto.randomUUID()}${formatCheck.ext}`;
      const evidenceUrl = store.saveEvidenceFile(fileName, req.file.buffer);

      const db = store.readDb();
      const user = db.users.find((u) => u.id === req.auth?.sub);
      if (!user) {
        res.status(404).json({ error: 'Compte citoyen introuvable.', code: 'USER_NOT_FOUND' });
        return;
      }

      const split = computeFineSplit(DEFAULT_FINES[category]);
      const report: StoredReport = {
        id: `SIG-${crypto.randomInt(100000, 999999)}`,
        citizenId: user.id,
        category,
        subCategory,
        title: subCategory,
        location: location || 'Position GPS certifiée',
        gpsCoords: gpsCheck.formatted,
        timestamp,
        licensePlate: category === 'circulation' ? normalizePlate(rawPlate) : undefined,
        status: 'en_attente',
        totalFineTnd: split.totalFineTnd,
        citizenRewardTnd: split.citizenShareTnd,
        evidenceImage: evidenceUrl,
        createdAt: new Date().toISOString(),
      };

      db.reports.unshift(report);
      db.tempLogs.push({
        id: crypto.randomUUID(),
        action: `REPORT_CREATED:${report.id}`,
        actorRole: 'citizen',
        createdAt: new Date().toISOString(),
      });
      store.writeDb(db);

      res.status(201).json({ report });
    }
  );

  // Lecture sécurisée des preuves téléversées
  app.get('/api/media/:fileName', (req, res) => {
    const targetPath = store.readEvidenceFile(String(req.params.fileName ?? ''));
    if (!targetPath) {
      res.status(404).json({ error: 'Média introuvable.', code: 'MEDIA_NOT_FOUND' });
      return;
    }
    res.sendFile(targetPath);
  });

  // Lecture strictement protégée des photos CIN (propriétaire authentifié ou autorité/admin)
  app.get('/api/kyc/cin-photo/:side', requireCitizen, (req: AuthenticatedRequest, res) => {
    const side = String(req.params.side ?? '').trim();
    if (side !== 'recto' && side !== 'verso') {
      res.status(400).json({ error: 'Face CIN invalide (recto ou verso).', code: 'INVALID_CIN_SIDE' });
      return;
    }
    const db = store.readDb();
    const citizen = db.users.find((u) => u.id === req.auth?.sub);
    const fileName = side === 'recto' ? citizen?.cinPhotos?.rectoFile : citizen?.cinPhotos?.versoFile;
    if (!fileName) {
      res.status(404).json({ error: 'Photo CIN introuvable.', code: 'CIN_PHOTO_NOT_FOUND' });
      return;
    }
    const targetPath = store.readKycCinPhoto(fileName);
    if (!targetPath) {
      res.status(404).json({ error: 'Photo CIN introuvable.', code: 'CIN_PHOTO_NOT_FOUND' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(targetPath);
  });

  app.get('/api/authority/citizens/:citizenId/cin-photo/:side', requireAdmin, (req, res) => {
    const citizenId = String(req.params.citizenId ?? '').trim();
    const side = String(req.params.side ?? '').trim();
    if (side !== 'recto' && side !== 'verso') {
      res.status(400).json({ error: 'Face CIN invalide (recto ou verso).', code: 'INVALID_CIN_SIDE' });
      return;
    }
    const db = store.readDb();
    const citizen = db.users.find((u) => u.id === citizenId);
    const fileName = side === 'recto' ? citizen?.cinPhotos?.rectoFile : citizen?.cinPhotos?.versoFile;
    if (!fileName) {
      res.status(404).json({ error: 'Photo CIN introuvable.', code: 'CIN_PHOTO_NOT_FOUND' });
      return;
    }
    const targetPath = store.readKycCinPhoto(fileName);
    if (!targetPath) {
      res.status(404).json({ error: 'Photo CIN introuvable.', code: 'CIN_PHOTO_NOT_FOUND' });
      return;
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(targetPath);
  });

  // 6. Administration, Modération Autorités & Réinitialisation Sécurisée
  app.get('/api/admin/status', (_req, res) => {
    const db = store.readDb();
    const envPasscodeConfigured = Boolean(
      process.env.SIGNALI_ADMIN_PASSCODE && process.env.SIGNALI_ADMIN_PASSCODE.trim().length > 0
    );
    res.json({
      envPasscodeConfigured,
      needsInitialClaim: !envPasscodeConfigured && db.adminAccounts.length === 0,
      stats: store.getAggregatedStats(),
    });
  });

  app.post('/api/admin/bootstrap-claim', (req, res) => {
    const envPasscodeConfigured = Boolean(
      process.env.SIGNALI_ADMIN_PASSCODE && process.env.SIGNALI_ADMIN_PASSCODE.trim().length > 0
    );
    const db = store.readDb();
    if (envPasscodeConfigured || db.adminAccounts.length > 0) {
      res.status(409).json({
        error: 'Compte administrateur déjà configuré.',
        code: 'ADMIN_ALREADY_CLAIMED',
      });
      return;
    }

    const email = String(req.body?.email ?? 'admin@signali.tn').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Adresse email administrateur invalide.', code: 'INVALID_EMAIL' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({
        error: 'Le mot de passe administrateur doit contenir au moins 8 caractères.',
        code: 'WEAK_PASSWORD',
      });
      return;
    }

    const admin = {
      id: `ADM-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      email,
      role: 'super_admin' as const,
      passwordHash: hashSecret(password),
      createdAt: new Date().toISOString(),
    };
    db.adminAccounts.push(admin);
    store.writeDb(db);

    const token = signBearerToken({ sub: admin.id, role: 'admin' });
    res.status(201).json({
      token,
      admin: { id: admin.id, email: admin.email, role: admin.role },
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const clientIp = req.ip ?? 'unknown';
    if (!rateLimiter.check(`admin_login:${clientIp}`, 10, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Trop de tentatives de connexion.', code: 'RATE_LIMITED' });
      return;
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const envPasscode = process.env.SIGNALI_ADMIN_PASSCODE?.trim();
    const envEmail = process.env.SIGNALI_ADMIN_EMAIL?.trim().toLowerCase();

    if (envPasscode) {
      if (
        (!envEmail || email === envEmail) &&
        timingSafeStringMatch(password, envPasscode)
      ) {
        const token = signBearerToken({ sub: 'ADM-ENV-PRIMARY', role: 'admin' });
        res.json({
          token,
          admin: { id: 'ADM-ENV-PRIMARY', email: envEmail || email || 'admin@signali.tn', role: 'super_admin' },
        });
        return;
      }
      res.status(401).json({ error: 'Identifiants administrateur invalides.', code: 'INVALID_CREDENTIALS' });
      return;
    }

    const db = store.readDb();
    const found = db.adminAccounts.find((a) => a.email === email);
    if (!found || !verifySecretHash(password, found.passwordHash)) {
      res.status(401).json({ error: 'Identifiants administrateur invalides.', code: 'INVALID_CREDENTIALS' });
      return;
    }

    const token = signBearerToken({ sub: found.id, role: 'admin' });
    res.json({
      token,
      admin: { id: found.id, email: found.email, role: found.role },
    });
  });

  app.get('/api/authority/reports', requireAdmin, (_req, res) => {
    const db = store.readDb();
    const citizenSummaries = Object.fromEntries(
      db.users.map((u) => [
        u.id,
        {
          id: u.id,
          cinLast4: u.cin.slice(-4),
          trustScore: u.trustScore,
        },
      ])
    );
    res.json({
      reports: db.reports,
      citizenSummaries,
      stats: store.getAggregatedStats(),
    });
  });

  app.post('/api/authority/reports/:id/validate', requireAdmin, (req, res) => {
    const reportId = String(req.params.id ?? '').trim();
    const approvedFineTnd = Number(req.body?.approvedFineTnd);

    if (!Number.isFinite(approvedFineTnd) || approvedFineTnd < 20 || approvedFineTnd > 10000) {
      res.status(400).json({
        error: 'Montant d’amende invalide (20 à 10 000 TND requis).',
        code: 'INVALID_FINE_AMOUNT',
      });
      return;
    }

    const db = store.readDb();
    const report = db.reports.find((r) => r.id === reportId);
    if (!report) {
      res.status(404).json({ error: 'Signalement introuvable.', code: 'REPORT_NOT_FOUND' });
      return;
    }
    if (report.status !== 'en_attente') {
      res.status(409).json({ error: 'Ce signalement a déjà été instruit.', code: 'REPORT_ALREADY_DECIDED' });
      return;
    }

    const distribution = computeFineSplit(approvedFineTnd);
    report.status = 'valide';
    report.totalFineTnd = distribution.totalFineTnd;
    report.citizenRewardTnd = distribution.citizenShareTnd;
    report.rejectionReason = undefined;

    const citizen = db.users.find((u) => u.id === report.citizenId);
    if (citizen) {
      citizen.balanceTnd =
        Math.round((citizen.balanceTnd + distribution.citizenShareTnd) * 100) / 100;
      citizen.trustScore = Math.min(100, citizen.trustScore + 2);
    }

    db.tempLogs.push({
      id: crypto.randomUUID(),
      action: `REPORT_VALIDATED:${report.id}`,
      actorRole: 'admin',
      createdAt: new Date().toISOString(),
    });
    store.writeDb(db);

    res.json({
      updatedReport: report,
      distribution,
      citizenCreditTnd: distribution.citizenShareTnd,
      stats: store.getAggregatedStats(),
    });
  });

  app.post('/api/authority/reports/:id/reject', requireAdmin, (req, res) => {
    const reportId = String(req.params.id ?? '').trim();
    const reason = String(req.body?.reason ?? '').trim();

    if (reason.length < 5 || reason.length > 300) {
      res.status(400).json({
        error: 'Motif de rejet obligatoire (5 à 300 caractères).',
        code: 'INVALID_REJECTION_REASON',
      });
      return;
    }

    const db = store.readDb();
    const report = db.reports.find((r) => r.id === reportId);
    if (!report) {
      res.status(404).json({ error: 'Signalement introuvable.', code: 'REPORT_NOT_FOUND' });
      return;
    }
    if (report.status !== 'en_attente') {
      res.status(409).json({ error: 'Ce signalement a déjà été instruit.', code: 'REPORT_ALREADY_DECIDED' });
      return;
    }

    report.status = 'rejete';
    report.citizenRewardTnd = 0;
    report.rejectionReason = reason;

    db.tempLogs.push({
      id: crypto.randomUUID(),
      action: `REPORT_REJECTED:${report.id}`,
      actorRole: 'admin',
      createdAt: new Date().toISOString(),
    });
    store.writeDb(db);

    res.json({
      updatedReport: report,
      stats: store.getAggregatedStats(),
    });
  });

  // 7. Purge sécurisée de toutes les données de test (préserve le schéma et les comptes admin)
  app.post('/api/admin/reset-test-data', (req, res) => {
    const bearer = verifyBearerToken(getBearerToken(req));
    const resetHeader = String(req.headers['x-admin-reset-key'] ?? '');
    const envResetKey = process.env.SIGNALI_ADMIN_RESET_KEY ?? '';

    const authorizedByToken = bearer?.role === 'admin';
    const authorizedByKey =
      Boolean(envResetKey) && timingSafeStringMatch(resetHeader, envResetKey);

    if (!authorizedByToken && !authorizedByKey) {
      res.status(403).json({
        error: 'Droits administrateur ou clé X-Admin-Reset-Key valide requis.',
        code: 'RESET_FORBIDDEN',
      });
      return;
    }

    const resetResult = store.resetTestData();
    res.json({
      ok: true,
      message: 'Données de test purgées et compteurs remis à zéro.',
      ...resetResult,
      stats: store.getAggregatedStats(),
    });
  });

  // Gestionnaire d'erreurs global sans fuite de stack trace
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          error: 'Image trop volumineuse (maximum 5 Mo autorisé).',
          code: 'IMAGE_TOO_LARGE',
        });
        return;
      }
      res.status(400).json({ error: 'Erreur de téléversement multipart.', code: 'UPLOAD_ERROR' });
      return;
    }
    res.status(500).json({
      error: 'Erreur interne du serveur Signali.',
      code: 'INTERNAL_ERROR',
    });
  });

  return app;
}
