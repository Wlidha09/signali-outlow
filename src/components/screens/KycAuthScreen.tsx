import { useEffect, useRef, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import { FirestoreAppError, firestoreRepository } from '../../services/firestoreRepository';
import type { CitizenReport, CitizenUser, PayoutChannel, WithdrawalRecord } from '../../types/signali';
import {
  clearRecaptchaVerifier,
  confirmFirebasePhoneOtp,
  formatInternationalPhone,
  isFirebaseWebConfigured,
  sendFirebasePhoneOtp,
} from '../../utils/firebaseClient';
import {
  validateCitizenIdentifier,
  validateCitizenPassword,
  validateOtpCode,
  validateTunisianCin,
  validateTunisianPhone,
} from '../../utils/signaliLogic';
import { KycCinStep3, type KycCinSubmitPayload } from './KycCinStep3';

interface KycAuthScreenProps {
  initialUser: CitizenUser | null;
  onCompleteAuth: (payload: {
    token: string;
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }) => void;
  onSignOut?: () => void;
  onBackToHome: () => void;
}

type AuthTab = 'login' | 'signup';
type SignupStep = 'identity' | 'otp' | 'payout';

const COUNTRY_PREFIXES = [
  { code: '+216', label: 'TN (+216)' },
  { code: '+33', label: 'FR (+33)' },
  { code: '+213', label: 'DZ (+213)' },
  { code: '+212', label: 'MA (+212)' },
  { code: '+39', label: 'IT (+39)' },
  { code: '+1', label: 'US/CA (+1)' },
];

export function KycAuthScreen({
  initialUser,
  onCompleteAuth,
  onSignOut,
  onBackToHome,
}: KycAuthScreenProps) {
  const firebaseWebActive = isFirebaseWebConfigured();

  const [authTab, setAuthTab] = useState<AuthTab>(initialUser ? 'signup' : 'login');

  // État Connexion (CIN ou téléphone + mot de passe + vérification SMS si nouvel appareil)
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginNeedsPhoneChallenge, setLoginNeedsPhoneChallenge] = useState(false);
  const [loginPhoneInput, setLoginPhoneInput] = useState('');
  const [loginConfirmation, setLoginConfirmation] = useState<ConfirmationResult | null>(null);
  const [loginOtpCode, setLoginOtpCode] = useState('');

  // État Inscription (Identité + Mot de passe + OTP + CIN Recto/Verso + Canal)
  const [step, setStep] = useState<SignupStep>('identity');
  const [fullName, setFullName] = useState(initialUser?.fullName ?? '');
  const [cin, setCin] = useState(initialUser?.cin ?? '');
  const [countryCode, setCountryCode] = useState('+216');
  const [phone, setPhone] = useState(initialUser?.phone ?? '');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirmPassword, setSignupConfirmPassword] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [channel] = useState<PayoutChannel>(initialUser?.payoutChannel ?? 'D17');
  const [destination, setDestination] = useState(initialUser?.payoutDestination ?? '');

  const [firebaseConfirmation, setFirebaseConfirmation] = useState<ConfirmationResult | null>(null);
  const [verifiedUid, setVerifiedUid] = useState<string | null>(initialUser?.uid ?? null);
  const [verifiedPhone, setVerifiedPhone] = useState<string>(initialUser?.phone ?? '');
  const [resendSeconds, setResendSeconds] = useState(0);
  const [sandboxOtpNotice, setSandboxOtpNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const recaptchaContainerId = 'signali-recaptcha-container';

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendSeconds]);

  useEffect(() => {
    return () => {
      clearRecaptchaVerifier();
    };
  }, []);

  const switchAuthTab = (tab: AuthTab) => {
    setAuthTab(tab);
    setError(null);
    setLoginNeedsPhoneChallenge(false);
    setLoginConfirmation(null);
    setLoginOtpCode('');
  };

  const handleSendLoginSms = async (rawPhone: string) => {
    const intlPhone = formatInternationalPhone(rawPhone, '+216');
    if (!/^\+[1-9]\d{6,14}$/.test(intlPhone)) {
      setError('Saisissez un numéro de téléphone international valide (ex. +216 22458910).');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const confirmation = await sendFirebasePhoneOtp(intlPhone, recaptchaContainerId);
      setLoginPhoneInput(intlPhone);
      setLoginConfirmation(confirmation);
      setLoginOtpCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur d’envoi du SMS Firebase.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmLoginSms = async () => {
    if (!loginConfirmation) {
      setError('Demandez d’abord l’envoi du code SMS.');
      return;
    }
    const otpCheck = validateOtpCode(loginOtpCode);
    if (!otpCheck.valid) {
      setError(otpCheck.error ?? 'Code OTP à 6 chiffres invalide.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await confirmFirebasePhoneOtp(loginConfirmation, loginOtpCode);
      const res = await firestoreRepository.loginCitizenWithFirestore({
        identifier: loginIdentifier.trim(),
        password: loginPassword,
      });
      onCompleteAuth({
        token: res.user.uid ?? res.user.id ?? '',
        user: res.user,
        balanceTnd: res.balanceTnd,
        reports: res.reports,
        withdrawals: res.withdrawals,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion Firestore refusée.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginNeedsPhoneChallenge && loginConfirmation) {
      await handleConfirmLoginSms();
      return;
    }

    const idCheck = validateCitizenIdentifier(loginIdentifier);
    if (!idCheck.valid) {
      setError(idCheck.error ?? 'Identifiant invalide.');
      return;
    }
    const pwdCheck = validateCitizenPassword(loginPassword);
    if (!pwdCheck.valid) {
      setError(pwdCheck.error ?? 'Mot de passe invalide.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await firestoreRepository.loginCitizenWithFirestore({
        identifier: loginIdentifier.trim(),
        password: loginPassword,
      });
      onCompleteAuth({
        token: res.user.uid ?? res.user.id ?? '',
        user: res.user,
        balanceTnd: res.balanceTnd,
        reports: res.reports,
        withdrawals: res.withdrawals,
      });
    } catch (err) {
      if (err instanceof FirestoreAppError && err.code === 'NEEDS_FIREBASE_PHONE_AUTH') {
        setLoginNeedsPhoneChallenge(true);
        if (idCheck.kind === 'phone' && idCheck.cleaned) {
          const intlPhone = formatInternationalPhone(idCheck.cleaned, countryCode);
          setLoginPhoneInput(intlPhone);
          setLoading(false);
          await handleSendLoginSms(intlPhone);
          return;
        }
        setError(
          'Pour déverrouiller votre profil Firestore sur cet appareil, confirmez votre numéro de téléphone (+216...) par SMS Firebase.'
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Impossible de vérifier vos identifiants dans Firestore pour le moment.'
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleIdentitySubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cinCheck = validateTunisianCin(cin);
    if (!cinCheck.valid) {
      setError(cinCheck.error ?? 'CIN invalide.');
      return;
    }

    const intlPhone = formatInternationalPhone(phone, countryCode);
    if (countryCode === '+216') {
      const phoneCheck = validateTunisianPhone(phone);
      if (!phoneCheck.valid) {
        setError(phoneCheck.error ?? 'Téléphone invalide.');
        return;
      }
    } else if (!/^\+[1-9]\d{6,14}$/.test(intlPhone)) {
      setError('Numéro international invalide (ex. +216 22458910).');
      return;
    }

    const pwdCheck = validateCitizenPassword(signupPassword);
    if (!pwdCheck.valid) {
      setError(pwdCheck.error ?? 'Mot de passe invalide.');
      return;
    }
    if (signupPassword !== signupConfirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }

    setLoading(true);
    setError(null);
    setVerifiedUid(null);

    try {
      if (!initialUser) {
        await firestoreRepository.checkSignupAvailability(cin, intlPhone);
      }

      if (!firebaseWebActive) {
        setError('Configuration Firebase absente (firebase-applet-config.json).');
        return;
      }

      const confirmation = await sendFirebasePhoneOtp(intlPhone, recaptchaContainerId);
      setFirebaseConfirmation(confirmation);
      setVerifiedPhone(intlPhone);
      setSandboxOtpNotice(`SMS Firebase envoyé au ${intlPhone} (vérification reCAPTCHA validée).`);
      setOtpDigits(['', '', '', '', '', '']);
      setResendSeconds(60);
      setStep('otp');
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors de la vérification Firestore ou de l’envoi du SMS OTP.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOtpDigitChange = (index: number, rawValue: string) => {
    const cleaned = rawValue.replace(/\D/g, '');
    if (cleaned.length > 1) {
      const next = [...otpDigits];
      cleaned
        .slice(0, 6)
        .split('')
        .forEach((char, idx) => {
          if (index + idx < 6) next[index + idx] = char;
        });
      setOtpDigits(next);
      setError(null);
      const focusIdx = Math.min(5, index + cleaned.length);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...otpDigits];
    next[index] = cleaned;
    setOtpDigits(next);
    setError(null);

    if (cleaned && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpDigits.join('');
    const check = validateOtpCode(code);
    if (!check.valid) {
      setError(check.error ?? 'Code OTP invalide.');
      return;
    }

    if (!firebaseConfirmation) {
      setError('Session SMS Firebase expirée. Demandez un nouvel envoi.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const verified = await confirmFirebasePhoneOtp(firebaseConfirmation, code);
      setVerifiedUid(verified.uid);
      if (verified.phoneNumber) {
        setVerifiedPhone(verified.phoneNumber);
      }
      if (!destination && channel !== 'RIB') {
        setDestination(phone.replace(/\D/g, '').slice(-8));
      }
      setStep('payout');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Code OTP Firebase invalide.');
    } finally {
      setLoading(false);
    }
  };

  const handleFinishStep3 = async (payload: KycCinSubmitPayload) => {
    if (!verifiedUid) {
      setError('Validez d’abord votre code SMS OTP à 6 chiffres via Firebase.');
      setStep('otp');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await firestoreRepository.completeCitizenSignup({
        uid: verifiedUid,
        phone: verifiedPhone || formatInternationalPhone(phone, countryCode),
        cin: payload.cin,
        firstName: payload.firstName,
        lastName: payload.lastName,
        birthDate: payload.birthDate,
        birthPlace: payload.birthPlace,
        address: payload.address,
        password: signupPassword,
        payoutChannel: payload.payoutChannel,
        payoutDestination: payload.payoutDestination,
        cinRectoBlob: payload.cinRectoBlob,
        cinVersoBlob: payload.cinVersoBlob,
      });
      onCompleteAuth({
        token: response.user.uid ?? response.user.id ?? '',
        user: response.user,
        balanceTnd: response.balanceTnd,
        reports: response.reports,
        withdrawals: response.withdrawals,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Échec de l’enregistrement Firestore / Firebase Storage.'
      );
    } finally {
      setLoading(false);
    }
  };

  const stepIndex = step === 'identity' ? 1 : step === 'otp' ? 2 : 3;
  const displayInternationalPhone = formatInternationalPhone(phone, countryCode);

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-extrabold tracking-tight text-[#0F172A]">
            Espace Citoyen · Connexion &amp; Inscription KYC
          </h1>
          <p className="text-sm text-slate-600">
            Connectez-vous avec votre CIN ou téléphone (+216), ou activez un nouveau profil dans Cloud Firestore.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              firebaseWebActive
                ? 'bg-emerald-50 text-[#059669] border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {firebaseWebActive
              ? 'Cloud Firestore & Storage actifs'
              : 'Configuration Firebase requise'}
          </span>

          {initialUser && onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[44px] px-4 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-[#DC2626] hover:bg-red-100 flex items-center gap-1.5"
            >
              <LogOut size={15} aria-hidden="true" />
              <span>Se déconnecter</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToHome}
            className="min-h-[44px] px-4 rounded-xl bg-white card-elevated text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
          >
            Retour à l’accueil
          </button>
        </div>
      </div>

      {/* Conteneur invisible utilisé par RecaptchaVerifier de Firebase Web */}
      <div id={recaptchaContainerId} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-3xl bg-white card-elevated p-6 lg:p-8 space-y-6">
          {/* Onglets Connexion / Inscription */}
          <div
            role="tablist"
            aria-label="Mode d’authentification Signali"
            className="grid grid-cols-2 gap-1.5 p-1.5 rounded-2xl bg-[#F1F5F9] border border-slate-200/80"
          >
            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'login'}
              onClick={() => switchAuthTab('login')}
              className={`min-h-[46px] px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 ${
                authTab === 'login'
                  ? 'bg-[#0F172A] text-white shadow-xs'
                  : 'bg-transparent text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              <LogIn size={16} aria-hidden="true" />
              <span>Connexion</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={authTab === 'signup'}
              onClick={() => switchAuthTab('signup')}
              className={`min-h-[46px] px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 ${
                authTab === 'signup'
                  ? 'bg-[#059669] text-white shadow-xs'
                  : 'bg-transparent text-slate-600 hover:text-[#0F172A]'
              }`}
            >
              <UserPlus size={16} aria-hidden="true" />
              <span>Inscription</span>
            </button>
          </div>

          {authTab === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#0F172A]">Connexion citoyenne</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Saisissez votre numéro de CIN (8 chiffres) ou votre numéro de téléphone (+216...) et votre mot de passe.
                </p>
              </div>

              <div className="space-y-4">
                <div>
                  <label
                    htmlFor="login-identifier-input"
                    className="block text-xs font-bold text-[#0F172A] mb-1.5"
                  >
                    Identifiant (N° CIN 8 chiffres ou Téléphone +216...)
                  </label>
                  <input
                    id="login-identifier-input"
                    type="text"
                    autoComplete="username"
                    value={loginIdentifier}
                    onChange={(e) => {
                      setLoginIdentifier(e.target.value);
                      setLoginNeedsPhoneChallenge(false);
                      setLoginConfirmation(null);
                      setError(null);
                    }}
                    placeholder="09481234 ou +216 22458910"
                    className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-base font-bold text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password-input"
                    className="block text-xs font-bold text-[#0F172A] mb-1.5"
                  >
                    Mot de passe
                  </label>
                  <div className="flex items-center h-12 rounded-xl bg-[#F8FAFC] border border-slate-200 overflow-hidden focus-within:border-[#059669]">
                    <input
                      id="login-password-input"
                      type={showLoginPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => {
                        setLoginPassword(e.target.value);
                        setError(null);
                      }}
                      placeholder="Votre mot de passe"
                      className="flex-1 h-full px-4 text-sm font-medium text-[#0F172A] bg-transparent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((prev) => !prev)}
                      aria-label={
                        showLoginPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'
                      }
                      className="h-full px-3.5 text-slate-500 hover:text-[#0F172A]"
                    >
                      {showLoginPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
              </div>

              {loginNeedsPhoneChallenge && (
                <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                    <Smartphone size={16} className="text-[#059669]" aria-hidden="true" />
                    <span>Vérification SMS Firebase (nouvel appareil)</span>
                  </div>

                  {!loginConfirmation ? (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="tel"
                        aria-label="Téléphone associé à votre CIN"
                        value={loginPhoneInput}
                        onChange={(e) => {
                          setLoginPhoneInput(e.target.value);
                          setError(null);
                        }}
                        placeholder="+216 22458910"
                        className="flex-1 h-11 px-3.5 rounded-xl bg-white border border-slate-300 font-mono text-sm font-bold text-[#0F172A]"
                      />
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void handleSendLoginSms(loginPhoneInput)}
                        className="min-h-[44px] px-4 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-bold whitespace-nowrap"
                      >
                        Envoyer le code SMS
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-slate-600">
                        Code SMS envoyé au{' '}
                        <span className="font-mono font-bold text-[#0F172A]">{loginPhoneInput}</span>
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          aria-label="Code SMS à 6 chiffres"
                          value={loginOtpCode}
                          onChange={(e) => {
                            setLoginOtpCode(e.target.value.replace(/\D/g, ''));
                            setError(null);
                          }}
                          placeholder="Code à 6 chiffres"
                          className="flex-1 h-11 px-3.5 rounded-xl bg-white border border-slate-300 font-mono text-base font-bold tracking-widest text-[#0F172A]"
                        />
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => void handleConfirmLoginSms()}
                          className="min-h-[44px] px-4 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold whitespace-nowrap"
                        >
                          Valider et ouvrir la session
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {error && (
                <p
                  role="alert"
                  className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <span>{loading ? 'Connexion en cours...' : 'Se connecter'}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </button>

              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>Première utilisation de Signali ?</span>
                <button
                  type="button"
                  onClick={() => switchAuthTab('signup')}
                  className="font-bold text-[#059669] hover:text-[#047857]"
                >
                  Créer un compte (Inscription KYC) →
                </button>
              </div>
            </form>
          )}

          {authTab === 'signup' && (
            <>
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2 text-xs font-mono font-bold text-[#059669]">
                  <span>ÉTAPE 0{stepIndex} / 03</span>
                </div>
                <div className="flex gap-1.5" aria-hidden="true">
                  {[1, 2, 3].map((idx) => (
                    <span
                      key={idx}
                      className={`h-1.5 w-8 rounded-full transition-colors ${
                        idx <= stepIndex ? 'bg-[#059669]' : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {step === 'identity' && (
                <form onSubmit={handleIdentitySubmit} className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label htmlFor="fullname-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                        Nom complet (optionnel)
                      </label>
                      <input
                        id="fullname-input"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Ex : Amira Ben Salem"
                        className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#059669]"
                      />
                    </div>

                    <div>
                      <label htmlFor="cin-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                        Numéro de CIN tunisien (8 chiffres)
                      </label>
                      <input
                        id="cin-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={8}
                        value={cin}
                        onChange={(e) => {
                          setCin(e.target.value.replace(/\D/g, ''));
                          setError(null);
                        }}
                        placeholder="09481234"
                        className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-base font-bold tracking-widest text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
                      />
                    </div>

                    <div>
                      <label htmlFor="phone-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                        Téléphone mobile (format international)
                      </label>
                      <div className="flex items-center h-12 rounded-xl bg-[#F8FAFC] border border-slate-200 overflow-hidden focus-within:border-[#059669]">
                        <select
                          aria-label="Indicatif pays"
                          value={countryCode}
                          onChange={(e) => {
                            setCountryCode(e.target.value);
                            setError(null);
                          }}
                          className="px-2.5 h-full bg-slate-100 border-r border-slate-200 font-mono text-xs font-bold text-slate-700 focus:outline-none"
                        >
                          {COUNTRY_PREFIXES.map((item) => (
                            <option key={item.code} value={item.code}>
                              {item.label}
                            </option>
                          ))}
                        </select>
                        <input
                          id="phone-input"
                          type="tel"
                          inputMode="numeric"
                          maxLength={15}
                          value={phone}
                          onChange={(e) => {
                            setPhone(e.target.value.replace(/[^\d+]/g, ''));
                            setError(null);
                          }}
                          placeholder="22458910"
                          className="flex-1 h-full px-3.5 font-mono text-base font-bold text-[#0F172A] tabular-nums bg-transparent focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="signup-password-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                        Mot de passe (min. 8 caractères)
                      </label>
                      <div className="flex items-center h-12 rounded-xl bg-[#F8FAFC] border border-slate-200 overflow-hidden focus-within:border-[#059669]">
                        <input
                          id="signup-password-input"
                          type={showSignupPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={signupPassword}
                          onChange={(e) => {
                            setSignupPassword(e.target.value);
                            setError(null);
                          }}
                          placeholder="Min. 8 caractères"
                          className="flex-1 h-full px-3.5 text-sm font-medium text-[#0F172A] bg-transparent focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignupPassword((prev) => !prev)}
                          aria-label={
                            showSignupPassword
                              ? 'Masquer le mot de passe d’inscription'
                              : 'Afficher le mot de passe d’inscription'
                          }
                          className="h-full px-3 text-slate-500 hover:text-[#0F172A]"
                        >
                          {showSignupPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="signup-confirm-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                        Confirmer le mot de passe
                      </label>
                      <input
                        id="signup-confirm-input"
                        type={showSignupPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={signupConfirmPassword}
                        onChange={(e) => {
                          setSignupConfirmPassword(e.target.value);
                          setError(null);
                        }}
                        placeholder="Répétez le mot de passe"
                        className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#059669]"
                      />
                    </div>
                  </div>

                  {error && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>
                      {loading ? 'Vérification & envoi SMS...' : 'Envoyer le code SMS via Firebase'}
                    </span>
                    <ArrowRight size={17} aria-hidden="true" />
                  </button>
                </form>
              )}

              {step === 'otp' && (
                <form onSubmit={handleVerifyOtp} className="space-y-5">
                  <div>
                    <div className="flex items-center gap-2 text-[#059669] mb-1">
                      <Smartphone size={18} aria-hidden="true" />
                      <h2 className="text-lg font-bold text-[#0F172A]">Vérification SMS (OTP 6 chiffres)</h2>
                    </div>
                    <p className="text-xs text-slate-600">
                      Code envoyé au{' '}
                      <span className="font-mono font-bold text-[#0F172A]">
                        {displayInternationalPhone}
                      </span>
                      .
                    </p>
                    {sandboxOtpNotice && (
                      <p className="mt-2 text-xs font-mono font-semibold text-[#059669] bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5">
                        {sandboxOtpNotice}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-6 gap-2.5 max-w-md" role="group" aria-label="Code OTP à 6 chiffres">
                    {otpDigits.map((digit, idx) => (
                      <input
                        key={idx}
                        ref={(el) => {
                          otpRefs.current[idx] = el;
                        }}
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        aria-label={`Chiffre ${idx + 1} du code OTP`}
                        value={digit}
                        onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                        onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                        className="h-14 w-full text-center rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-xl font-bold text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
                      />
                    ))}
                  </div>

                  <div className="flex items-center justify-between max-w-md">
                    <button
                      type="button"
                      onClick={() => {
                        void handleIdentitySubmit();
                      }}
                      disabled={loading || resendSeconds > 0}
                      className="text-xs font-semibold text-slate-600 hover:text-[#0F172A] disabled:opacity-50"
                    >
                      {resendSeconds > 0
                        ? `Renvoyer le SMS dans ${resendSeconds}s`
                        : 'Renvoyer le SMS'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStep('identity');
                        setError(null);
                      }}
                      className="text-xs font-medium text-slate-500 hover:text-[#0F172A]"
                    >
                      Modifier le numéro
                    </button>
                  </div>

                  {error && (
                    <p role="alert" className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>{loading ? 'Vérification Firebase...' : 'Valider le code SMS'}</span>
                    <ArrowRight size={17} aria-hidden="true" />
                  </button>
                </form>
              )}

              {step === 'payout' && (
                <KycCinStep3
                  verifiedPhoneLabel={displayInternationalPhone}
                  initialCin={cin}
                  initialFullName={fullName}
                  initialChannel={channel}
                  initialDestination={destination || phone.replace(/\D/g, '').slice(-8)}
                  submitting={loading}
                  serverError={error}
                  onSubmitFinal={handleFinishStep3}
                />
              )}
            </>
          )}
        </section>

        <aside className="lg:col-span-5 rounded-3xl bg-white card-elevated p-6 space-y-5">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[#0F172A] text-[#34D399] font-display font-bold text-lg flex items-center justify-center shrink-0">
              {(initialUser?.fullName || fullName || 'SG')
                .split(' ')
                .slice(0, 2)
                .map((n) => n[0]?.toUpperCase() ?? '')
                .join('')}
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">
                {initialUser?.fullName || fullName || 'Profil Citoyen Signali'}
              </h2>
              <p className="text-xs font-mono text-slate-500 tabular-nums">
                {initialUser?.cin
                  ? `CIN •••• ${initialUser.cin.slice(-4)} · Connecté`
                  : cin
                  ? `CIN •••• ${cin.slice(-4)}`
                  : 'CIN non vérifiée'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/70 p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Trust Score initial</span>
              <span className="font-mono font-bold text-[#059669]">
                {initialUser ? `${initialUser.trustScore} / 100` : '85 / 100 à l’activation'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Stockage profil</span>
              <span className="font-semibold text-[#0F172A]">Cloud Firestore (users/{'{uid}'})</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Photos CIN (Recto / Verso)</span>
              <span className="font-semibold text-[#0F172A]">Firebase Storage protégé</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Part citoyenne garantie</span>
              <span className="font-mono font-bold text-[#0F172A]">70% Citoyen · 25% État · 5% Signali</span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
            <Lock size={16} className="text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Votre mot de passe (PBKDF2-SHA256), vos documents CIN dans Firebase Storage et votre profil Firestore sont protégés par des règles d’accès strictes par propriétaire.
            </p>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
            <ShieldCheck size={16} className="text-[#0F172A] shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Chaque dossier soumis exige une capture caméra en direct (photo ou vidéo) sans accès galerie, horodatée et géolocalisée.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
