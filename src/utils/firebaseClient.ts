import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  type Auth,
  type ConfirmationResult,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import appletFirebaseConfig from '../../firebase-applet-config.json';

export const ADMIN_AUTHORITY_EMAIL = 'wlidha09@gmail.com';

const firebaseWebConfig = {
  apiKey: appletFirebaseConfig.apiKey,
  authDomain: appletFirebaseConfig.authDomain,
  projectId: appletFirebaseConfig.projectId,
  storageBucket: appletFirebaseConfig.storageBucket,
  messagingSenderId: appletFirebaseConfig.messagingSenderId,
  appId: appletFirebaseConfig.appId,
};

export const firestoreDatabaseId = appletFirebaseConfig.firestoreDatabaseId;

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;
let cachedStorage: FirebaseStorage | null = null;
let activeRecaptcha: RecaptchaVerifier | null = null;
let connectionTested = false;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirebaseWebConfigured(): boolean {
  return Boolean(
    firebaseWebConfig.apiKey &&
      firebaseWebConfig.authDomain &&
      firebaseWebConfig.projectId &&
      firebaseWebConfig.appId &&
      firestoreDatabaseId
  );
}

export function getFirebaseWebApp(): FirebaseApp {
  if (!isFirebaseWebConfigured()) {
    throw new Error('Configuration Firebase absente (firebase-applet-config.json).');
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseWebConfig);
  }
  return cachedApp;
}

export function getFirebaseWebAuth(): Auth {
  if (!cachedAuth) {
    cachedAuth = getAuth(getFirebaseWebApp());
    cachedAuth.languageCode = 'fr';
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (!cachedDb) {
    const app = getFirebaseWebApp();
    cachedDb =
      firestoreDatabaseId && firestoreDatabaseId !== '(default)'
        ? getFirestore(app, firestoreDatabaseId)
        : getFirestore(app);
  }
  return cachedDb;
}

export function getFirebaseStorageInstance(): FirebaseStorage {
  if (!cachedStorage) {
    cachedStorage = getStorage(getFirebaseWebApp());
  }
  return cachedStorage;
}

export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested || typeof window === 'undefined') return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(getFirebaseDb(), 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Veuillez vérifier votre configuration Firebase / connexion Firestore.');
    }
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const auth = getFirebaseWebAuth();
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatInternationalPhone(raw: string, defaultPrefix = '+216'): string {
  const compact = raw.replace(/[\s()-]/g, '').trim();
  if (!compact) return '';
  if (compact.startsWith('00')) return `+${compact.substring(2)}`;
  if (compact.startsWith('+')) return compact;
  const prefix = defaultPrefix.startsWith('+') ? defaultPrefix : `+${defaultPrefix}`;
  return `${prefix}${compact}`;
}

export function mapFirebaseWebError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  switch (code) {
    case 'auth/invalid-phone-number':
      return 'Numéro de téléphone international invalide (ex. +216 22458910).';
    case 'auth/invalid-verification-code':
      return 'Code OTP à 6 chiffres incorrect.';
    case 'auth/code-expired':
      return 'Code SMS expiré. Demandez un nouvel envoi.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives SMS. Patientez quelques minutes.';
    case 'auth/quota-exceeded':
      return 'Quota d’envoi SMS Firebase dépassé.';
    case 'auth/captcha-check-failed':
      return 'Vérification reCAPTCHA invalide. Réessayez.';
    case 'auth/unauthorized-domain':
      return 'Domaine non autorisé dans Firebase Console > Authentication > Settings.';
    case 'auth/operation-not-allowed':
      return 'Activez le fournisseur Téléphone dans Firebase Console > Authentication.';
    case 'auth/popup-closed-by-user':
      return 'Fenêtre de connexion Google fermée avant validation.';
    case 'auth/network-request-failed':
      return 'Connexion réseau impossible vers Firebase Auth.';
    default:
      return err instanceof Error
        ? err.message
        : 'Erreur lors de la vérification téléphonique Firebase.';
  }
}

export function clearRecaptchaVerifier(): void {
  if (activeRecaptcha) {
    try {
      activeRecaptcha.clear();
    } catch {
      // ignore cleanup errors
    }
    activeRecaptcha = null;
  }
}

export async function sendFirebasePhoneOtp(
  internationalPhone: string,
  recaptchaContainerId: string
): Promise<ConfirmationResult> {
  const auth = getFirebaseWebAuth();
  clearRecaptchaVerifier();
  activeRecaptcha = new RecaptchaVerifier(auth, recaptchaContainerId, {
    size: 'invisible',
  });
  try {
    return await signInWithPhoneNumber(auth, internationalPhone, activeRecaptcha);
  } catch (err) {
    clearRecaptchaVerifier();
    throw new Error(mapFirebaseWebError(err));
  }
}

export async function confirmFirebasePhoneOtp(
  confirmation: ConfirmationResult,
  otpCode: string
): Promise<{ uid: string; phoneNumber: string; idToken: string; user: User }> {
  try {
    const credential = await confirmation.confirm(otpCode.trim());
    const idToken = await credential.user.getIdToken(true);
    return {
      uid: credential.user.uid,
      phoneNumber: credential.user.phoneNumber ?? '',
      idToken,
      user: credential.user,
    };
  } catch (err) {
    throw new Error(mapFirebaseWebError(err));
  }
}

export async function signInAuthorityWithGoogle(): Promise<User> {
  const auth = getFirebaseWebAuth();
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err) {
    throw new Error(mapFirebaseWebError(err));
  }
}

export async function signOutFirebaseWeb(): Promise<void> {
  clearRecaptchaVerifier();
  if (!isFirebaseWebConfigured() || !cachedAuth) return;
  try {
    await signOut(cachedAuth);
  } catch {
    // ignore signOut errors
  }
}

// Empreinte cryptographique côté client (PBKDF2-SHA256 et SHA-256 pour verrou téléphone)
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function sha256HexClient(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hashPasswordClient(password: string, existingSaltHex?: string): Promise<string> {
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : crypto.getRandomValues(new Uint8Array(16));
  const saltHex = existingSaltHex ?? bytesToHex(saltBytes);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes.buffer as ArrayBuffer,
      iterations: 100_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  const hashHex = bytesToHex(new Uint8Array(derivedBits));
  return `${saltHex}:${hashHex}`;
}

export async function verifyPasswordClient(password: string, storedVerifier: string): Promise<boolean> {
  const parts = storedVerifier.split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;
  const computed = await hashPasswordClient(password, parts[0]);
  if (computed.length !== storedVerifier.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i += 1) {
    diff |= computed.charCodeAt(i) ^ storedVerifier.charCodeAt(i);
  }
  return diff === 0;
}
