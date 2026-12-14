import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Car,
  CheckCircle2,
  Clock,
  HardHat,
  MessageSquare,
  Send,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { firestoreRepository } from '../../services/firestoreRepository';
import type {
  CitizenReport,
  CitizenUser,
  ReportComment,
  ReportStatus,
  WithdrawalRecord,
  WithdrawalStatus,
} from '../../types/signali';
import { calculateFineDistribution, formatTnd } from '../../utils/signaliLogic';

interface AccueilWalletScreenProps {
  user: CitizenUser | null;
  balanceTnd: number;
  reports: CitizenReport[];
  withdrawals: WithdrawalRecord[];
  onStartReport: () => void;
  onOpenWallet: () => void;
  onOpenKyc: () => void;
}

type ReportFilter = 'all' | ReportStatus;

export function AccueilWalletScreen({
  user,
  balanceTnd,
  reports,
  withdrawals,
  onStartReport,
  onOpenWallet,
  onOpenKyc,
}: AccueilWalletScreenProps) {
  const [filter, setFilter] = useState<ReportFilter>('all');
  const [selectedReport, setSelectedReport] = useState<CitizenReport | null>(null);
  const [comments, setComments] = useState<ReportComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [simulatedFine, setSimulatedFine] = useState(100);

  useEffect(() => {
    if (!selectedReport) {
      setComments([]);
      return;
    }
    let cancelled = false;
    firestoreRepository
      .listReportComments(selectedReport.id)
      .then((list) => {
        if (!cancelled) setComments(list);
      })
      .catch(() => {
        if (!cancelled) setComments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedReport]);

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReport || !user || !commentInput.trim()) return;
    setCommentBusy(true);
    try {
      const added = await firestoreRepository.addReportComment({
        reportId: selectedReport.id,
        authorRole: 'citizen',
        authorLabel: user.fullName || `CIN •••• ${user.cin.slice(-4)}`,
        body: commentInput.trim(),
      });
      setComments((prev) => [...prev, added]);
      setCommentInput('');
    } finally {
      setCommentBusy(false);
    }
  };

  const filteredReports =
    filter === 'all' ? reports : reports.filter((r) => r.status === filter);

  const fineSplit = calculateFineDistribution(simulatedFine);

  const renderStatusBadge = (status: ReportStatus) => {
    if (status === 'valide') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#059669]">
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>Validé</span>
        </span>
      );
    }
    if (status === 'en_attente') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#B45309]">
          <Clock size={14} aria-hidden="true" />
          <span>En attente</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#DC2626]">
        <XCircle size={14} aria-hidden="true" />
        <span>Rejeté</span>
      </span>
    );
  };

  const renderWithdrawalStatus = (status: WithdrawalStatus) => {
    if (status === 'complete') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#059669]">
          <CheckCircle2 size={13} aria-hidden="true" />
          <span>Versé</span>
        </span>
      );
    }
    if (status === 'en_cours') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#B45309]">
          <Clock size={13} aria-hidden="true" />
          <span>En cours</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#DC2626]">
        <XCircle size={13} aria-hidden="true" />
        <span>Échoué</span>
      </span>
    );
  };

  const renderCategoryIcon = (category: CitizenReport['category']) => {
    if (category === 'circulation') return <Car size={18} aria-hidden="true" />;
    if (category === 'proprete') return <Trash2 size={18} aria-hidden="true" />;
    return <HardHat size={18} aria-hidden="true" />;
  };

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section
          aria-label="Portefeuille citoyen"
          className="lg:col-span-7 rounded-3xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white p-6 lg:p-7 flex flex-col justify-between shadow-[0_14px_34px_-10px_rgba(15,23,42,0.42)]"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span>Portefeuille Citoyen</span>
                <span aria-hidden="true">·</span>
                {user ? (
                  <span className="font-mono text-[#34D399] font-semibold">
                    {user.payoutChannel} actif ({user.payoutDestination})
                  </span>
                ) : (
                  <span className="text-amber-300 font-semibold">Session KYC requise</span>
                )}
              </div>

              <button
                type="button"
                onClick={onOpenKyc}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#34D399] hover:text-emerald-300 transition-colors"
              >
                <ShieldCheck size={15} aria-hidden="true" />
                {user ? (
                  <>
                    <span className="tabular-nums">Trust Score {user.trustScore}/100</span>
                    <span className="text-slate-400">· CIN Vérifiée</span>
                  </>
                ) : (
                  <span>Activer mon compte KYC</span>
                )}
              </button>
            </div>

            <div className="mt-4 flex flex-wrap items-baseline justify-between gap-4">
              <div>
                <p className="text-xs text-slate-400">Solde retirable disponible (70% des amendes validées)</p>
                <p
                  data-testid="home-wallet-balance"
                  className="mt-1 font-mono text-4xl lg:text-[42px] leading-tight font-bold tracking-tight tabular-nums text-white"
                >
                  {formatTnd(balanceTnd)}
                </p>
              </div>

              <div className="text-left sm:text-right">
                <p className="text-xs text-slate-400">Signalements</p>
                <p className="font-mono text-xl font-bold text-white tabular-nums">
                  {reports.length} dossiers
                </p>
              </div>
            </div>

            <div className="mt-4 w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-[#10B981] rounded-full transition-all"
                style={{ width: `${user?.trustScore ?? 0}%` }}
              />
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={onStartReport}
                  className="min-h-[48px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/30 transition-colors whitespace-nowrap"
                >
                  <Camera size={18} aria-hidden="true" />
                  <span>Signaler une infraction</span>
                </button>

                <button
                  type="button"
                  onClick={onOpenWallet}
                  className="min-h-[48px] px-5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <span>Demander un retrait</span>
                  <ArrowUpRight size={17} aria-hidden="true" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenKyc}
                className="min-h-[48px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-950/30 transition-colors whitespace-nowrap"
              >
                <ShieldCheck size={18} aria-hidden="true" />
                <span>Se connecter / Vérifier mon KYC</span>
              </button>
            )}
          </div>
        </section>

        <section
          aria-label="Répartition transparente des amendes"
          className="lg:col-span-5 rounded-3xl bg-white card-elevated p-6 flex flex-col justify-between gap-4"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0F172A]">
                Modèle de Répartition Signali
              </h2>
              <span className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                {formatTnd(simulatedFine)}
              </span>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              Répartition automatique de chaque amende validée :
            </p>

            <div className="flex items-center gap-2">
              {[60, 100, 200].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSimulatedFine(preset)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                    simulatedFine === preset
                      ? 'bg-[#0F172A] text-white border-[#0F172A]'
                      : 'bg-[#F8FAFC] text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {preset} TND
                </button>
              ))}
            </div>

            <div className="h-3 rounded-full overflow-hidden flex bg-slate-200/80">
              <div className="bg-[#059669]" style={{ width: '70%' }} title="70% Citoyen" />
              <div className="bg-[#0F172A]" style={{ width: '25%' }} title="25% État" />
              <div className="bg-slate-400" style={{ width: '5%' }} title="5% Plateforme" />
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
              <div>
                <p className="text-slate-500">Citoyen (70%)</p>
                <p className="font-mono text-sm font-bold text-[#059669] tabular-nums">
                  {formatTnd(fineSplit.citizenShareTnd)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">État (25%)</p>
                <p className="font-mono text-sm font-bold text-[#0F172A] tabular-nums">
                  {formatTnd(fineSplit.stateShareTnd)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Signali (5%)</p>
                <p className="font-mono text-sm font-bold text-slate-600 tabular-nums">
                  {formatTnd(fineSplit.platformShareTnd)}
                </p>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
            <span className="text-slate-600">
              Identité :{' '}
              <strong className="text-[#0F172A]">
                {user ? `CIN •••• ${user.cin.slice(-4)}` : 'Non connectée'}
              </strong>
            </span>
            <button
              type="button"
              onClick={onOpenKyc}
              className="font-bold text-[#059669] hover:text-[#047857] flex items-center gap-1"
            >
              <span>Vérification KYC</span>
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section
          aria-label="Mes signalements"
          className="lg:col-span-7 rounded-3xl bg-white card-elevated p-5 lg:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Mes signalements</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Suivi temps réel Cloud Firestore des dossiers soumis par caméra directe
              </p>
            </div>

            <div
              className="grid grid-cols-4 gap-1 p-1 bg-[#F1F5F9] rounded-xl"
              role="tablist"
              aria-label="Filtrer les signalements"
            >
              {(
                [
                  { id: 'all', label: 'Tous' },
                  { id: 'valide', label: 'Validés' },
                  { id: 'en_attente', label: 'En attente' },
                  { id: 'rejete', label: 'Rejetés' },
                ] as Array<{ id: ReportFilter; label: string }>
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <div className="rounded-2xl bg-[#F8FAFC] p-8 text-center space-y-3">
              <p className="text-sm text-slate-500">
                {user
                  ? 'Aucun signalement enregistré pour le moment.'
                  : 'Connectez-vous via KYC pour consulter ou soumettre vos signalements.'}
              </p>
              <button
                type="button"
                onClick={user ? onStartReport : onOpenKyc}
                className="min-h-[40px] px-4 rounded-xl bg-[#059669] text-white text-xs font-bold"
              >
                {user ? 'Créer un signalement' : 'Activer mon compte KYC'}
              </button>
            </div>
          ) : (
            <ul className="space-y-2.5" data-testid="home-reports-list">
              {filteredReports.map((report) => (
                <li key={report.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedReport(report)}
                    className="w-full min-h-[72px] rounded-2xl bg-[#F8FAFC] hover:bg-slate-100/90 border border-slate-200/70 px-4 py-3 flex items-center gap-3.5 text-left transition-colors"
                  >
                    <div className="w-10 h-10 shrink-0 rounded-xl bg-white text-[#0F172A] flex items-center justify-center shadow-xs">
                      {renderCategoryIcon(report.category)}
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-[#0F172A] truncate">
                        {report.subCategory || report.title}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 truncate">
                        <span>{report.id}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{report.location}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{report.timestamp}</span>
                      </p>
                      {report.licensePlate && (
                        <p className="mt-0.5 font-mono text-[11px] font-bold text-[#1E293B]">
                          {report.licensePlate}
                        </p>
                      )}
                    </div>

                    <div className="shrink-0 text-right flex flex-col items-end gap-1">
                      {renderStatusBadge(report.status)}
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          report.status === 'valide'
                            ? 'text-[#059669]'
                            : report.status === 'en_attente'
                            ? 'text-slate-600'
                            : 'text-slate-400'
                        }`}
                      >
                        {report.status === 'valide'
                          ? `+${report.citizenRewardTnd.toFixed(2)} TND`
                          : report.status === 'en_attente'
                          ? `~${report.citizenRewardTnd.toFixed(2)} TND`
                          : '0.00 TND'}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-label="Historique des retraits"
          className="lg:col-span-5 rounded-3xl bg-white card-elevated p-5 lg:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0F172A]">Historique des retraits</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Versements D17, Flouci et virements bancaires RIB
              </p>
            </div>
            {user && (
              <button
                type="button"
                onClick={onOpenWallet}
                className="text-xs font-bold text-[#059669] hover:text-[#047857] flex items-center gap-1 whitespace-nowrap"
              >
                <span>Gérer</span>
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          {withdrawals.length === 0 ? (
            <div className="rounded-2xl bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
              Aucun retrait enregistré pour le moment.
            </div>
          ) : (
            <ul className="space-y-2.5" data-testid="home-withdrawals-list">
              {withdrawals.map((item) => (
                <li
                  key={item.id}
                  className="rounded-2xl bg-[#F8FAFC] border border-slate-200/70 px-4 py-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F172A] truncate">
                      {item.channel}{' '}
                      <span className="font-normal text-slate-500">· {item.destination}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">
                      {item.dateLabel} · <span className="font-mono">{item.reference}</span>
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

      {selectedReport && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label={`Détails du signalement ${selectedReport.id}`}
        >
          <div className="w-full max-w-lg bg-white rounded-3xl p-6 shadow-2xl space-y-4 my-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-slate-500">{selectedReport.id}</p>
                <h3 className="text-lg font-bold text-[#0F172A] mt-0.5">
                  {selectedReport.subCategory || selectedReport.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                aria-label="Fermer les détails"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-2xl overflow-hidden aspect-[16/10] bg-[#0F172A]">
              {selectedReport.evidenceMediaType === 'video' ? (
                <video
                  src={selectedReport.evidenceImage}
                  controls
                  playsInline
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={selectedReport.evidenceImage}
                  alt={selectedReport.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              )}
            </div>

            <div className="space-y-2 text-sm">
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Statut</span>
                {renderStatusBadge(selectedReport.status)}
              </div>
              <div className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-500">Lieu &amp; GPS</span>
                <span className="font-medium text-right text-[#0F172A]">
                  {selectedReport.location} ({selectedReport.gpsCoords})
                </span>
              </div>
              {selectedReport.licensePlate && (
                <div className="flex justify-between py-2 border-b border-slate-100">
                  <span className="text-slate-500">Matricule relevé</span>
                  <span className="font-mono font-bold text-[#0F172A]">
                    {selectedReport.licensePlate}
                  </span>
                </div>
              )}

              {selectedReport.rejectionReason ? (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-[#DC2626] font-medium">
                  Motif du rejet : {selectedReport.rejectionReason}
                </div>
              ) : (
                (() => {
                  const split = calculateFineDistribution(selectedReport.totalFineTnd);
                  return (
                    <div className="rounded-2xl bg-[#F1F5F9] p-3.5 text-xs space-y-1.5">
                      <div className="flex justify-between font-bold text-[#0F172A]">
                        <span>Part citoyenne (70%)</span>
                        <span className="font-mono text-[#059669] tabular-nums">
                          {formatTnd(split.citizenShareTnd)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Trésor public État (25%)</span>
                        <span className="font-mono tabular-nums">
                          {formatTnd(split.stateShareTnd)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Plateforme Signali (5%)</span>
                        <span className="font-mono tabular-nums">
                          {formatTnd(split.platformShareTnd)}
                        </span>
                      </div>
                    </div>
                  );
                })()
              )}
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                <MessageSquare size={14} className="text-[#059669]" aria-hidden="true" />
                <span>Commentaires &amp; suivi ({comments.length})</span>
              </div>

              {comments.length > 0 ? (
                <ul className="space-y-1.5 max-h-32 overflow-y-auto text-xs">
                  {comments.map((c) => (
                    <li key={c.id} className="rounded-xl bg-white border border-slate-200/70 px-3 py-2">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span className="font-bold text-[#0F172A]">
                          {c.authorLabel} ({c.authorRole === 'authority' ? 'Autorité' : 'Citoyen'})
                        </span>
                        <span>{c.createdAtLabel}</span>
                      </div>
                      <p className="text-slate-700 mt-0.5">{c.body}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">Aucun commentaire pour ce dossier.</p>
              )}

              {user && (
                <form onSubmit={handleAddComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder="Ajouter une précision..."
                    className="flex-1 h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs text-[#0F172A] focus:outline-none focus:border-[#059669]"
                  />
                  <button
                    type="submit"
                    disabled={commentBusy || !commentInput.trim()}
                    aria-label="Publier le commentaire"
                    className="min-h-[36px] px-3 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1"
                  >
                    <Send size={13} aria-hidden="true" />
                  </button>
                </form>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedReport(null)}
              className="w-full min-h-[44px] rounded-xl bg-[#0F172A] text-white font-semibold text-sm"
            >
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
