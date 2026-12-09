import { useRef, useState } from 'react';
import { ArrowRight, CheckCircle2, Lock, ShieldCheck, Smartphone } from 'lucide-react';
import type { CitizenReport, CitizenUser, PayoutChannel, WithdrawalRecord } from '../../types/signali';
import { ApiError, signaliApi } from '../../utils/apiClient';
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

export function KycAuthScreen({
  initialUser,
  onCompleteAuth,
  onBackToHome,
}: KycAuthScreenProps) {
  const [step, setStep] = useState<AuthStep>('identity');
  const [fullName, setFullName] = useState(initialUser?.fullName ?? '');
  const [cin, setCin] = useState(initialUser?.cin ?? '');
  const [phone, setPhone] = useState(initialUser?.phone ?? '');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [channel, setChannel] = useState<PayoutChannel>(initialUser?.payoutChannel ?? 'D17');
  const [destination, setDestination] = useState(initialUser?.payoutDestination ?? '');
  const [sandboxOtpNotice, setSandboxOtpNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  const handleIdentitySubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cinCheck = validateTunisianCin(cin);
    if (!cinCheck.valid) {
      setError(cinCheck.error ?? 'CIN invalide.');
      return;
    }
    const phoneCheck = validateTunisianPhone(phone);
    if (!phoneCheck.valid) {
      setError(phoneCheck.error ?? 'Téléphone invalide.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await signaliApi.requestOtp(cin, phone);
      setSandboxOtpNotice(
        res.sandboxOtpPreview
          ? `Mode hors-production (sans passerelle SMS) : code ${res.sandboxOtpPreview}`
          : null
      );
      setStep('otp');
      setTimeout(() => otpRefs.current[0]?.focus(), 60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erreur lors de l’envoi du SMS OTP.');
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

  const handleVerifyOtp = (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpDigits.join('');
    const check = validateOtpCode(code);
    if (!check.valid) {
      setError(check.error ?? 'Code OTP invalide.');
      return;
    }
    setError(null);
    if (!destination && channel !== 'RIB') {
      setDestination(phone);
    }
    setStep('payout');
  };

  const handleFinishPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const destToUse = destination.trim();
    const check = validatePayoutDestination(channel, destToUse);
    if (!check.valid) {
      setError(check.error ?? 'Destination de retrait invalide.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const result = await signaliApi.verifyKyc({
        cin,
        phone,
        otp: otpDigits.join(''),
        payoutChannel: channel,
        payoutDestination: destToUse,
        fullName: fullName.trim() || undefined,
      });
      onCompleteAuth(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Vérification KYC refusée.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-extrabold tracking-tight text-[#0F172A]">
            Authentification &amp; Vérification d’Identité (KYC)
          </h1>
          <p className="text-sm text-slate-600">
            CIN tunisien (8 chiffres), vérification OTP par SMS et moyen de retrait favori
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToHome}
          className="min-h-[44px] px-4 rounded-xl bg-white card-elevated text-xs font-semibold text-[#0F172A] hover:bg-slate-50"
        >
          Retour à l’Accueil
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-3xl bg-white card-elevated p-6 lg:p-7 space-y-6">
          <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Étapes KYC">
            {(
              [
                { id: 'identity', label: '1. CIN & Téléphone' },
                { id: 'otp', label: '2. Code OTP SMS' },
                { id: 'payout', label: '3. Canal de retrait' },
              ] as Array<{ id: AuthStep; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setError(null);
                  setStep(s.id);
                }}
                className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors ${
                  step === s.id
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-[#F1F5F9] text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {step === 'identity' && (
            <form onSubmit={handleIdentitySubmit} className="space-y-5">
              <div>
                <h2 className="text-lg font-bold text-[#0F172A]">Identité Nationale Tunisienne</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Saisissez votre nom, votre numéro de CIN (8 chiffres) et votre mobile tunisien (+216).
                </p>
              </div>

              <div>
                <label htmlFor="fullname-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                  Nom complet (optionnel)
                </label>
                <input
                  id="fullname-input"
                  type="text"
                  maxLength={80}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex : Youssef Ben Ali"
                  className="w-full h-11 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#059669]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cin-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
                    Numéro de CIN (8 chiffres)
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
                    Numéro de téléphone (+216)
                  </label>
                  <div className="flex items-center h-12 rounded-xl bg-[#F8FAFC] border border-slate-200 overflow-hidden focus-within:border-[#059669]">
                    <span className="px-3 h-full flex items-center bg-slate-100 border-r border-slate-200 font-mono text-xs font-bold text-slate-700">
                      +216
                    </span>
                    <input
                      id="phone-input"
                      type="tel"
                      inputMode="numeric"
                      maxLength={8}
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value.replace(/\D/g, ''));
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
                <span>{loading ? 'Envoi du code SMS...' : 'Envoyer le code OTP par SMS'}</span>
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
                  Code envoyé au <span className="font-mono font-bold text-[#0F172A]">+216 {phone}</span>.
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

              <button
                type="button"
                onClick={() => {
                  void handleIdentitySubmit();
                }}
                disabled={loading}
                className="text-xs font-medium text-slate-600 hover:text-[#0F172A]"
              >
                Renvoyer le SMS
              </button>

              {error && (
                <p role="alert" className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                  {error}
                </p>
              )}

              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
              >
                <span>Valider le code SMS</span>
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
                        setDestination(option === 'RIB' ? '' : phone);
                        setError(null);
                      }}
                      className={`min-h-[60px] rounded-xl p-3 flex flex-col items-center justify-center transition-colors ${
                        selected
                          ? 'bg-[#0F172A] text-white'
                          : 'bg-[#F1F5F9] text-[#0F172A] hover:bg-slate-200/70'
                      }`}
                    >
                      <span className="text-sm font-bold">{option}</span>
                      <span className={`text-[11px] ${selected ? 'text-[#34D399]' : 'text-slate-500'}`}>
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
                {phone ? ` · +216 ${phone}` : ''}
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/70 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                <ShieldCheck size={16} className="text-[#059669]" aria-hidden="true" />
                <span>Trust Score Citoyen</span>
              </span>
              <span className="font-mono text-base font-bold text-[#059669] tabular-nums">
                {initialUser?.trustScore ?? 0}/100
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full bg-[#059669] rounded-full"
                style={{ width: `${initialUser?.trustScore ?? 0}%` }}
              />
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Un Trust Score élevé accélère l’instruction municipale et sécurise vos versements (70% de chaque amende validée).
            </p>
          </div>

          <div className="flex items-start gap-2 text-xs text-slate-500">
            <Lock size={14} className="shrink-0 mt-0.5 text-[#059669]" aria-hidden="true" />
            <span>
              Données chiffrées et validées côté serveur conformément aux directives de protection des données (INPDP Tunisie).
            </span>
          </div>
        </aside>
      </div>
    </div>
  );
}
