import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createSignaliApp } from './app.ts';
import {
  CinOcrError,
  sanitizeCinOcrPayload,
  type CinOcrExtractor,
} from './cinOcr.ts';

async function startStatelessServer(
  isProduction: boolean,
  extractCinFromImages?: CinOcrExtractor
) {
  const app = createSignaliApp({
    isProduction,
    extractCinFromImages,
  });
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

test('Stateless Express server reports Firestore+Storage architecture and creates no local data/uploads dirs', async () => {
  const srv = await startStatelessServer(true);
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      environment: string;
      storageBackend: string;
      statelessServer: boolean;
    };
    assert.equal(body.ok, true);
    assert.equal(body.environment, 'production');
    assert.equal(body.storageBackend, 'firestore+firebase-storage');
    assert.equal(body.statelessServer, true);

    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'data', 'signali-db.json')), false);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'uploads')), false);
  } finally {
    await srv.close();
  }
});

test('Stateless /api/auth/cin-ocr validates multipart images, normalizes Arabic digits, and falls back gracefully', async () => {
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

  const srv = await startStatelessServer(false, mockOcr);
  try {
    // 1. Photos manquantes -> 400
    const missingForm = new FormData();
    missingForm.set('recto', new Blob([rectoJpeg], { type: 'image/jpeg' }), 'recto.jpg');
    const missingRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: missingForm,
    });
    assert.equal(missingRes.status, 400);

    // 2. Fichier non-image -> 415
    const invalidForm = new FormData();
    invalidForm.set('recto', new Blob(['bad-data'], { type: 'text/plain' }), 'r.jpg');
    invalidForm.set('verso', new Blob([versoPng], { type: 'image/png' }), 'v.png');
    const invalidRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: invalidForm,
    });
    assert.equal(invalidRes.status, 415);

    // 3. Repli manuel si OCR indisponible -> 503 allowManualFallback: true
    ocrShouldFail = true;
    const failForm = new FormData();
    failForm.set('recto', new Blob([rectoJpeg], { type: 'image/jpeg' }), 'recto.jpg');
    failForm.set('verso', new Blob([versoPng], { type: 'image/png' }), 'verso.png');
    const failRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: failForm,
    });
    assert.equal(failRes.status, 503);
    const failBody = (await failRes.json()) as { allowManualFallback: boolean };
    assert.equal(failBody.allowManualFallback, true);

    // 4. OCR réussi en RAM (zéro écriture disque)
    ocrShouldFail = false;
    const okForm = new FormData();
    okForm.set('recto', new Blob([rectoJpeg], { type: 'image/jpeg' }), 'recto.jpg');
    okForm.set('verso', new Blob([versoPng], { type: 'image/png' }), 'verso.png');
    const okRes = await fetch(`${srv.baseUrl}/api/auth/cin-ocr`, {
      method: 'POST',
      body: okForm,
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as {
      extracted: { cin: string; lastName: string; firstName: string; address: string };
      source: string;
    };
    assert.equal(okBody.source, 'gemini');
    assert.equal(okBody.extracted.cin, '09481234');
    assert.equal(okBody.extracted.lastName, 'Ben Salem');
    assert.equal(okBody.extracted.firstName, 'Amira');

    // 5. Origine CORS non autorisée rejetée -> 403
    const badOriginRes = await fetch(`${srv.baseUrl}/api/health`, {
      headers: { Origin: 'https://evil-site.example' },
    });
    assert.equal(badOriginRes.status, 403);
  } finally {
    await srv.close();
  }
});
