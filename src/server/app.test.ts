import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createSignaliApp } from './app.ts';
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
  });
  return { dir, store };
}

async function startServer(
  isProduction: boolean,
  verifyFirebaseIdToken?: FirebaseIdTokenVerifier
) {
  const { dir, store } = makeTempStore();
  const app = createSignaliApp({ store, isProduction, verifyFirebaseIdToken });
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

