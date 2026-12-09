import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  ChevronLeft,
  Clock,
  HardHat,
  Lock,
  MapPin,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { CitizenReport, ReportStatus } from '../../types/signali';
import { ApiError, signaliApi, type ServerStats } from '../../utils/apiClient';
import {
  CATEGORY_CATALOG,
  calculateFineDistribution,
  formatTnd,
  requiresLicensePlate,
} from '../../utils/signaliLogic';

interface AuthorityPortalProps {
  adminToken: string | null;
  onAdminAuthenticated: (token: string) => void;
  onDataMutated: () => void;
  onBackToCitizen?: () => void;
}

type AuthorityFilter = 'en_attente' | 'valide' | 'rejete' | 'all';

const PRESET_REJECTION_REASONS = [
  'Autorisation municipale valide affichée sur place',
  'Plaque d’immatriculation illisible ou masquée',
  'Preuve insuffisante pour caractériser l’infraction',
];

export function AuthorityPortal({
  adminToken,
  onAdminAuthenticated,
  onDataMutated,
  onBackToCitizen,
}: AuthorityPortalProps) {
  const [needsInitialClaim, setNeedsInitialClaim] = useState(false);
  const [envPasscodeConfigured, setEnvPasscodeConfigured] = useState(false);
  const [authEmail, setAuthEmail] = useState('admin@signali.tn');
  const [authPassword, setAuthPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [reports, setReports] = useState<Array<CitizenReport & { citizenId?: string }>>([]);
  const [citizenSummaries, setCitizenSummaries] = useState<
    Record<string, { id: string; cinLast4: string; trustScore: number }>
  >({});
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [filter, setFilter] = useState<AuthorityFilter>('en_attente');
  const [selectedId, setSelectedId] = useState<string>('');
  const [fineInput, setFineInput] = useState<string>('100');
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const loadAuthorityData = useCallback(async (token: string) => {
    try {
      const res = await signaliApi.getAuthorityReports(token);
      setReports(res.reports);
      setCitizenSummaries(res.citizenSummaries);
      setStats(res.stats);
      setSelectedId((prev) => {
        if (prev && res.reports.some((r) => r.id === prev)) return prev;
        return res.reports.find((r) => r.status === 'en_attente')?.id ?? res.reports[0]?.id ?? '';
      });
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Erreur de chargement des dossiers.');
    }
  }, []);

  useEffect(() => {
    signaliApi
      .getAdminStatus()
      .then((status) => {
        setNeedsInitialClaim(status.needsInitialClaim);
        setEnvPasscodeConfigured(status.envPasscodeConfigured);
        setStats(status.stats);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (adminToken) {
      loadAuthorityData(adminToken);
    }
  }, [adminToken, loadAuthorityData]);

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = needsInitialClaim
        ? await signaliApi.bootstrapClaimAdmin(authEmail, authPassword)
        : await signaliApi.loginAdmin(authEmail, authPassword);
      setAuthPassword('');
      setNeedsInitialClaim(false);
      onAdminAuthenticated(res.token);
    } catch (err) {
      setAuthError(err instanceof ApiError ? err.message : 'Authentification refusée.');
    } finally {
      setAuthLoading(false);
    }
  };

  if (!adminToken) {
    return (
      <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-8">
        <div className="max-w-md mx-auto rounded-3xl bg-white card-elevated p-7 space-y-5">
          <div className="flex items-center gap-2.5 text-[#0F172A]">
            <Lock size={20} className="text-[#059669]" aria-hidden="true" />
            <h1 className="text-lg font-extrabold">
              {needsInitialClaim
                ? 'Configuration Compte Administrateur'
                : 'Accès Espace Autorités & Modération'}
            </h1>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            {needsInitialClaim
              ? 'Définissez le mot de passe du compte administrateur principal (stocké haché côté serveur) pour activer la modération et la purge pré-production.'
              : envPasscodeConfigured
              ? 'Authentifiez-vous avec le code administrateur configuré sur le serveur.'
              : 'Connectez-vous avec votre compte administrateur pour instruire les signalements.'}
          </p>

          <form onSubmit={handleAdminSubmit} className="space-y-4">
            <div>
              <label htmlFor="admin-email" className="block text-xs font-bold text-[#0F172A] mb-1">
                Email administrateur
              </label>
              <input
                id="admin-email"
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm text-[#0F172A] focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-bold text-[#0F172A] mb-1">
                Mot de passe {needsInitialClaim ? '(min. 8 caractères)' : ''}
              </label>
              <input
                id="admin-password"
                type="password"
                required
                value={authPassword}
                onChange={(e) => {
                  setAuthPassword(e.target.value);
                  setAuthError(null);
                }}
                className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm text-[#0F172A] focus:outline-none focus:border-[#059669]"
              />
            </div>

            {authError && (
              <p role="alert" className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full min-h-[46px] rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white font-bold text-sm"
            >
              {authLoading
                ? 'Vérification...'
                : needsInitialClaim
                ? 'Créer et activer le compte Admin'
                : 'Se connecter à l’Espace Autorités'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const filteredReports =
    filter === 'all' ? reports : reports.filter((r) => r.status === filter);
  const selectedReport =
    reports.find((r) => r.id === selectedId) ?? filteredReports[0] ?? reports[0];

  const parsedFine = Number.parseFloat(fineInput.replace(',', '.'));
  const previewFine = Number.isFinite(parsedFine) && parsedFine > 0 ? parsedFine : 0;
  const previewSplit = calculateFineDistribution(previewFine);

  const handleSelectReport = (report: CitizenReport) => {
    setSelectedId(report.id);
    setFineInput(String(report.totalFineTnd || CATEGORY_CATALOG[report.category].estimatedFineTnd));
    setRejectionReason('');
    setActionError(null);
  };

  const handleValidateClick = async () => {
    if (!selectedReport) return;
    if (!Number.isFinite(parsedFine) || parsedFine < 20) {
      setActionError('Saisissez un montant d’amende réglementaire valide (minimum 20 TND).');
      return;
    }
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await signaliApi.validateAuthorityReport(
        adminToken,
        selectedReport.id,
        parsedFine
      );
      setStats(res.stats);
      await loadAuthorityData(adminToken);
      onDataMutated();
      setFeedbackBanner(
        `Dossier ${selectedReport.id} validé · +${res.citizenCreditTnd.toFixed(
          2
        )} TND crédités au citoyen (70%)`
      );
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Erreur de validation.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRejectClick = async () => {
    if (!selectedReport) return;
    if (rejectionReason.trim().length < 5) {
      setActionError('Un motif de rejet explicite est obligatoire (minimum 5 caractères).');
      return;
    }
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await signaliApi.rejectAuthorityReport(
        adminToken,
        selectedReport.id,
        rejectionReason
      );
      setStats(res.stats);
      setRejectionReason('');
      await loadAuthorityData(adminToken);
      onDataMutated();
      setFeedbackBanner(`Dossier ${selectedReport.id} rejeté avec motif enregistré.`);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Erreur lors du rejet.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePurgeTestData = async () => {
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await signaliApi.resetTestData(adminToken);
      setStats(res.stats);
      setReports([]);
      setSelectedId('');
      setConfirmResetOpen(false);
      onDataMutated();
      setFeedbackBanner(
        `Purge effectuée (${res.clearedReports} signalements, ${res.clearedUsers} comptes test, ${res.clearedMediaFiles} médias supprimés). Compteurs à zéro.`
      );
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Erreur lors de la purge.');
    } finally {
      setBusyAction(false);
    }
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

  const selectedCitizenSummary =
    selectedReport?.citizenId ? citizenSummaries[selectedReport.citizenId] : undefined;

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-5 space-y-5">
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

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#059669]">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>Admin connecté</span>
          </div>

          <button
            type="button"
            onClick={() => setConfirmResetOpen((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl bg-white border border-red-200 hover:bg-red-50 text-xs font-bold text-[#DC2626]"
          >
            Purger données de test
          </button>
        </div>
      </div>

      {confirmResetOpen && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-[#DC2626]">
            Confirmer la purge complète de tous les signalements, utilisateurs test, retraits, logs et médias (les comptes administrateurs sont conservés) ?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmResetOpen(false)}
              className="min-h-[36px] px-3 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-[#0F172A]"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={handlePurgeTestData}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold"
            >
              {busyAction ? 'Purge...' : 'Confirmer la purge à zéro'}
            </button>
          </div>
        </div>
      )}

      {feedbackBanner && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl bg-[#0F172A] text-white px-4 py-3 text-sm font-semibold border border-emerald-500/40"
        >
          {feedbackBanner}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">À traiter</p>
          <p
            data-testid="authority-pending-count"
            className="mt-1 font-mono text-2xl font-bold text-[#B45309] tabular-nums"
          >
            {stats?.pendingReports ?? 0}
          </p>
        </div>
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">Dossiers validés</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#059669] tabular-nums">
            {stats?.validatedReports ?? 0}
          </p>
        </div>
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">Reversé Citoyens (70%)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {formatTnd(stats?.totalCitizenPaidTnd ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl bg-white card-elevated p-4">
          <p className="text-xs text-slate-500">Recettes État / Municipalité (25%)</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
            {formatTnd(stats?.totalStateCollectedTnd ?? 0)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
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

        <section
          aria-label="Détail et décision d'autorité"
          className="lg:col-span-7 bg-white card-elevated rounded-3xl p-5 lg:p-6 space-y-5"
        >
          {!selectedReport ? (
            <p className="text-sm text-slate-500">Aucun signalement sélectionné.</p>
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch">
                <div className="rounded-2xl overflow-hidden bg-[#0F172A] min-h-[220px] max-h-[280px]">
                  <img
                    src={selectedReport.evidenceImage}
                    alt={`Preuve ${selectedReport.id}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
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
                        Citoyen : CIN •••• {selectedCitizenSummary?.cinLast4 ?? '----'}
                      </span>
                      <span className="font-mono font-bold text-[#059669] tabular-nums">
                        Trust {selectedCitizenSummary?.trustScore ?? 0}/100
                      </span>
                    </div>
                  </div>
                </div>
              </div>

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
                      disabled={busyAction}
                      onClick={handleValidateClick}
                      className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
                    >
                      <CheckCircle2 size={18} aria-hidden="true" />
                      <span>
                        Valider l’infraction (Créditer {formatTnd(previewSplit.citizenShareTnd)})
                      </span>
                    </button>
                  </div>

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
                        disabled={busyAction}
                        onClick={handleRejectClick}
                        className="min-h-[44px] px-4 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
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
