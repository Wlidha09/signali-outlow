import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ShieldCheck } from 'lucide-react';
import { AuthorityPortal } from './components/authority/AuthorityPortal';
import { AccueilWalletScreen } from './components/screens/AccueilWalletScreen';
import { KycAuthScreen } from './components/screens/KycAuthScreen';
import { PortefeuilleScreen } from './components/screens/PortefeuilleScreen';
import { SignalerFlowScreen } from './components/screens/SignalerFlowScreen';
import { UxWorkbench } from './components/specs/UxWorkbench';
import { firestoreRepository } from './services/firestoreRepository';
import type {
  AppSection,
  CitizenReport,
  CitizenUser,
  InfractionCategory,
  ReportStep,
  WithdrawalRecord,
} from './types/signali';
import {
  ADMIN_AUTHORITY_EMAIL,
  getFirebaseWebAuth,
  signOutFirebaseWeb,
  testFirestoreConnection,
} from './utils/firebaseClient';

export default function App() {
  const [section, setSection] = useState<AppSection>('accueil');
  const [reportStep, setReportStep] = useState<ReportStep>('category');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [citizenToken, setCitizenToken] = useState<string | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [user, setUser] = useState<CitizenUser | null>(null);
  const [balanceTnd, setBalanceTnd] = useState<number>(0);
  const [reports, setReports] = useState<CitizenReport[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRecord[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<InfractionCategory>('circulation');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    document.body.dataset.section = section;
  }, [section]);

  useEffect(() => {
    void testFirestoreConnection();
  }, []);

  const refreshCitizenSession = useCallback(async (uid: string | null) => {
    if (!uid) {
      setUser(null);
      setBalanceTnd(0);
      setReports([]);
      setWithdrawals([]);
      return;
    }
    try {
      const data = await firestoreRepository.loadCitizenSession(uid);
      if (data.user) {
        setCitizenToken(uid);
        setUser(data.user);
        setBalanceTnd(data.balanceTnd);
        setReports(data.reports);
        setWithdrawals(data.withdrawals);
      } else {
        setUser(null);
        setBalanceTnd(0);
        setReports([]);
        setWithdrawals([]);
      }
    } catch {
      // Garde l'état courant propre si hors-ligne ou en cours d'inscription étape 3
    }
  }, []);

  useEffect(() => {
    const auth = getFirebaseWebAuth();
    const unsubscribe = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthReady(true);

      if (!fbUser) {
        setCitizenToken(null);
        setAdminToken(null);
        setUser(null);
        setBalanceTnd(0);
        setReports([]);
        setWithdrawals([]);
        return;
      }

      const isAdminEmail =
        fbUser.email?.toLowerCase() === ADMIN_AUTHORITY_EMAIL.toLowerCase() &&
        fbUser.emailVerified;

      if (isAdminEmail) {
        setAdminToken(fbUser.uid);
      } else {
        setAdminToken(null);
      }

      void refreshCitizenSession(fbUser.uid);
    });

    return () => unsubscribe();
  }, [refreshCitizenSession]);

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
    showToast(`Signalement ${newReport.id} enregistré dans Firestore · Statut : En attente`);
  };

  const handleWithdrawalSuccess = (newBalanceTnd: number, record: WithdrawalRecord) => {
    setBalanceTnd(newBalanceTnd);
    setWithdrawals((prev) => [record, ...prev]);
    showToast(`Retrait de ${record.amountTnd.toFixed(2)} TND vers ${record.channel} initié`);
  };

  const handleCompleteKyc = (payload: {
    token: string;
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }) => {
    setCitizenToken(payload.token);
    setUser(payload.user);
    setBalanceTnd(payload.balanceTnd);
    setReports(payload.reports);
    setWithdrawals(payload.withdrawals);
    setSection('accueil');
    showToast(
      `Session Firestore activée · CIN •••• ${payload.user.cin.slice(-4)} (${payload.user.payoutChannel})`
    );
  };

  const handleCitizenSignOut = () => {
    setCitizenToken(null);
    setAdminToken(null);
    setUser(null);
    setBalanceTnd(0);
    setReports([]);
    setWithdrawals([]);
    void signOutFirebaseWeb();
    showToast('Vous êtes déconnecté de votre compte Signali');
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
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-[1380px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-4 lg:gap-8">
          <a
            href="#accueil"
            onClick={(e) => {
              e.preventDefault();
              navigateToSection('accueil');
            }}
            className="font-display text-xl font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 flex items-center gap-2.5"
          >
            <img
              src="/favicon-32x32.png"
              alt=""
              width={26}
              height={26}
              className="rounded-lg"
            />
            <span>Signali</span>
          </a>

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
              <span>{user ? 'Profil KYC' : 'Connexion / KYC'}</span>
            </button>
          </div>
        </div>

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

      <main className="flex-1">
        {!authReady && (
          <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 pt-4">
            <p className="text-xs text-slate-500">Synchronisation de la session Firebase...</p>
          </div>
        )}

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
            citizenToken={user?.uid ?? citizenToken}
            citizenAuthorLabel={user?.fullName || (user?.cin ? `CIN •••• ${user.cin.slice(-4)}` : 'Citoyen')}
            onChangeStep={setReportStep}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            onSubmitReport={handleSubmitReport}
            onCancelToHome={() => navigateToSection('accueil')}
            onOpenKyc={() => navigateToSection('kyc')}
          />
        )}

        {section === 'portefeuille' && (
          <PortefeuilleScreen
            user={user}
            citizenToken={user?.uid ?? citizenToken}
            balanceTnd={balanceTnd}
            withdrawals={withdrawals}
            onWithdrawalSuccess={handleWithdrawalSuccess}
            onOpenKyc={() => navigateToSection('kyc')}
          />
        )}

        {section === 'kyc' && (
          <KycAuthScreen
            initialUser={user}
            onCompleteAuth={handleCompleteKyc}
            onSignOut={handleCitizenSignOut}
            onBackToHome={() => navigateToSection('accueil')}
          />
        )}

        {section === 'autorites' && (
          <AuthorityPortal
            adminToken={adminToken}
            adminEmail={firebaseUser?.email ?? null}
            onAdminAuthenticated={(uid) => setAdminToken(uid)}
            onDataMutated={() => refreshCitizenSession(user?.uid ?? citizenToken)}
            onBackToCitizen={() => navigateToSection('accueil')}
          />
        )}

        {section === 'design_system' && (
          <UxWorkbench onNavigateSection={navigateToSection} />
        )}
      </main>
    </div>
  );
}
