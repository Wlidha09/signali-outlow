import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createSignaliApp } from './app.ts';
import {
  CinOcrError,
  sanitizeCinOcrPayload,
  type CinOcrExtractor,
} from './cinOcr.ts';
import {
  resolveConfiguredFirebaseProjectId,
  type FirebaseIdTokenVerifier,
} from './firebaseToken.ts';
import { SignaliStoreEngine } from './store.ts';

function makeTempStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'signali-test-'));
  const store = new SignaliStoreEngine({
    dbPath: path.join(dir, 'signali-db.json'),
    uploadDir: path.join(dir, 'evidence'),
    kycDir: path.join(dir, 'kyc-private'),
  });
  return { dir, store };
}

async function startServer(
  isProduction: boolean,
  verifyFirebaseIdToken?: FirebaseIdTokenVerifier,
  extractCinFromImages?: CinOcrExtractor
) {
  const { dir, store } = makeTempStore();
  const app = createSignaliApp({
    store,
    isProduction,
    verifyFirebaseIdToken,
    extractCinFromImages,
  });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    dir,
    store,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('Production bootstrap starts completely empty with zero seeded mock data', async () => {
  const srv = await startServer(true);
  try {
    const res = await fetch(`${srv.baseUrl}/api/bootstrap`);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      authenticated: boolean;
      environment: string;
      user: unknown;
      balanceTnd: number;
      reports: unknown[];
      withdrawals: unknown[];
      stats: { totalUsers: number; totalReports: number; totalWithdrawals: number };
    };
    assert.equal(data.authenticated, false);
    assert.equal(data.environment, 'production');
    assert.equal(data.user, null);
    assert.equal(data.balanceTnd, 0);
    assert.equal(data.reports.length, 0);
    assert.equal(data.withdrawals.length, 0);
    assert.equal(data.stats.totalUsers, 0);
    assert.equal(data.stats.totalReports, 0);
    assert.equal(data.stats.totalWithdrawals, 0);

    // En production, request-otp ne doit pas exposer sandboxOtpPreview
    const otpRes = await fetch(`${srv.baseUrl}/api/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cin: '09481234', phone: '22458910' }),
    });
    assert.equal(otpRes.status, 200);
    const otpBody = (await otpRes.json()) as { sent: boolean; sandboxOtpPreview?: string };
    assert.equal(otpBody.sent, true);
    assert.equal(otpBody.sandboxOtpPreview, undefined);
  } finally {
    await srv.close();
  }
});

test('Full E2E citizen + authority + multipart validation + resetTestData preserves admin', async () => {
  const srv = await startServer(false);
  try {
    // 1. Demande OTP hors-prod + vérification KYC
    const otpRes = await fetch(`${srv.baseUrl}/api/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cin: '09481234', phone: '22458910' }),
    });
    assert.equal(otpRes.status, 200);
    const otpData = (await otpRes.json()) as { sandboxOtpPreview: string };
    assert.match(otpData.sandboxOtpPreview, /^\d{6}$/);

    const kycRes = await fetch(`${srv.baseUrl}/api/auth/verify-kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Amira Test',
        cin: '09481234',
        phone: '22458910',
        otp: otpData.sandboxOtpPreview,
        payoutChannel: 'D17',
        payoutDestination: '22458910',
      }),
    });
    assert.equal(kycRes.status, 200);
    const kycData = (await kycRes.json()) as { token: string; balanceTnd: number };
    assert.ok(kycData.token);
    assert.equal(kycData.balanceTnd, 0);

    // 2. Rejet fichier non-image (magic bytes texte -> HTTP 415)
    const badForm = new FormData();
    badForm.set('category', 'circulation');
    badForm.set('subCategory', 'Stationnement en double file');
    badForm.set('gpsCoords', '36.7992° N, 10.1802° E');
    badForm.set('timestamp', '2026-12-08 · 10:00');
    badForm.set('licensePlate', '123 TUN 4567');
    badForm.set('evidence', new Blob(['not an image'], { type: 'text/plain' }), 'fake.jpg');
    const badImgRes = await fetch(`${srv.baseUrl}/api/reports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${kycData.token}` },
      body: badForm,
    });
    assert.equal(badImgRes.status, 415);

    // 3. Rejet GPS invalide (HTTP 400)
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
    const badGpsForm = new FormData();
    badGpsForm.set('category', 'proprete');
    badGpsForm.set('subCategory', 'Dépôt sauvage de gravats');
    badGpsForm.set('gpsCoords', '99.0, 200.0');
    badGpsForm.set('timestamp', '2026-12-08 · 10:01');
    badGpsForm.set('evidence', new Blob([jpegBytes], { type: 'image/jpeg' }), 'proof.jpg');
    const badGpsRes = await fetch(`${srv.baseUrl}/api/reports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${kycData.token}` },
      body: badGpsForm,
    });
    assert.equal(badGpsRes.status, 400);

    // 4. Signalement multipart JPEG valide
    const goodForm = new FormData();
    goodForm.set('category', 'circulation');
    goodForm.set('subCategory', 'Stationnement en double file');
    goodForm.set('gpsCoords', '36.7992° N, 10.1802° E');
    goodForm.set('timestamp', '2026-12-08 · 10:05');
    goodForm.set('licensePlate', '123 tun 4567');
    goodForm.set('evidence', new Blob([jpegBytes], { type: 'image/jpeg' }), 'proof.jpg');

    const reportRes = await fetch(`${srv.baseUrl}/api/reports`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${kycData.token}` },
      body: goodForm,
    });
    assert.equal(reportRes.status, 201);
    const reportBody = (await reportRes.json()) as { report: { id: string; evidenceImage: string; licensePlate: string } };
    assert.equal(reportBody.report.licensePlate, '123 TUN 4567');
    assert.match(reportBody.report.evidenceImage, /^\/api\/media\/.+\.jpg$/);

    // Lecture du média téléversé
    const mediaRes = await fetch(`${srv.baseUrl}${reportBody.report.evidenceImage}`);
    assert.equal(mediaRes.status, 200);

    // 5. Activation compte admin + validation 100 TND -> crédit 70.00 TND
    const claimRes = await fetch(`${srv.baseUrl}/api/admin/bootstrap-claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'agent@signali.tn', password: 'StrongPassword123!' }),
    });
    assert.equal(claimRes.status, 201);
    const claimData = (await claimRes.json()) as { token: string };
    assert.ok(claimData.token);

    const valRes = await fetch(
      `${srv.baseUrl}/api/authority/reports/${reportBody.report.id}/validate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${claimData.token}`,
        },
        body: JSON.stringify({ approvedFineTnd: 100 }),
      }
    );
    assert.equal(valRes.status, 200);
    const valData = (await valRes.json()) as { citizenCreditTnd: number };
    assert.equal(valData.citizenCreditTnd, 70);

    // 6. Retrait citoyen 20 TND -> nouveau solde 50 TND
    const wdRes = await fetch(`${srv.baseUrl}/api/wallet/withdraw`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${kycData.token}`,
      },
      body: JSON.stringify({ amountTnd: 20, channel: 'D17', destination: '22458910' }),
    });
    assert.equal(wdRes.status, 201);
    const wdData = (await wdRes.json()) as { newBalanceTnd: number };
    assert.equal(wdData.newBalanceTnd, 50);

    // 7. Rejet reset sans autorisation (403)
    const unauthReset = await fetch(`${srv.baseUrl}/api/admin/reset-test-data`, { method: 'POST' });
    assert.equal(unauthReset.status, 403);

    // 8. Purge sécurisée admin -> remet à zéro utilisateurs/signalements/retraits/médias, garde l'admin
    const resetRes = await fetch(`${srv.baseUrl}/api/admin/reset-test-data`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${claimData.token}` },
    });
    assert.equal(resetRes.status, 200);
    const resetData = (await resetRes.json()) as {
      ok: boolean;
      clearedUsers: number;
      clearedReports: number;
      clearedWithdrawals: number;
      clearedMediaFiles: number;
      preservedAdmins: number;
      stats: { totalUsers: number; totalReports: number; totalWithdrawals: number; totalCitizenPaidTnd: number };
    };
    assert.equal(resetData.ok, true);
    assert.equal(resetData.clearedUsers, 1);
    assert.equal(resetData.clearedReports, 1);
    assert.equal(resetData.clearedWithdrawals, 1);
    assert.equal(resetData.clearedMediaFiles, 1);
    assert.equal(resetData.preservedAdmins, 1);
    assert.equal(resetData.stats.totalUsers, 0);
    assert.equal(resetData.stats.totalReports, 0);
    assert.equal(resetData.stats.totalWithdrawals, 0);
    assert.equal(resetData.stats.totalCitizenPaidTnd, 0);

    // Le compte admin préservé peut toujours se reconnecter après la purge
    const loginRes = await fetch(`${srv.baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'agent@signali.tn', password: 'StrongPassword123!' }),
    });
    assert.equal(loginRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('Firebase Phone Auth KYC sync links firebaseUid, issues Signali session, and resets cleanly', async () => {
  // Vérifie la résolution automatique du project_id depuis google-services.json si env absent
  const configuredProjectId = resolveConfiguredFirebaseProjectId();
  assert.ok(configuredProjectId.length > 0);

  const mockVerifier: FirebaseIdTokenVerifier = async (token) => {
    if (token !== 'valid-firebase-id-token') {
      throw new Error('Jeton Firebase invalide.');
    }
    return {
      uid: 'fb-uid-tn-01',
      phoneNumber: '+21622458910',
      projectId: configuredProjectId,
    };
  };

  const srv = await startServer(true, mockVerifier);
  try {
    // 1. Rejet token Firebase invalide (HTTP 401)
    const badTokenRes = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: 'bad-token',
        fullName: 'Nadia Ben Ali',
        cin: '09481234',
        payoutChannel: 'D17',
        payoutDestination: '22458910',
      }),
    });
    assert.equal(badTokenRes.status, 401);

    // 2. Rejet CIN invalide (HTTP 400)
    const badCinRes = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: 'valid-firebase-id-token',
        fullName: 'Nadia Ben Ali',
        cin: '123',
        payoutChannel: 'D17',
        payoutDestination: '22458910',
      }),
    });
    assert.equal(badCinRes.status, 400);

    // 3. Synchronisation réussie -> profil citoyen lié à firebaseUid + session Signali active
    const okRes = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: 'valid-firebase-id-token',
        fullName: 'Nadia Ben Ali',
        cin: '09481234',
        payoutChannel: 'D17',
        payoutDestination: '22458910',
      }),
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as {
      token: string;
      user: { firebaseUid: string; phone: string; cin: string; verified: boolean };
      balanceTnd: number;
    };
    assert.ok(okBody.token);
    assert.equal(okBody.user.firebaseUid, 'fb-uid-tn-01');
    assert.equal(okBody.user.phone, '22458910');
    assert.equal(okBody.user.cin, '09481234');
    assert.equal(okBody.user.verified, true);
    assert.equal(okBody.balanceTnd, 0);

    // 4. La session /api/bootstrap reconnaît le citoyen synchronisé
    const bootRes = await fetch(`${srv.baseUrl}/api/bootstrap`, {
      headers: { Authorization: `Bearer ${okBody.token}` },
    });
    assert.equal(bootRes.status, 200);
    const bootBody = (await bootRes.json()) as {
      authenticated: boolean;
      user: { firebaseUid: string };
    };
    assert.equal(bootBody.authenticated, true);
    assert.equal(bootBody.user.firebaseUid, 'fb-uid-tn-01');

    // 5. Réinitialisation des données de test : supprime le citoyen lié sans casser la structure
    const claimRes = await fetch(`${srv.baseUrl}/api/admin/bootstrap-claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'agent@signali.tn', password: 'StrongPassword123!' }),
    });
    assert.equal(claimRes.status, 201);
    const claimBody = (await claimRes.json()) as { token: string };

    const resetRes = await fetch(`${srv.baseUrl}/api/admin/reset-test-data`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${claimBody.token}` },
    });
    assert.equal(resetRes.status, 200);
    const resetBody = (await resetRes.json()) as {
      clearedUsers: number;
      preservedAdmins: number;
      stats: { totalUsers: number };
    };
    assert.equal(resetBody.clearedUsers, 1);
    assert.equal(resetBody.preservedAdmins, 1);
    assert.equal(resetBody.stats.totalUsers, 0);

    // Ancien token ne retourne plus un profil actif
    const afterBoot = await fetch(`${srv.baseUrl}/api/bootstrap`, {
      headers: { Authorization: `Bearer ${okBody.token}` },
    });
    const afterBootBody = (await afterBoot.json()) as { authenticated: boolean; user: unknown };
    assert.equal(afterBootBody.authenticated, false);
    assert.equal(afterBootBody.user, null);
  } finally {
    await srv.close();
  }
});

test('Citizen signup with hashed password and login via CIN or +216 phone', async () => {
  const srv = await startServer(false);
  try {
    // 1. Demande OTP
    const otpRes = await fetch(`${srv.baseUrl}/api/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cin: '09481234', phone: '22458910' }),
    });
    assert.equal(otpRes.status, 200);
    const otpData = (await otpRes.json()) as { sandboxOtpPreview: string };

    // 2. Mot de passe trop court rejeté (HTTP 400)
    const weakPwdRes = await fetch(`${srv.baseUrl}/api/auth/verify-kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Youssef Trabelsi',
        cin: '09481234',
        phone: '22458910',
        otp: otpData.sandboxOtpPreview,
        password: '123',
        payoutChannel: 'D17',
        payoutDestination: '22458910',
      }),
    });
    assert.equal(weakPwdRes.status, 400);

    // 3. Inscription avec mot de passe fort -> passwordHash jamais exposé
    const signupRes = await fetch(`${srv.baseUrl}/api/auth/verify-kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Youssef Trabelsi',
        cin: '09481234',
        phone: '22458910',
        otp: otpData.sandboxOtpPreview,
        password: 'Signali2026!',
        payoutChannel: 'D17',
        payoutDestination: '22458910',
      }),
    });
    assert.equal(signupRes.status, 200);
    const signupData = (await signupRes.json()) as {
      token: string;
      user: { id: string; cin: string; phone: string; passwordHash?: string };
    };
    assert.ok(signupData.token);
    assert.equal(signupData.user.passwordHash, undefined);

    // 4. Connexion avec N° CIN (8 chiffres) + mot de passe
    const cinLoginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: '09481234',
        password: 'Signali2026!',
      }),
    });
    assert.equal(cinLoginRes.status, 200);
    const cinLoginData = (await cinLoginRes.json()) as {
      token: string;
      user: { id: string; cin: string; passwordHash?: string };
    };
    assert.ok(cinLoginData.token);
    assert.equal(cinLoginData.user.id, signupData.user.id);
    assert.equal(cinLoginData.user.passwordHash, undefined);

    // 5. Connexion avec numéro +216 + mot de passe
    const phoneLoginRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: '+216 22 458 910',
        password: 'Signali2026!',
      }),
    });
    assert.equal(phoneLoginRes.status, 200);
    const phoneLoginData = (await phoneLoginRes.json()) as {
      token: string;
      user: { id: string };
    };
    assert.equal(phoneLoginData.user.id, signupData.user.id);

    // 6. Mauvais mot de passe -> 401
    const badPwdLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: '09481234',
        password: 'WrongPassword!',
      }),
    });
    assert.equal(badPwdLogin.status, 401);

    // 7. Identifiant invalide -> 400
    const badIdLogin = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: '123',
        password: 'Signali2026!',
      }),
    });
    assert.equal(badIdLogin.status, 400);
  } finally {
    await srv.close();
  }
});

test('Signup Step 1 (/api/auth/signup/check) & Step 2 Firebase KYC enforce uniqueness', async () => {
  const mockVerifier: FirebaseIdTokenVerifier = async (idToken: string) => {
    if (idToken === 'valid-token-user-1') {
      return { uid: 'fb-uid-1', phoneNumber: '+21622458910', projectId: 'signali-test-project' };
    }
    if (idToken === 'valid-token-user-2-dup-phone') {
      return { uid: 'fb-uid-2', phoneNumber: '+21622458910', projectId: 'signali-test-project' };
    }
    throw new Error('Invalid Firebase token');
  };

  const srv = await startServer(false, mockVerifier);
  try {
    // 1. Validation Step 1 : CIN invalide -> 400
    const badCin = await fetch(`${srv.baseUrl}/api/auth/signup/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cin: '1234',
        phone: '+21622458910',
        password: 'Signali2026!',
      }),
    });
    assert.equal(badCin.status, 400);

    // 2. Validation Step 1 : Téléphone TN invalide -> 400
    const badPhone = await fetch(`${srv.baseUrl}/api/auth/signup/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cin: '09481234',
        phone: '+216123',
        password: 'Signali2026!',
      }),
    });
    assert.equal(badPhone.status, 400);

    // 3. Validation Step 1 : Mot de passe trop court -> 400
    const badPwd = await fetch(`${srv.baseUrl}/api/auth/signup/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cin: '09481234',
        phone: '+21622458910',
        password: 'short',
      }),
    });
    assert.equal(badPwd.status, 400);

    // 4. Vérification disponibilité réussie -> 200 { available: true }
    const availRes = await fetch(`${srv.baseUrl}/api/auth/signup/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cin: '09481234',
        phone: '+216 22 458 910',
        password: 'Signali2026!',
      }),
    });
    assert.equal(availRes.status, 200);
    const availJson = (await availRes.json()) as { available: boolean };
    assert.equal(availJson.available, true);

    // 5. Finalisation signup Firebase KYC réussie (avec photos CIN Recto/Verso + identité complète)
    const sampleJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
    ]);
    const buildSignupForm = (idToken: string, cinVal: string, payoutDest: string) => {
      const form = new FormData();
      form.set('idToken', idToken);
      form.set('cin', cinVal);
      form.set('firstName', 'Amira');
      form.set('lastName', 'Ben Salem');
      form.set('birthDate', '14/05/1995');
      form.set('birthPlace', 'Tunis');
      form.set('address', '14 Av. de la Liberté, 1002 Tunis');
      form.set('password', 'Signali2026!');
      form.set('payoutChannel', 'D17');
      form.set('payoutDestination', payoutDest);
      form.set('mode', 'signup');
      form.set('cinRecto', new Blob([sampleJpeg], { type: 'image/jpeg' }), 'recto.jpg');
      form.set('cinVerso', new Blob([sampleJpeg], { type: 'image/jpeg' }), 'verso.jpg');
      return form;
    };

    const createRes = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      body: buildSignupForm('valid-token-user-1', '09481234', '22458910'),
    });
    assert.equal(createRes.status, 200);

    // 6. Doublon CIN détecté en Étape 1 -> 409 CIN_ALREADY_EXISTS
    const dupCin = await fetch(`${srv.baseUrl}/api/auth/signup/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cin: '09481234',
        phone: '+21629112233',
        password: 'Signali2026!',
      }),
    });
    assert.equal(dupCin.status, 409);
    const dupCinJson = (await dupCin.json()) as { code: string };
    assert.equal(dupCinJson.code, 'CIN_ALREADY_EXISTS');

    // 7. Doublon Téléphone (+216 formaté) détecté en Étape 1 -> 409 PHONE_ALREADY_EXISTS
    const dupPhone = await fetch(`${srv.baseUrl}/api/auth/signup/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cin: '11223344',
        phone: '+216 22 458 910',
        password: 'Signali2026!',
      }),
    });
    assert.equal(dupPhone.status, 409);
    const dupPhoneJson = (await dupPhone.json()) as { code: string };
    assert.equal(dupPhoneJson.code, 'PHONE_ALREADY_EXISTS');

    // 8. Rejet doublon CIN et Téléphone même lors de /api/auth/firebase-kyc mode=signup -> 409
    const dupKycCin = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      body: buildSignupForm('valid-token-user-1', '09481234', '22458910'),
    });
    assert.equal(dupKycCin.status, 409);

    const dupKycPhone = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      body: buildSignupForm('valid-token-user-2-dup-phone', '11223344', '29112233'),
    });
    assert.equal(dupKycPhone.status, 409);
  } finally {
    await srv.close();
  }
});

test('Step 3 CIN OCR extraction, manual fallback, protected CIN photo storage & reset purge', async () => {
  const rectoJpeg = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xaa, 0xff, 0xd9,
  ]);
  const versoPng = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);

  let ocrShouldFail = false;
  const mockOcr: CinOcrExtractor = async () => {
    if (ocrShouldFail) {
      throw new CinOcrError(
        'OCR_UNAVAILABLE',
        503,
        'Service OCR automatique indisponible. Saisissez manuellement.'
      );
    }
    return sanitizeCinOcrPayload({
      cin: '٠٩٤٨١٢٣٤',
      lastName: 'Ben Salem',
      firstName: 'Amira',
      birthDate: '14/05/1995',
      birthPlace: 'Tunis',
      address: '14 Av. de la Liberté, 1002 Tunis',
    });
  };

  const mockVerifier: FirebaseIdTokenVerifier = async (token) => {
    if (token === 'fb-step3-user') {
      return { uid: 'fb-uid-step3', phoneNumber: '+21622458910', projectId: 'signali-test-project' };
    }
    throw new Error('Token invalide');
  };

  const srv = await startServer(false, mockVerifier, mockOcr);
  try {
    // 1. OCR rejette absence de photos (400) et fichier non image (415)
    const missingForm = new FormData();
    missingForm.set('recto', new Blob([rectoJpeg], { type: 'image/jpeg' }), 'recto.jpg');
    const missingRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: missingForm,
    });
    assert.equal(missingRes.status, 400);

    const invalidForm = new FormData();
    invalidForm.set('recto', new Blob(['bad-data'], { type: 'text/plain' }), 'r.jpg');
    invalidForm.set('verso', new Blob([versoPng], { type: 'image/png' }), 'v.png');
    const invalidRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: invalidForm,
    });
    assert.equal(invalidRes.status, 415);

    // 2. OCR indisponible renvoie 503 avec allowManualFallback: true
    ocrShouldFail = true;
    const failOcrForm = new FormData();
    failOcrForm.set('recto', new Blob([rectoJpeg], { type: 'image/jpeg' }), 'recto.jpg');
    failOcrForm.set('verso', new Blob([versoPng], { type: 'image/png' }), 'verso.png');
    const failOcrRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: failOcrForm,
    });
    assert.equal(failOcrRes.status, 503);
    const failOcrBody = (await failOcrRes.json()) as { allowManualFallback: boolean };
    assert.equal(failOcrBody.allowManualFallback, true);

    // 3. OCR réussit et normalise les chiffres arabes
    ocrShouldFail = false;
    const okOcrForm = new FormData();
    okOcrForm.set('recto', new Blob([rectoJpeg], { type: 'image/jpeg' }), 'recto.jpg');
    okOcrForm.set('verso', new Blob([versoPng], { type: 'image/png' }), 'verso.png');
    const okOcrRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: okOcrForm,
    });
    assert.equal(okOcrRes.status, 200);
    const okOcrBody = (await okOcrRes.json()) as {
      extracted: { cin: string; lastName: string; firstName: string; address: string };
    };
    assert.equal(okOcrBody.extracted.cin, '09481234');
    assert.equal(okOcrBody.extracted.lastName, 'Ben Salem');
    assert.equal(okOcrBody.extracted.firstName, 'Amira');

    // 4. Rejet mode=signup sans photos CIN (400) ou champs identité manquants (400)
    const noPhotosRes = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idToken: 'fb-step3-user',
        cin: '09481234',
        firstName: 'Amira',
        lastName: 'Ben Salem',
        birthDate: '14/05/1995',
        birthPlace: 'Tunis',
        address: '14 Av. de la Liberté, Tunis',
        payoutChannel: 'D17',
        payoutDestination: '22458910',
        mode: 'signup',
      }),
    });
    assert.equal(noPhotosRes.status, 400);

    // 5. Enregistrement final complet avec correction manuelle + photos Recto/Verso protégées
    const finalForm = new FormData();
    finalForm.set('idToken', 'fb-step3-user');
    finalForm.set('cin', '09481234');
    finalForm.set('firstName', 'Amira');
    finalForm.set('lastName', 'Ben Salem-Trabelsi'); // corrigé manuellement
    finalForm.set('birthDate', '14/05/1995');
    finalForm.set('birthPlace', 'Tunis');
    finalForm.set('address', '14 Av. de la Liberté, 1002 Tunis');
    finalForm.set('password', 'Signali2026!');
    finalForm.set('payoutChannel', 'D17');
    finalForm.set('payoutDestination', '22458910');
    finalForm.set('mode', 'signup');
    finalForm.set('cinRecto', new Blob([rectoJpeg], { type: 'image/jpeg' }), 'recto.jpg');
    finalForm.set('cinVerso', new Blob([versoPng], { type: 'image/png' }), 'verso.png');

    const finalRes = await fetch(`${srv.baseUrl}/api/auth/firebase-kyc`, {
      method: 'POST',
      body: finalForm,
    });
    assert.equal(finalRes.status, 200);
    const finalBody = (await finalRes.json()) as {
      token: string;
      user: {
        id: string;
        firstName: string;
        lastName: string;
        birthDate: string;
        birthPlace: string;
        address: string;
        cinPhotosVerified: boolean;
        cinPhotos?: unknown;
      };
    };
    assert.equal(finalBody.user.firstName, 'Amira');
    assert.equal(finalBody.user.lastName, 'Ben Salem-Trabelsi');
    assert.equal(finalBody.user.birthDate, '14/05/1995');
    assert.equal(finalBody.user.birthPlace, 'Tunis');
    assert.equal(finalBody.user.address, '14 Av. de la Liberté, 1002 Tunis');
    assert.equal(finalBody.user.cinPhotosVerified, true);
    assert.equal(finalBody.user.cinPhotos, undefined);

    // 6. Vérification accès strictement protégé aux photos CIN
    const unauthPhoto = await fetch(`${srv.baseUrl}/api/kyc/cin-photo/recto`);
    assert.equal(unauthPhoto.status, 401);

    const ownerRecto = await fetch(`${srv.baseUrl}/api/kyc/cin-photo/recto`, {
      headers: { Authorization: `Bearer ${finalBody.token}` },
    });
    assert.equal(ownerRecto.status, 200);
    assert.equal(ownerRecto.headers.get('cache-control'), 'private, no-store');
    const ownerRectoBuf = new Uint8Array(await ownerRecto.arrayBuffer());
    assert.deepEqual(ownerRectoBuf, rectoJpeg);

    // La route publique /api/media ne doit jamais exposer les fichiers privés CIN
    const storedUser = srv.store.readDb().users.find((u) => u.id === finalBody.user.id);
    assert.ok(storedUser?.cinPhotos?.rectoFile);
    const leakedMedia = await fetch(
      `${srv.baseUrl}/api/media/${encodeURIComponent(storedUser!.cinPhotos!.rectoFile)}`
    );
    assert.equal(leakedMedia.status, 404);

    // Accès autorité autorisé (admin uniquement)
    const adminClaim = await fetch(`${srv.baseUrl}/api/admin/bootstrap-claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@signali.tn', password: 'StrongPassword123!' }),
    });
    const adminBody = (await adminClaim.json()) as { token: string };

    const citizenAsAdmin = await fetch(
      `${srv.baseUrl}/api/authority/citizens/${finalBody.user.id}/cin-photo/verso`,
      { headers: { Authorization: `Bearer ${finalBody.token}` } }
    );
    assert.equal(citizenAsAdmin.status, 401);

    const adminVerso = await fetch(
      `${srv.baseUrl}/api/authority/citizens/${finalBody.user.id}/cin-photo/verso`,
      { headers: { Authorization: `Bearer ${adminBody.token}` } }
    );
    assert.equal(adminVerso.status, 200);
    const adminVersoBuf = new Uint8Array(await adminVerso.arrayBuffer());
    assert.deepEqual(adminVersoBuf, versoPng);

    // 7. Purge complète des photos CIN privées lors du reset-test-data
    const resetRes = await fetch(`${srv.baseUrl}/api/admin/reset-test-data`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminBody.token}` },
    });
    assert.equal(resetRes.status, 200);
    const resetBody = (await resetRes.json()) as { clearedMediaFiles: number };
    assert.equal(resetBody.clearedMediaFiles, 2);
  } finally {
    await srv.close();
  }
});



