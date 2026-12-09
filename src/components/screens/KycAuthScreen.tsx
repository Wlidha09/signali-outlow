import { useEffect, useRef, useState } from 'react';
import type { ConfirmationResult } from 'firebase/auth';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import type { CitizenReport, CitizenUser, PayoutChannel, WithdrawalRecord } from '../../types/signali';
import { ApiError, signaliApi } from '../../utils/apiClient';
import {
  clearRecaptchaVerifier,
  confirmFirebasePhoneOtp,
  formatInternationalPhone,
  isFirebaseWebConfigured,
  sendFirebasePhoneOtp,
} from '../../utils/firebaseClient';
import {
  validateOtpCode,
  validatePayoutDestination,
  validateTunisianCin,
  validateTunisianPhone,
} from '../../utils/signaliLogic';

interface KycAuthScreenProps {
  initialUser: CitizenUser | null;
  onCompleteAuth: (payload: {
    token: string;
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }) => void;
  onBackToHome: () => void;
}

type AuthStep = 'identity' | 'otp' | 'payout';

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
  onBackToHome,
}: KycAuthScreenProps) {
  const firebaseWebActive = isFirebaseWebConfigured();

  const [step, setStep] = useState<AuthStep>('identity');
  const [fullName, setFullName] = useState(initialUser?.fullName ?? '');
  const [cin, setCin] = useState(initialUser?.cin ?? '');
  const [countryCode, setCountryCode] = useState('+216');
  const [phone, setPhone] = useState(initialUser?.phone ?? '');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [channel, setChannel] = useState<PayoutChannel>(initialUser?.payoutChannel ?? 'D17');
  const [destination, setDestination] = useState(initialUser?.payoutDestination ?? '');

  const [firebaseConfirmation, setFirebaseConfirmation] = useState<ConfirmationResult | null>(null);
  const [firebaseIdToken, setFirebaseIdToken] = useState<string | null>(null);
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

    setLoading(true);
    setError(null);
    setFirebaseIdToken(null);

    try {
      if (firebaseWebActive) {
        const confirmation = await sendFirebasePhoneOtp(intlPhone, recaptchaContainerId);
        setFirebaseConfirmation(confirmation);
        setSandboxOtpNotice(`SMS Firebase envoyé au ${intlPhone} (vérification reCAPTCHA validée).`);
      } else {
        const res = await signaliApi.requestOtp(cin, phone);
        setSandboxOtpNotice(
          res.sandboxOtpPreview
            ? `Mode hors-production (sans passerelle SMS) : code ${res.sandboxOtpPreview}`
            : null
        );
      }
      setResendSeconds(60);
      setStep('otp');
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('Erreur lors de l’envoi du SMS OTP.');
      }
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

    setError(null);

    if (firebaseWebActive) {
      if (!firebaseConfirmation) {
        setError('Session SMS Firebase expirée. Demandez un nouvel envoi.');
        return;
      }
      setLoading(true);
      try {
        const verified = await confirmFirebasePhoneOtp(firebaseConfirmation, code);
        setFirebaseIdToken(verified.idToken);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Code OTP Firebase invalide.');
        setLoading(false);
        return;
      }
      setLoading(false);
    }

    if (!destination && channel !== 'RIB') {
      setDestination(phone.replace(/\D/g, '').slice(-8));
    }
    setStep('payout');
  };

  const handleFinishPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePayoutDestination(channel, destination);
    if (!check.valid) {
      setError(check.error ?? 'Destination de retrait invalide.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = firebaseWebActive && firebaseIdToken
        ? await signaliApi.verifyFirebaseKyc({
            idToken: firebaseIdToken,
            fullName: fullName.trim() || 'Citoyen Vérifié',
            cin,
            payoutChannel: channel,
            payoutDestination: destination,
          })
        : await signaliApi.verifyKyc({
            fullName: fullName.trim() || 'Citoyen Vérifié',
            cin,
            phone,
            otp: otpDigits.join(''),
            payoutChannel: channel,
            payoutDestination: destination,
          });
      onCompleteAuth(response);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Échec de validation KYC sur le serveur.'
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
            Authentification &amp; Vérification d’Identité (KYC)
          </h1>
          <p className="text-sm text-slate-600">
            Vérifiez votre CIN tunisien, votre numéro mobile (Firebase Phone Auth) et votre canal de versement.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
              firebaseWebActive
                ? 'bg-emerald-50 text-[#059669] border-emerald-200'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            {firebaseWebActive
              ? 'Firebase Phone Auth Web actif'
              : 'Firebase Web : renseignez VITE_FIREBASE_*'}
          </span>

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
                  {loading
                    ? 'Envoi du code SMS...'
                    : firebaseWebActive
                    ? 'Envoyer le code SMS via Firebase'
                    : 'Envoyer le code OTP par SMS'}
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
            <form onSubmit={handleFinishPayout} className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#0F172A]">Configuration du moyen de retrait</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Choisissez comment recevoir vos récompenses (70% de chaque amende validée).
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Canal de retrait">
                {(['D17', 'Flouci', 'RIB'] as PayoutChannel[]).map((option) => {
                  const selected = channel === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => {
                        setChannel(option);
                        setError(null);
                        setDestination(
                          option === 'RIB' ? '' : phone.replace(/\D/g, '').slice(-8)
                        );
                      }}
                      className={`min-h-[56px] rounded-xl px-3 py-2.5 border text-left transition-colors ${
                        selected
                          ? 'bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A] hover:border-slate-300'
                      }`}
                    >
                      <span className="block text-sm font-bold">{option}</span>
                      <span
                        className={`block text-[11px] ${
                          selected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {option === 'D17' ? 'Poste Tunisienne' : option === 'Flouci' ? 'Instantané' : 'Virement RIB'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label htmlFor="payout-dest-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                  {channel === 'RIB'
                    ? 'Numéro RIB bancaire (20 chiffres)'
                    : `Numéro mobile ${channel} (8 chiffres)`}
                </label>
                <input
                  id="payout-dest-input"
                  type="text"
                  inputMode="numeric"
                  maxLength={channel === 'RIB' ? 20 : 8}
                  value={destination}
                  onChange={(e) => {
                    setDestination(e.target.value.replace(/\D/g, ''));
                    setError(null);
                  }}
                  placeholder={channel === 'RIB' ? '08001234567890123456' : '22458910'}
                  className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-base font-bold text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
                />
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
                <CheckCircle2 size={17} aria-hidden="true" />
                <span>{loading ? 'Activation en cours...' : 'Enregistrer et activer le profil KYC'}</span>
              </button>
            </form>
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
                {cin ? `CIN •••• ${cin.slice(-4)}` : 'CIN non vérifiée'}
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
              <span className="text-slate-600">Authentification SMS</span>
              <span className="font-semibold text-[#0F172A]">Firebase Phone Auth</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Part citoyenne garantie</span>
              <span className="font-mono font-bold text-[#0F172A]">70% Citoyen · 25% État · 5% Signali</span>
            </div>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
            <Lock size={16} className="text-[#059669] shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Votre numéro CIN est protégé et vérifié uniquement pour authentifier vos signalements et sécuriser vos retraits D17, Flouci ou RIB.
            </p>
          </div>

          <div className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed">
            <ShieldCheck size={16} className="text-[#0F172A] shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              Chaque dossier soumis exige une capture photo en direct sans accès galerie, horodatée et géolocalisée.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
