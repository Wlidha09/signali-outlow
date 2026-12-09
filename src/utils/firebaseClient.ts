import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth';

const firebaseWebConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() ?? '',
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() ?? '',
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() ?? '',
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() ?? '',
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() ?? '',
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() ?? '',
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let activeRecaptcha: RecaptchaVerifier | null = null;

export function isFirebaseWebConfigured(): boolean {
  return Boolean(
    firebaseWebConfig.apiKey &&
      firebaseWebConfig.authDomain &&
      firebaseWebConfig.projectId &&
      firebaseWebConfig.appId
  );
}

export function getFirebaseWebAuth(): Auth {
  if (!isFirebaseWebConfigured()) {
    throw new Error(
      'Variables VITE_FIREBASE_* manquantes pour activer Firebase Phone Auth Web.'
    );
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseWebConfig);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
    cachedAuth.languageCode = 'fr';
  }
  return cachedAuth;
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
): Promise<{ uid: string; phoneNumber: string; idToken: string }> {
  try {
    const credential = await confirmation.confirm(otpCode.trim());
    const idToken = await credential.user.getIdToken(true);
    return {
      uid: credential.user.uid,
      phoneNumber: credential.user.phoneNumber ?? '',
      idToken,
    };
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
