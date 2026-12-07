import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { AuthorityPortal } from './components/authority/AuthorityPortal';
import { AccueilWalletScreen } from './components/screens/AccueilWalletScreen';
import { KycAuthScreen } from './components/screens/KycAuthScreen';
import { PortefeuilleScreen } from './components/screens/PortefeuilleScreen';
import { SignalerFlowScreen } from './components/screens/SignalerFlowScreen';
import { UxWorkbench } from './components/specs/UxWorkbench';
import {
  INITIAL_BALANCE_TND,
  INITIAL_CITIZEN,
  INITIAL_REPORTS,
  INITIAL_WITHDRAWALS,
} from './data/seedData';
import type {
  AppSection,
  CitizenReport,
  CitizenUser,
  InfractionCategory,
  PayoutChannel,
  ReportStep,
  WithdrawalRecord,
} from './types/signali';
import {
  applyWithdrawalTransaction,
  rejectReportByAuthority,
  validateReportByAuthority,
} from './utils/signaliLogic';

export default function App() {
  const [section, setSection] = useState<AppSection>('accueil');
  const [reportStep, setReportStep] = useState<ReportStep>('category');
  const [user, setUser] = useState<CitizenUser>(INITIAL_CITIZEN);
  const [balanceTnd, setBalanceTnd] = useState<number>(INITIAL_BALANCE_TND);
  const [reports, setReports] = useState<CitizenReport[]>(INITIAL_REPORTS);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>(INITIAL_WITHDRAWALS);
  const [selectedCategory, setSelectedCategory] = useState<InfractionCategory>('circulation');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    document.body.dataset.section = section;
  }, [section]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const navigateToSection = (target: AppSection) => {
    setToastMessage(null);
    if (target === 'signaler') {
      setReportStep('category');
    }
    setSection(target);
  };

  const handleSubmitReport = (newReport: CitizenReport) => {
    setReports((prev) => [newReport, ...prev]);
    setReportStep('category');
    setSection('accueil');
    showToast(`Signalement ${newReport.id} enregistré · Statut : En attente`);
  };

  const handleConfirmWithdrawal = (
    amountTnd: number,
    channel: PayoutChannel,
    destination: string
  ) => {
    const { newBalanceTnd, record } = applyWithdrawalTransaction(
      balanceTnd,
      amountTnd,
      channel,
      destination,
      'Aujourd’hui · 14:25'
    );
    setBalanceTnd(newBalanceTnd);
    setWithdrawals((prev) => [record, ...prev]);
    showToast(`Retrait de ${amountTnd.toFixed(2)} TND vers ${channel} initié`);
  };

  const handleChangePayoutChannel = (channel: PayoutChannel) => {
    setUser((prev) => ({
      ...prev,
      payoutChannel: channel,
      payoutDestination: channel === 'RIB' ? '08001234567890128841' : prev.phone,
    }));
  };

  const handleCompleteKyc = (updatedUser: CitizenUser) => {
    setUser(updatedUser);
    setSection('accueil');
    showToast(`Identité CIN vérifiée · Canal ${updatedUser.payoutChannel} configuré`);
  };

  const handleAuthorityValidate = (reportId: string, approvedFineTnd: number) => {
    const target = reports.find((r) => r.id === reportId);
    if (!target || target.status !== 'en_attente') return;

    const { updatedReport, citizenCreditTnd, trustScoreDelta } = validateReportByAuthority(
      target,
      approvedFineTnd
    );
    setReports((prev) => prev.map((r) => (r.id === reportId ? updatedReport : r)));
    setBalanceTnd((prev) => Math.round((prev + citizenCreditTnd) * 100) / 100);
    setUser((prev) => ({
      ...prev,
      trustScore: Math.min(100, prev.trustScore + trustScoreDelta),
    }));
  };

  const handleAuthorityReject = (reportId: string, reason: string) => {
    const target = reports.find((r) => r.id === reportId);
    if (!target || target.status !== 'en_attente') return;

    const res = rejectReportByAuthority(target, reason);
    if (!res.valid || !res.updatedReport) return;
    setReports((prev) => prev.map((r) => (r.id === reportId ? res.updatedReport! : r)));
  };

  const handleResetDemo = () => {
    setUser(INITIAL_CITIZEN);
    setBalanceTnd(INITIAL_BALANCE_TND);
    setReports(INITIAL_REPORTS);
    setWithdrawals(INITIAL_WITHDRAWALS);
    setSelectedCategory('circulation');
    setReportStep('category');
    setSection('accueil');
    showToast('Données de démonstration réinitialisées');
  };

  const navItems: Array<{ id: AppSection; label: string }> = [
    { id: 'accueil', label: 'Accueil' },
    { id: 'signaler', label: 'Signaler' },
    { id: 'portefeuille', label: 'Portefeuille' },
    { id: 'autorites', label: 'Autorités' },
    { id: 'design_system', label: 'Design System' },
  ];

  return (
    <div className="min-h-screen bg-[#F1F5F9] text-[#0F172A] flex flex-col">
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-[1380px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-4 lg:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#accueil"
            onClick={(e) => {
              e.preventDefault();
              navigateToSection('accueil');
            }}
            className="font-display text-xl font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            Signali
          </a>

          {/* Zone 2: 5 Single-line Nav Links */}
          <nav
            aria-label="Navigation principale Signali"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            {navItems.map((link) => {
              const active = section === link.id;
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => navigateToSection(link.id)}
                  className={`py-1.5 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'border-[#059669] text-[#0F172A] font-semibold'
                      : 'border-transparent hover:text-[#0F172A]'
                  }`}
                >
                  {link.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => navigateToSection('kyc')}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                section === 'kyc'
                  ? 'bg-[#059669] text-white'
                  : 'bg-[#0F172A] hover:bg-[#1E293B] text-white'
              }`}
            >
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Vérification KYC</span>
            </button>
          </div>
        </div>

        {/* Compact Mobile Nav Strip (only on <768px viewports, zero phone bezel) */}
        <nav
          aria-label="Navigation rapide mobile"
          className="md:hidden border-t border-slate-100 px-3 py-1.5 flex flex-wrap items-center gap-1"
        >
          {navItems.map((link) => {
            const active = section === link.id;
            return (
              <button
                key={link.id}
                type="button"
                onClick={() => navigateToSection(link.id)}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#0F172A] text-white'
                    : 'text-slate-600 hover:text-[#0F172A]'
                }`}
              >
                {link.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Global Feedback Banner */}
      {toastMessage && (
        <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 pt-4">
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-[#0F172A] text-white px-4 py-3 text-sm font-semibold border border-emerald-500/40"
          >
            {toastMessage}
          </div>
        </div>
      )}

      {/* Full-Frame Active Screen */}
      <main className="flex-1">
        {section === 'accueil' && (
          <AccueilWalletScreen
            user={user}
            balanceTnd={balanceTnd}
            reports={reports}
            withdrawals={withdrawals}
            onStartReport={() => navigateToSection('signaler')}
            onOpenWallet={() => navigateToSection('portefeuille')}
            onOpenKyc={() => navigateToSection('kyc')}
          />
        )}

        {section === 'signaler' && (
          <SignalerFlowScreen
            step={reportStep}
            onChangeStep={setReportStep}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onSubmitReport={handleSubmitReport}
            onCancelToHome={() => navigateToSection('accueil')}
          />
        )}

        {section === 'portefeuille' && (
          <PortefeuilleScreen
            user={user}
            balanceTnd={balanceTnd}
            withdrawals={withdrawals}
            onConfirmWithdrawal={handleConfirmWithdrawal}
            onChangePayoutChannel={handleChangePayoutChannel}
          />
        )}

        {section === 'kyc' && (
          <KycAuthScreen
            initialUser={user}
            onCompleteAuth={handleCompleteKyc}
            onBackToHome={() => navigateToSection('accueil')}
          />
        )}

        {section === 'autorites' && (
          <AuthorityPortal
            reports={reports}
            citizen={user}
            onValidateReport={handleAuthorityValidate}
            onRejectReport={handleAuthorityReject}
            onBackToCitizen={() => navigateToSection('accueil')}
          />
        )}

        {section === 'design_system' && (
          <UxWorkbench
            onNavigateSection={navigateToSection}
            onResetDemo={handleResetDemo}
          />
        )}
      </main>
    </div>
  );
}
