import { useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, Clock, ShieldCheck, Wallet, XCircle } from 'lucide-react';
import { firestoreRepository } from '../../services/firestoreRepository';
import type {
  CitizenUser,
  PayoutChannel,
  WithdrawalRecord,
  WithdrawalStatus,
} from '../../types/signali';
import {
  MIN_WITHDRAWAL_TND,
  formatTnd,
  validateWithdrawalRequest,
} from '../../utils/signaliLogic';

interface PortefeuilleScreenProps {
  user: CitizenUser | null;
  citizenToken: string | null;
  balanceTnd: number;
  withdrawals: WithdrawalRecord[];
  onWithdrawalSuccess: (newBalanceTnd: number, record: WithdrawalRecord) => void;
  onOpenKyc: () => void;
}

export function PortefeuilleScreen({
  user,
  citizenToken,
  balanceTnd,
  withdrawals,
  onWithdrawalSuccess,
  onOpenKyc,
}: PortefeuilleScreenProps) {
  const [channel, setChannel] = useState<PayoutChannel>(user?.payoutChannel ?? 'D17');
  const [amountInput, setAmountInput] = useState(
    balanceTnd >= MIN_WITHDRAWAL_TND ? balanceTnd.toFixed(2) : '10.00'
  );
  const [destination, setDestination] = useState(user?.payoutDestination ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.payoutChannel) setChannel(user.payoutChannel);
    if (user?.payoutDestination) setDestination(user.payoutDestination);
  }, [user?.payoutChannel, user?.payoutDestination]);

  if (!user || !citizenToken) {
    return (
      <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-10">
        <div className="max-w-lg mx-auto rounded-3xl bg-white card-elevated p-8 text-center space-y-4">
          <ShieldCheck size={32} className="mx-auto text-[#059669]" aria-hidden="true" />
          <h1 className="text-xl font-bold text-[#0F172A]">Authentification KYC requise</h1>
          <p className="text-sm text-slate-600">
            Vérifiez votre identité CIN et votre téléphone OTP pour consulter votre portefeuille et demander un retrait D17, Flouci ou RIB.
          </p>
          <button
            type="button"
            onClick={onOpenKyc}
            className="min-h-[48px] px-6 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm"
          >
            Activer mon compte KYC
          </button>
        </div>
      </div>
    );
  }

  const totalWithdrawn = withdrawals
    .filter((w) => w.status === 'complete')
    .reduce((acc, w) => acc + w.amountTnd, 0);

  const renderWithdrawalStatus = (status: WithdrawalStatus) => {
    if (status === 'complete') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#059669]">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>Versé</span>
        </span>
      );
    }
    if (status === 'en_cours') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#B45309]">
          <Clock size={14} aria-hidden="true" />
          <span>En cours</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#DC2626]">
        <XCircle size={14} aria-hidden="true" />
        <span>Échoué</span>
      </span>
    );
  };

  const handleSubmitWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number.parseFloat(amountInput.replace(',', '.'));
    const check = validateWithdrawalRequest(numericAmount, balanceTnd, channel, destination);
    if (!check.valid) {
      setError(check.error ?? 'Montant ou destination invalide.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await firestoreRepository.requestWithdrawal({
        uid: citizenToken,
        currentBalanceTnd: balanceTnd,
        amountTnd: numericAmount,
        channel,
        destination,
      });
      onWithdrawalSuccess(res.newBalanceTnd, res.record);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de la demande de retrait.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-extrabold tracking-tight text-[#0F172A]">
            Portefeuille &amp; Historique des Retraits
          </h1>
          <p className="text-sm text-slate-600">
            Virements citoyens vers D17 (Poste Tunisienne), Flouci ou RIB bancaire tunisien
          </p>
        </div>

        <div className="text-right">
          <p className="text-xs text-slate-500">Total déjà encaissé</p>
          <p className="font-mono text-lg font-bold text-[#0F172A] tabular-nums">
            {formatTnd(totalWithdrawn)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-5">
          <section className="rounded-3xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white p-6 shadow-[0_14px_30px_-10px_rgba(15,23,42,0.42)]">
            <p className="text-xs text-slate-300">Solde disponible pour retrait</p>
            <p
              data-testid="wallet-screen-balance"
              className="mt-1.5 font-mono text-4xl font-bold tracking-tight tabular-nums text-white"
            >
              {formatTnd(balanceTnd)}
            </p>
            <p className="mt-2 text-xs text-slate-400">
              Canal actif : <span className="text-[#34D399] font-semibold">{user.payoutChannel}</span> · Seuil min. {MIN_WITHDRAWAL_TND.toFixed(0)} TND
            </p>
          </section>

          <form
            onSubmit={handleSubmitWithdraw}
            className="rounded-3xl bg-white card-elevated p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <Wallet size={18} className="text-[#059669]" aria-hidden="true" />
              <h2 className="text-base font-bold text-[#0F172A]">Demander un retrait</h2>
            </div>

            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Canal de versement">
              {(['D17', 'Flouci', 'RIB'] as PayoutChannel[]).map((option) => {
                const active = channel === option;
                return (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setChannel(option);
                      setDestination(option === 'RIB' ? '' : user.phone.replace(/\D/g, '').slice(-8));
                      setError(null);
                    }}
                    className={`min-h-[46px] rounded-xl text-sm font-bold transition-colors ${
                      active
                        ? 'bg-[#0F172A] text-white shadow-sm'
                        : 'bg-[#F1F5F9] text-[#0F172A] hover:bg-slate-200/70'
                    }`}
                  >
                    {option}
                  </button>
                );
              })}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="withdraw-amount-input" className="text-xs font-semibold text-slate-700">
                  Montant à retirer (TND)
                </label>
                <button
                  type="button"
                  onClick={() => setAmountInput(balanceTnd.toFixed(2))}
                  className="text-xs font-bold text-[#059669]"
                >
                  Tout retirer ({formatTnd(balanceTnd)})
                </button>
              </div>
              <input
                id="withdraw-amount-input"
                type="text"
                inputMode="decimal"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setError(null);
                }}
                className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-lg font-bold text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div>
              <label htmlFor="withdraw-dest-input" className="block text-xs font-semibold text-slate-700 mb-1.5">
                {channel === 'RIB' ? 'RIB Bancaire (20 chiffres)' : `Numéro ${channel} (8 chiffres)`}
              </label>
              <input
                id="withdraw-dest-input"
                type="text"
                inputMode="numeric"
                maxLength={channel === 'RIB' ? 20 : 8}
                value={destination}
                onChange={(e) => {
                  setDestination(e.target.value.replace(/\D/g, ''));
                  setError(null);
                }}
                placeholder={channel === 'RIB' ? '08001234567890123456' : '22458910'}
                className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-base font-semibold text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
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
              <span>{loading ? 'Traitement en cours...' : `Confirmer le retrait via ${channel}`}</span>
              <ArrowUpRight size={17} aria-hidden="true" />
            </button>
          </form>
        </div>

        <section
          aria-label="Historique complet des retraits"
          className="lg:col-span-7 rounded-3xl bg-white card-elevated p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F172A]">
              Historique chronologique des retraits
            </h2>
            <span className="text-xs font-mono text-slate-500 tabular-nums">
              {withdrawals.length} opérations
            </span>
          </div>

          {withdrawals.length === 0 ? (
            <div className="rounded-2xl bg-[#F8FAFC] p-8 text-center text-sm text-slate-500">
              Aucun retrait effectué pour le moment.
            </div>
          ) : (
            <ul className="space-y-3" data-testid="wallet-withdrawals-list">
              {withdrawals.map((item) => (
                <li
                  key={item.id}
                  className="rounded-2xl bg-[#F8FAFC] border border-slate-200/70 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#0F172A]">{item.channel}</span>
                      <span className="text-xs text-slate-500">{item.destination}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      <span>{item.dateLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono">{item.reference}</span>
                    </p>
                  </div>

                  <div className="shrink-0 text-right flex flex-col items-end gap-1">
                    <span className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                      -{formatTnd(item.amountTnd)}
                    </span>
                    {renderWithdrawalStatus(item.status)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
