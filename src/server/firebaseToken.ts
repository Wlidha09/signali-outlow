import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebasePhoneUser {
  uid: string;
  phoneNumber: string;
  projectId: string;
}

export type FirebaseIdTokenVerifier = (idToken: string) => Promise<VerifiedFirebasePhoneUser>;

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;

export function resolveConfiguredFirebaseProjectId(): string {
  const fromEnv =
    process.env.FIREBASE_PROJECT_ID?.trim() ||
    process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) return fromEnv;

  const googleServicesPath = path.resolve(
    process.cwd(),
    'mobile_flutter',
    'android',
    'app',
    'google-services.json'
  );
  if (fs.existsSync(googleServicesPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(googleServicesPath, 'utf8')) as {
        project_info?: { project_id?: string };
      };
      const pid = parsed.project_info?.project_id?.trim();
      if (pid) return pid;
    } catch {
      // ignore malformed google-services.json
    }
  }
  return '';
}

async function fetchGoogleSecureTokenCerts(): Promise<Record<string, string>> {
  if (certCache && certCache.expiresAt > Date.now()) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error('Impossible de récupérer les certificats publics Firebase.');
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') ?? '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 300_000;
  certCache = {
    certs,
    expiresAt: Date.now() + Math.max(60_000, maxAgeMs),
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as T;
}

function decodeBase64UrlBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  return Buffer.from(padded, 'base64');
}

export async function verifyFirebasePhoneIdToken(
  idToken: string
): Promise<VerifiedFirebasePhoneUser> {
  const projectId = resolveConfiguredFirebaseProjectId();
  if (!projectId) {
    throw new Error('FIREBASE_PROJECT_ID non configuré côté serveur.');
  }

  const parts = idToken.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Format de jeton Firebase invalide.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    phone_number?: string;
  }>(payloadB64);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algorithme de signature Firebase invalide.');
  }

  const certs = await fetchGoogleSecureTokenCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Clé publique Firebase inconnue ou expirée.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = decodeBase64UrlBuffer(signatureB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Signature du jeton Firebase invalide.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Émetteur Firebase non concordant.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Projet Firebase non concordant.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Jeton Firebase expiré.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Horodatage du jeton Firebase invalide.');
  }
  if (!payload.sub || payload.sub.length > 128) {
    throw new Error('Identifiant utilisateur Firebase manquant.');
  }
  if (!payload.phone_number || !/^\+[1-9]\d{6,14}$/.test(payload.phone_number)) {
    throw new Error('Numéro de téléphone vérifié absent du jeton Firebase.');
  }

  return {
    uid: payload.sub,
    phoneNumber: payload.phone_number,
    projectId,
  };
}
