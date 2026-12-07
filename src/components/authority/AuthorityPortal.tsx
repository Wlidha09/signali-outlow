import { useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  ChevronLeft,
  Clock,
  HardHat,
  MapPin,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { CitizenReport, CitizenUser, ReportStatus } from '../../types/signali';
import {
  CATEGORY_CATALOG,
  calculateFineDistribution,
  formatTnd,
  requiresLicensePlate,
} from '../../utils/signaliLogic';

interface AuthorityPortalProps {
  reports: CitizenReport[];
  citizen: CitizenUser;
  onValidateReport: (reportId: string, approvedFineTnd: number) => void;
  onRejectReport: (reportId: string, reason: string) => void;
  onBackToCitizen?: () => void;
}

type AuthorityFilter = 'en_attente' | 'valide' | 'rejete' | 'all';

const PRESET_REJECTION_REASONS = [
  'Autorisation municipale valide affichée sur place',
  'Plaque d’immatriculation illisible ou masquée',
  'Preuve insuffisante pour caractériser l’infraction',
];

export function AuthorityPortal({
  reports,
  citizen,
  onValidateReport,
  onRejectReport,
  onBackToCitizen,
}: AuthorityPortalProps) {
  const [filter, setFilter] = useState<AuthorityFilter>('en_attente');
  const [selectedId, setSelectedId] = useState<string>(() => {
    const firstPending = reports.find((r) => r.status === 'en_attente');
    return firstPending?.id ?? reports[0]?.id ?? '';
  });
  const [fineInput, setFineInput] = useState<string>('100');
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  const filteredReports =
    filter === 'all' ? reports : reports.filter((r) => r.status === filter);

  const selectedReport =
    reports.find((r) => r.id === selectedId) ?? filteredReports[0] ?? reports[0];

  const pendingCount = reports.filter((r) => r.status === 'en_attente').length;
  const validatedReports = reports.filter((r) => r.status === 'valide');
  const totalCitizenPaid = validatedReports.reduce((acc, r) => acc + r.citizenRewardTnd, 0);
  const totalStateCollected = validatedReports.reduce(
    (acc, r) => acc + calculateFineDistribution(r.totalFineTnd).stateShareTnd,
    0
  );

  const handleSelectReport = (report: CitizenReport) => {
    setSelectedId(report.id);
    setFineInput(String(report.totalFineTnd || CATEGORY_CATALOG[report.category].estimatedFineTnd));
    setRejectionReason('');
    setActionError(null);
  };

  const parsedFine = Number.parseFloat(fineInput.replace(',', '.'));
  const previewFine = Number.isFinite(parsedFine) && parsedFine > 0 ? parsedFine : 0;
  const previewSplit = calculateFineDistribution(previewFine);

  const handleValidateClick = () => {
    if (!selectedReport) return;
    if (!Number.isFinite(parsedFine) || parsedFine < 20) {
      setActionError('Saisissez un montant d’amende réglementaire valide (minimum 20 TND).');
      return;
    }
    setActionError(null);
    onValidateReport(selectedReport.id, parsedFine);
    setFeedbackBanner(
      `Dossier ${selectedReport.id} validé · +${previewSplit.citizenShareTnd.toFixed(
        2
      )} TND crédités au citoyen (70%)`
    );
    setTimeout(() => setFeedbackBanner(null), 3500);
  };

  const handleRejectClick = () => {
    if (!selectedReport) return;
    if (rejectionReason.trim().length < 5) {
      setActionError('Un motif de rejet explicite est obligatoire (minimum 5 caractères).');
      return;
    }
    setActionError(null);
    onRejectReport(selectedReport.id, rejectionReason);
    setRejectionReason('');
    setFeedbackBanner(`Dossier ${selectedReport.id} rejeté avec motif enregistré.`);
    setTimeout(() => setFeedbackBanner(null), 3500);
  };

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

  const renderCatIcon = (category: CitizenReport['category']) => {
    if (category === 'circulation') return <Car size={18} aria-hidden="true" />;
    if (category === 'proprete') return <Trash2 size={18} aria-hidden="true" />;
    return <HardHat size={18} aria-hidden="true" />;
  };

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-5 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {onBackToCitizen && (
            <button
              type="button"
              onClick={onBackToCitizen}
              className="min-h-[44px] px-3.5 rounded-xl bg-white card-elevated text-xs font-semibold text-[#0F172A] hover:bg-slate-50 flex items-center gap-1"
            >
              <ChevronLeft size={16} aria-hidden="true" />
              <span>App Citoyen</span>
            </button>
          )}
          <div>
            <h1 className="text-xl lg:text-2xl font-extrabold tracking-tight text-[#0F172A]">
              Espace de Traitement Autorités
            </h1>
            <p className="text-sm text-slate-600">
              Instruction des preuves géolocalisées · Calcul automatique 70% Citoyen / 25% État / 5% Signali
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-bold text-[#059669]">
          <ShieldCheck size={16} aria-hidden="true" />
          <span>Agent Municipal · Tunis Centre</span>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedbackBanner && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-[#0F172A] text-white px-4 py-3 text-sm font-semibold border border-emerald-500/40"
        >
          {feedbackBanner}
        </div>
      )}

      {/* KPI Strip with Elevated Soft Shadow Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">À traiter</p>
          <p
            data-testid="authority-pending-count"
            className="mt-1 font-mono text-2xl font-bold text-[#B45309] tabular-nums"
          >
            {pendingCount}
          </p>
        </div>
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">Dossiers validés</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#059669] tabular-nums">
            {validatedReports.length}
          </p>
        </div>
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">Reversé Citoyens (70%)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {formatTnd(totalCitizenPaid)}
          </p>
        </div>
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">Recettes État / Municipalité (25%)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {formatTnd(totalStateCollected)}
          </p>
        </div>
      </div>

      {/* Main Split: Queue + Inspection */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Queue */}
        <section
          aria-label="File des signalements à instruire"
          className="lg:col-span-5 bg-white card-elevated rounded-3xl p-4 space-y-4"
        >
          <div
            className="grid grid-cols-4 gap-1 p-1 bg-[#F1F5F9] rounded-xl"
            role="tablist"
            aria-label="Filtrer la file autorités"
          >
            {(
              [
                { id: 'en_attente', label: 'À traiter' },
                { id: 'valide', label: 'Validés' },
                { id: 'rejete', label: 'Rejetés' },
                { id: 'all', label: 'Tous' },
              ] as Array<{ id: AuthorityFilter; label: string }>
            ).map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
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

          {filteredReports.length === 0 ? (
            <div className="rounded-2xl bg-[#F8FAFC] p-6 text-center text-sm text-slate-500">
              Aucun dossier dans cette file.
            </div>
          ) : (
            <ul className="space-y-2.5" data-testid="authority-queue-list">
              {filteredReports.map((report) => {
                const isSelected = selectedReport?.id === report.id;
                return (
                  <li key={report.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectReport(report)}
                      className={`w-full rounded-2xl p-3.5 flex items-center justify-between gap-3 text-left transition-all ${
                        isSelected
                          ? 'bg-emerald-50/60 ring-2 ring-[#059669]'
                          : 'bg-[#F8FAFC] hover:bg-slate-100/80 border border-slate-200/70'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 shrink-0 rounded-xl bg-white text-[#0F172A] flex items-center justify-center shadow-xs">
                          {renderCatIcon(report.category)}
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-[#0F172A] truncate">
                            {report.subCategory || report.title}
                          </p>
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {report.id} · {report.location}
                          </p>
                          {report.licensePlate && (
                            <p className="font-mono text-[11px] font-bold text-[#1E293B] mt-0.5">
                              {report.licensePlate}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 text-right flex flex-col items-end gap-1">
                        {renderStatusBadge(report.status)}
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          {formatTnd(report.totalFineTnd)}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right Inspection & Decision Panel */}
        <section
          aria-label="Détail et décision d'autorité"
          className="lg:col-span-7 bg-white card-elevated rounded-3xl p-5 lg:p-6 space-y-5"
        >
          {!selectedReport ? (
            <p className="text-sm text-slate-500">Sélectionnez un signalement à inspecter.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 pb-4">
                <div>
                  <p className="font-mono text-xs text-slate-500">
                    {selectedReport.id} · {CATEGORY_CATALOG[selectedReport.category].label}
                  </p>
                  <h2 className="text-lg font-bold text-[#0F172A] mt-0.5">
                    {selectedReport.subCategory || selectedReport.title}
                  </h2>
                </div>
                {renderStatusBadge(selectedReport.status)}
              </div>

              {/* Evidence Photo + GPS & Metadata */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                <div className="rounded-2xl overflow-hidden bg-[#0F172A] min-h-[220px] max-h-[280px]">
                  <img
                    src={selectedReport.evidenceImage}
                    alt={`Preuve ${selectedReport.id}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-[center_60%]"
                  />
                </div>

                <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/70 p-4 flex flex-col justify-between gap-3 text-sm">
                  <div className="space-y-2.5">
                    <div>
                      <p className="text-xs text-slate-500">Localisation &amp; GPS certifiés</p>
                      <p className="font-semibold text-[#0F172A] mt-0.5 flex items-center gap-1.5">
                        <MapPin size={14} className="text-[#059669] shrink-0" aria-hidden="true" />
                        <span>{selectedReport.location}</span>
                      </p>
                      <p className="font-mono text-xs text-slate-600 mt-0.5">
                        {selectedReport.gpsCoords}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-slate-200/70">
                      <p className="text-xs text-slate-500">Horodatage capture caméra</p>
                      <p className="font-mono text-xs font-semibold text-[#0F172A] mt-0.5">
                        {selectedReport.timestamp} · Direct sans galerie
                      </p>
                    </div>

                    {requiresLicensePlate(selectedReport.category) && (
                      <div className="pt-2 border-t border-slate-200/70">
                        <p className="text-xs text-slate-500">Matricule détecté (Circulation)</p>
                        <p className="font-mono text-base font-bold text-[#0F172A] mt-0.5">
                          {selectedReport.licensePlate || 'Non renseigné'}
                        </p>
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs">
                      <span className="text-slate-500">
                        Citoyen : CIN •••• {citizen.cin.slice(-4)}
                      </span>
                      <span className="font-mono font-bold text-[#059669] tabular-nums">
                        Trust {citizen.trustScore}/100
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Decision Controls for Pending Reports */}
              {selectedReport.status === 'en_attente' ? (
                <div className="space-y-4 pt-2 border-t border-slate-200/80">
                  <div className="rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#1E293B] to-[#0F172A] text-white p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <label
                          htmlFor="authority-fine-input"
                          className="block text-xs font-semibold text-slate-300"
                        >
                          Montant de l’amende réglementaire (TND)
                        </label>
                        <div className="mt-1.5 flex items-center gap-2">
                          {[60, 100, 200].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => {
                                setFineInput(String(preset));
                                setActionError(null);
                              }}
                              className={`px-3 py-1.5 rounded-lg font-mono text-xs font-semibold border transition-colors ${
                                previewFine === preset
                                  ? 'bg-[#059669] border-[#059669] text-white'
                                  : 'bg-white/10 border-white/15 text-slate-200 hover:bg-white/20'
                              }`}
                            >
                              {preset} TND
                            </button>
                          ))}
                          <input
                            id="authority-fine-input"
                            type="text"
                            inputMode="decimal"
                            value={fineInput}
                            onChange={(e) => {
                              setFineInput(e.target.value);
                              setActionError(null);
                            }}
                            className="w-24 h-9 px-2.5 rounded-lg bg-white text-[#0F172A] font-mono text-sm font-bold tabular-nums focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-4 text-xs">
                        <div>
                          <p className="text-slate-400">Citoyen (70%)</p>
                          <p className="font-mono text-base font-bold text-[#34D399] tabular-nums">
                            {formatTnd(previewSplit.citizenShareTnd)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">État (25%)</p>
                          <p className="font-mono text-base font-bold text-white tabular-nums">
                            {formatTnd(previewSplit.stateShareTnd)}
                          </p>
                        </div>
                        <div>
                          <p className="text-slate-400">Signali (5%)</p>
                          <p className="font-mono text-base font-bold text-slate-300 tabular-nums">
                            {formatTnd(previewSplit.platformShareTnd)}
                          </p>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleValidateClick}
                      className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                    >
                      <CheckCircle2 size={18} aria-hidden="true" />
                      <span>
                        Valider l’infraction (Créditer {formatTnd(previewSplit.citizenShareTnd)})
                      </span>
                    </button>
                  </div>

                  {/* Motivated Rejection Box */}
                  <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-4 space-y-3">
                    <label
                      htmlFor="authority-reject-reason"
                      className="block text-xs font-bold text-[#0F172A]"
                    >
                      Ou rejeter avec motif obligatoire
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_REJECTION_REASONS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setRejectionReason(preset);
                            setActionError(null);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-400 text-xs text-slate-700 text-left"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        id="authority-reject-reason"
                        type="text"
                        value={rejectionReason}
                        onChange={(e) => {
                          setRejectionReason(e.target.value);
                          setActionError(null);
                        }}
                        placeholder="Saisissez le motif officiel du rejet..."
                        className="flex-1 h-11 px-3.5 rounded-xl bg-white border border-slate-300 text-sm text-[#0F172A] focus:outline-none focus:border-[#DC2626]"
                      />
                      <button
                        type="button"
                        onClick={handleRejectClick}
                        className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <XCircle size={16} aria-hidden="true" />
                        <span>Rejeter avec motif</span>
                      </button>
                    </div>
                  </div>

                  {actionError && (
                    <p
                      role="alert"
                      className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2"
                    >
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>{actionError}</span>
                    </p>
                  )}
                </div>
              ) : selectedReport.status === 'valide' ? (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-sm space-y-2">
                  <p className="font-bold text-[#059669] flex items-center gap-2">
                    <CheckCircle2 size={18} aria-hidden="true" />
                    <span>Signalement validé · Répartition exécutée</span>
                  </p>
                  {(() => {
                    const split = calculateFineDistribution(selectedReport.totalFineTnd);
                    return (
                      <p className="text-xs text-slate-700 font-mono">
                        Amende {formatTnd(split.totalFineTnd)} → Citoyen 70% ({formatTnd(split.citizenShareTnd)}) · État 25% ({formatTnd(split.stateShareTnd)}) · Signali 5% ({formatTnd(split.platformShareTnd)})
                      </p>
                    );
                  })()}
                </div>
              ) : (
                <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm space-y-1">
                  <p className="font-bold text-[#DC2626] flex items-center gap-2">
                    <XCircle size={18} aria-hidden="true" />
                    <span>Signalement rejeté</span>
                  </p>
                  <p className="text-xs text-slate-700">
                    Motif enregistré : {selectedReport.rejectionReason || 'Rejet administratif.'}
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
