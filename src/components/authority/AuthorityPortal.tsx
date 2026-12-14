import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Car,
  CheckCircle2,
  ChevronLeft,
  Clock,
  CreditCard,
  HardHat,
  Lock,
  LogOut,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  type AuthorityStats,
  firestoreRepository,
} from '../../services/firestoreRepository';
import type { CitizenReport, ReportComment, ReportStatus } from '../../types/signali';
import {
  ADMIN_AUTHORITY_EMAIL,
  signInAuthorityWithGoogle,
  signOutFirebaseWeb,
} from '../../utils/firebaseClient';
import {
  CATEGORY_CATALOG,
  calculateFineDistribution,
  formatTnd,
  requiresLicensePlate,
} from '../../utils/signaliLogic';

interface AuthorityPortalProps {
  adminToken: string | null;
  adminEmail?: string | null;
  onAdminAuthenticated: (uid: string) => void;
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
  adminEmail,
  onAdminAuthenticated,
  onDataMutated,
  onBackToCitizen,
}: AuthorityPortalProps) {
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [reports, setReports] = useState<Array<CitizenReport & { citizenId?: string }>>([]);
  const [citizenSummaries, setCitizenSummaries] = useState<
    Record<
      string,
      {
        id: string;
        cinLast4: string;
        trustScore: number;
        fullName?: string;
        cinRectoUrl?: string;
        cinVersoUrl?: string;
      }
    >
  >({});
  const [stats, setStats] = useState<AuthorityStats | null>(null);
  const [filter, setFilter] = useState<AuthorityFilter>('en_attente');
  const [selectedId, setSelectedId] = useState<string>('');
  const [comments, setComments] = useState<ReportComment[]>([]);
  const [commentInput, setCommentInput] = useState('');
  const [fineInput, setFineInput] = useState<string>('100');
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const loadAuthorityData = useCallback(async () => {
    try {
      const res = await firestoreRepository.loadAuthorityQueue();
      setReports(res.reports);
      setCitizenSummaries(res.citizenSummaries);
      setStats(res.stats);
      setSelectedId((prev) => {
        if (prev && res.reports.some((r) => r.id === prev)) return prev;
        return res.reports.find((r) => r.status === 'en_attente')?.id ?? res.reports[0]?.id ?? '';
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erreur de chargement Firestore.');
    }
  }, []);

  useEffect(() => {
    if (adminToken) {
      void loadAuthorityData();
    }
  }, [adminToken, loadAuthorityData]);

  const filteredReports =
    filter === 'all' ? reports : reports.filter((r) => r.status === filter);
  const selectedReport =
    reports.find((r) => r.id === selectedId) ?? filteredReports[0] ?? reports[0];

  useEffect(() => {
    if (!adminToken || !selectedReport) {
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
  }, [adminToken, selectedReport]);

  const handleGoogleAdminLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const user = await signInAuthorityWithGoogle();
      if (user.email?.toLowerCase() !== ADMIN_AUTHORITY_EMAIL.toLowerCase()) {
        await signOutFirebaseWeb();
        setAuthError(
          `Compte Google non autorisé (${user.email ?? 'inconnu'}). Connectez-vous avec le compte administrateur ${ADMIN_AUTHORITY_EMAIL}.`
        );
        return;
      }
      onAdminAuthenticated(user.uid);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentification Google refusée.');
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
            <h1 className="text-lg font-extrabold">Accès Espace Autorités &amp; Modération</h1>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed">
            Connectez-vous avec votre compte Google administrateur autorisé pour instruire les signalements Cloud Firestore et gérer la purge des données de test (Firestore + Firebase Storage).
          </p>

          {authError && (
            <p role="alert" className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
              {authError}
            </p>
          )}

          <button
            type="button"
            disabled={authLoading}
            onClick={handleGoogleAdminLogin}
            className="w-full min-h-[48px] rounded-xl bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-60 text-white font-bold text-sm"
          >
            {authLoading ? 'Connexion Google en cours...' : 'Se connecter avec Google Autorité'}
          </button>

          {onBackToCitizen && (
            <button
              type="button"
              onClick={onBackToCitizen}
              className="w-full min-h-[42px] rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:text-[#0F172A]"
            >
              Retour à l’accueil citoyen
            </button>
          )}
        </div>
      </div>
    );
  }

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
      const res = await firestoreRepository.validateAuthorityReport(selectedReport.id, parsedFine);
      await loadAuthorityData();
      onDataMutated();
      setFeedbackBanner(
        `Dossier ${selectedReport.id} validé dans Firestore · +${res.citizenCreditTnd.toFixed(
          2
        )} TND crédités au citoyen (70%)`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erreur de validation Firestore.');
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
      await firestoreRepository.rejectAuthorityReport(selectedReport.id, rejectionReason);
      setRejectionReason('');
      await loadAuthorityData();
      onDataMutated();
      setFeedbackBanner(`Dossier ${selectedReport.id} rejeté dans Firestore avec motif enregistré.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erreur lors du rejet Firestore.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddAuthorityComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReport || !commentInput.trim()) return;
    setBusyAction(true);
    try {
      const added = await firestoreRepository.addReportComment({
        reportId: selectedReport.id,
        authorRole: 'authority',
        authorLabel: adminEmail || 'Autorité municipale',
        body: commentInput.trim(),
      });
      setComments((prev) => [...prev, added]);
      setCommentInput('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Impossible d’ajouter le commentaire.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePurgeTestData = async () => {
    setBusyAction(true);
    setActionError(null);
    try {
      const res = await firestoreRepository.resetAllFirestoreAndStorageTestData();
      setReports([]);
      setCitizenSummaries({});
      setSelectedId('');
      setComments([]);
      setStats({
        totalUsers: 0,
        totalReports: 0,
        pendingReports: 0,
        validatedReports: 0,
        rejectedReports: 0,
        totalWithdrawals: 0,
        totalCitizenPaidTnd: 0,
        totalStateCollectedTnd: 0,
      });
      setConfirmResetOpen(false);
      onDataMutated();
      setFeedbackBanner(
        `Purge Firestore & Storage effectuée (${res.clearedReports} signalements, ${res.clearedComments} commentaires, ${res.clearedUsers} profils, ${res.clearedWithdrawals} retraits, ${res.clearedStorageFiles} fichiers Storage supprimés). Compteurs à zéro.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erreur lors de la purge Firestore/Storage.');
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
              Instruction Cloud Firestore &amp; Firebase Storage · Répartition 70% Citoyen / 25% État / 5% Signali
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-[#059669]">
            <ShieldCheck size={16} aria-hidden="true" />
            <span>{adminEmail || 'Admin connecté'}</span>
          </div>

          <button
            type="button"
            onClick={() => setConfirmResetOpen((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl bg-white border border-red-200 hover:bg-red-50 text-xs font-bold text-[#DC2626]"
          >
            Purger Firestore &amp; Storage
          </button>

          <button
            type="button"
            onClick={() => void signOutFirebaseWeb()}
            className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#0F172A] flex items-center gap-1.5"
          >
            <LogOut size={14} aria-hidden="true" />
            <span>Déconnexion</span>
          </button>
        </div>
      </div>

      {confirmResetOpen && (
        <div className="rounded-2xl bg-red-50 border border-red-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-[#DC2626]">
            Confirmer la purge complète Cloud Firestore (users, reports, comments, withdrawals, verrous CIN/téléphone) et Firebase Storage (cin_documents/, reports/) ? Les comptes administrateurs sont conservés.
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
                      alt={`Preuve ${selectedReport.id}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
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
                        {selectedCitizenSummary?.fullName
                          ? `${selectedCitizenSummary.fullName} · `
                          : ''}
                        CIN •••• {selectedCitizenSummary?.cinLast4 ?? '----'}
                      </span>
                      <span className="font-mono font-bold text-[#059669] tabular-nums">
                        Trust {selectedCitizenSummary?.trustScore ?? 0}/100
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {(selectedCitizenSummary?.cinRectoUrl || selectedCitizenSummary?.cinVersoUrl) && (
                <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                    <CreditCard size={14} className="text-[#059669]" aria-hidden="true" />
                    <span>Vérification CIN citoyen (Firebase Storage)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {selectedCitizenSummary.cinRectoUrl && (
                      <a
                        href={selectedCitizenSummary.cinRectoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl overflow-hidden border border-slate-200 bg-white block"
                      >
                        <img
                          src={selectedCitizenSummary.cinRectoUrl}
                          alt="CIN Recto"
                          referrerPolicy="no-referrer"
                          className="w-full h-24 object-cover"
                        />
                        <p className="px-2 py-1 text-[11px] font-semibold text-slate-600">CIN Recto</p>
                      </a>
                    )}
                    {selectedCitizenSummary.cinVersoUrl && (
                      <a
                        href={selectedCitizenSummary.cinVersoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-xl overflow-hidden border border-slate-200 bg-white block"
                      >
                        <img
                          src={selectedCitizenSummary.cinVersoUrl}
                          alt="CIN Verso"
                          referrerPolicy="no-referrer"
                          className="w-full h-24 object-cover"
                        />
                        <p className="px-2 py-1 text-[11px] font-semibold text-slate-600">CIN Verso</p>
                      </a>
                    )}
                  </div>
                </div>
              )}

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

              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-4 space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                  <MessageSquare size={14} className="text-[#059669]" aria-hidden="true" />
                  <span>Journal des commentaires ({comments.length})</span>
                </div>

                {comments.length > 0 ? (
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto text-xs">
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
                  <p className="text-xs text-slate-500">Aucun commentaire enregistré.</p>
                )}

                <form onSubmit={handleAddAuthorityComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder="Ajouter une note d’instruction..."
                    className="flex-1 h-9 px-3 rounded-lg bg-white border border-slate-300 text-xs text-[#0F172A] focus:outline-none focus:border-[#059669]"
                  />
                  <button
                    type="submit"
                    disabled={busyAction || !commentInput.trim()}
                    className="min-h-[36px] px-3.5 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Send size={13} aria-hidden="true" />
                    <span>Publier</span>
                  </button>
                </form>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
