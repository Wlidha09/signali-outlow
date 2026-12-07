import { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  Layers,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  ANDROID_APK_ARTIFACTS,
  COLOR_TOKENS,
  DIRECT_CODE_HOME_SNIPPET,
  DIRECT_CODE_REPORT_SNIPPET,
  DIRECT_WIREFRAMES,
  UX_JOURNEY_SPECS,
} from '../../data/uxSpecifications';
import type { AppSection, DesktopSpecTab } from '../../types/signali';

interface UxWorkbenchProps {
  onNavigateSection: (section: AppSection) => void;
  onResetDemo: () => void;
}

export function UxWorkbench({ onNavigateSection, onResetDemo }: UxWorkbenchProps) {
  const [activeTab, setActiveTab] = useState<DesktopSpecTab>('design_system');
  const [codeFlavor, setCodeFlavor] = useState<'home' | 'report' | 'wireframe'>('home');
  const [apkArtifactId, setApkArtifactId] = useState<string>(ANDROID_APK_ARTIFACTS[0].id);
  const [copied, setCopied] = useState(false);

  const activeSnippet =
    codeFlavor === 'home'
      ? DIRECT_CODE_HOME_SNIPPET
      : codeFlavor === 'report'
      ? DIRECT_CODE_REPORT_SNIPPET
      : DIRECT_WIREFRAMES;

  const activeApkArtifact =
    ANDROID_APK_ARTIFACTS.find((a) => a.id === apkArtifactId) ?? ANDROID_APK_ARTIFACTS[0];

  const handleCopyText = (text: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadArtifact = (fileName: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl lg:text-2xl font-extrabold tracking-tight text-[#0F172A]">
            Système de Design &amp; Spécifications UX/UI — Signali
          </h1>
          <p className="text-sm text-slate-600">
            Présentation directe plein cadre · Palette Émeraude Civique &amp; Bleu Ardoise · Règles 70% / 25% / 5%
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex flex-wrap items-center gap-1 p-1 bg-white card-elevated rounded-xl"
            role="tablist"
            aria-label="Onglets du système de design"
          >
            {(
              [
                { id: 'design_system', label: 'Système de Design' },
                { id: 'parcours_ux', label: 'Parcours UX (5 écrans)' },
                { id: 'code_wireframes', label: 'Code UI & Wireframes' },
                { id: 'android_apk', label: 'Build APK Android' },
              ] as Array<{ id: DesktopSpecTab; label: string }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#0F172A] text-white'
                      : 'text-slate-600 hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onResetDemo}
            className="min-h-[40px] px-3.5 rounded-xl bg-white card-elevated hover:bg-slate-50 text-xs font-semibold text-[#0F172A] flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw size={14} aria-hidden="true" />
            <span>Réinitialiser la démo</span>
          </button>
        </div>
      </div>

      {/* TAB 1: DESIGN SYSTEM */}
      {activeTab === 'design_system' && (
        <div className="space-y-6">
          <section className="rounded-3xl bg-white card-elevated p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0F172A]">
              Palette de Couleurs (60% Toile Neutre / 30% Surfaces / 10% Accent)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {COLOR_TOKENS.map((token) => (
                <div
                  key={token.token}
                  className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-4 flex items-start gap-3.5"
                >
                  <div
                    className="w-12 h-12 shrink-0 rounded-xl border border-slate-200"
                    style={{ backgroundColor: token.hex }}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#0F172A]">{token.name}</p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {token.hex} · {token.contrast}
                    </p>
                    <p className="text-xs text-slate-600 mt-1 leading-snug">{token.usage}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-3xl bg-white card-elevated p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Layers size={18} className="text-[#0F172A]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#0F172A]">
                  Typographie &amp; Hiérarchie Financière
                </h2>
              </div>

              <div className="space-y-3 text-sm">
                <div className="flex items-baseline justify-between border-b border-slate-100 pb-2.5">
                  <span className="font-mono text-3xl font-bold text-[#059669] tabular-nums">
                    42.00 TND
                  </span>
                  <span className="font-mono text-xs text-slate-500">
                    JetBrains Mono · tabular-nums
                  </span>
                </div>
                <div className="flex items-baseline justify-between border-b border-slate-100 pb-2.5">
                  <span className="font-display text-xl font-extrabold text-[#0F172A]">
                    Titre Principal d’Écran
                  </span>
                  <span className="font-mono text-xs text-slate-500">Outfit 20–24px Bold</span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-slate-700">Corps d’interface &amp; formulaires</span>
                  <span className="font-mono text-xs text-slate-500">Manrope 14–16px · 1.5</span>
                </div>
              </div>
            </section>

            <section className="rounded-3xl bg-white card-elevated p-6 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} className="text-[#059669]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#0F172A]">
                  Grilles, Cartes, Boutons &amp; Badges de Statut
                </h2>
              </div>

              <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed">
                <li>
                  <strong className="text-[#0F172A]">Grille plein cadre 12 colonnes :</strong> Conteneur max 1380px, espacement 24px, zéro cadre factice autour de l’interface.
                </li>
                <li>
                  <strong className="text-[#0F172A]">Cartes &amp; Élévation :</strong> Coins arrondis 24px avec ombre douce calibrée ou bordure fine 1px, sans empilement de bordures doubles.
                </li>
                <li>
                  <strong className="text-[#0F172A]">Boutons &amp; Cibles Tactiles :</strong> Hauteur minimale 44px–48px, libellé sur une ligne, action principale en Émeraude #059669.
                </li>
                <li>
                  <strong className="text-[#0F172A]">Badges de Statut (Double Encodage) :</strong> Validé (Émeraude + icône coche), En attente (Ambre + horloge), Rejeté (Rubis + croix).
                </li>
              </ul>
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: UX JOURNEY & DIRECT SCREEN ACCESS */}
      {activeTab === 'parcours_ux' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {UX_JOURNEY_SPECS.map((node) => (
            <section
              key={node.section}
              className="rounded-3xl bg-white card-elevated p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <span className="font-mono text-xs font-bold text-[#059669]">
                  {node.indexLabel}
                </span>
                <h2 className="text-lg font-bold text-[#0F172A]">{node.title}</h2>
                <p className="text-xs text-slate-600 leading-relaxed">{node.purpose}</p>
                <p className="text-xs font-medium text-[#1E293B] bg-[#F8FAFC] rounded-xl p-3">
                  {node.layoutNotes}
                </p>

                <ul className="space-y-1.5 pt-1 text-xs text-slate-600">
                  {node.keyElements.map((el) => (
                    <li key={el} className="flex items-start gap-2">
                      <span className="text-[#059669] font-bold" aria-hidden="true">
                        ·
                      </span>
                      <span>{el}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                onClick={() => onNavigateSection(node.section)}
                className="min-h-[44px] w-full rounded-xl bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <span>Ouvrir cet écran en plein cadre</span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </section>
          ))}
        </div>
      )}

      {/* TAB 3: CLEAN CODE & TEXT WIREFRAMES */}
      {activeTab === 'code_wireframes' && (
        <section className="rounded-3xl bg-white card-elevated p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F1F5F9] rounded-xl">
              <button
                type="button"
                onClick={() => setCodeFlavor('home')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${
                  codeFlavor === 'home' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Code UI : Accueil &amp; Wallet + Retraits
              </button>
              <button
                type="button"
                onClick={() => setCodeFlavor('report')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${
                  codeFlavor === 'report' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Code UI : Caméra Directe &amp; OCR
              </button>
              <button
                type="button"
                onClick={() => setCodeFlavor('wireframe')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${
                  codeFlavor === 'wireframe' ? 'bg-white text-[#0F172A] shadow-xs' : 'text-slate-600'
                }`}
              >
                Wireframes Textuels Complets
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleCopyText(activeSnippet)}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 hover:border-slate-400 text-xs font-semibold text-[#0F172A] flex items-center gap-1.5"
            >
              {copied ? <Check size={14} className="text-[#059669]" /> : <Copy size={14} />}
              <span>{copied ? 'Copié' : 'Copier'}</span>
            </button>
          </div>

          <pre className="rounded-2xl bg-[#0F172A] text-slate-100 p-5 text-xs font-mono leading-relaxed overflow-x-auto max-h-[540px]">
            <code>{activeSnippet}</code>
          </pre>
        </section>
      )}

      {/* TAB 4: ANDROID APK BUILD & FLUTTER PROJECT */}
      {activeTab === 'android_apk' && (
        <div className="space-y-6">
          <section className="rounded-3xl bg-white card-elevated p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Terminal size={18} className="text-[#059669]" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#0F172A]">
                    Projet Mobile Flutter &amp; Compilation Android (.apk)
                  </h2>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Le dossier complet du projet Flutter Android (caméra directe, GPS, OCR ML Kit, KYC, Wallet et API 70/5/25) ainsi que le pipeline GitHub Actions sont prêts à être compilés en APK.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#059669]">
                tn.signali.app · minSdk 23 / targetSdk 34
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-4 space-y-1">
                <p className="font-bold text-[#0F172A]">1. Prérequis &amp; Clé Release</p>
                <p className="text-slate-600 leading-relaxed">
                  Flutter 3.24+, Java 17 et Android SDK 34. Générez votre keystore .jks via keytool ou utilisez le mode debug pour tester sans clé.
                </p>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-4 space-y-1">
                <p className="font-bold text-[#0F172A]">2. Variables &amp; Permissions</p>
                <p className="text-slate-600 leading-relaxed">
                  Injectez API_BASE_URL avec --dart-define. AndroidManifest déclare uniquement CAMERA, ACCESS_FINE_LOCATION et INTERNET (zéro accès galerie).
                </p>
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-4 space-y-1">
                <p className="font-bold text-[#0F172A]">3. Build Local ou GitHub CI</p>
                <p className="text-slate-600 leading-relaxed">
                  Exécutez flutter build apk --release ou lancez le workflow GitHub Actions pour télécharger app-release.apk.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-3xl bg-white card-elevated p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F1F5F9] rounded-xl">
                {ANDROID_APK_ARTIFACTS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setApkArtifactId(item.id)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      apkArtifactId === item.id
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-slate-600 hover:text-[#0F172A]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadArtifact(activeApkArtifact.fileName, activeApkArtifact.content)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download size={14} aria-hidden="true" />
                  <span>Télécharger</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyText(activeApkArtifact.content)}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 hover:border-slate-400 text-xs font-semibold text-[#0F172A] flex items-center gap-1.5"
                >
                  {copied ? <Check size={14} className="text-[#059669]" /> : <Copy size={14} />}
                  <span>{copied ? 'Copié' : 'Copier'}</span>
                </button>
              </div>
            </div>

            <p className="text-xs text-slate-600">{activeApkArtifact.summary}</p>

            <pre className="rounded-2xl bg-[#0F172A] text-slate-100 p-5 text-xs font-mono leading-relaxed overflow-x-auto max-h-[540px]">
              <code>{activeApkArtifact.content}</code>
            </pre>
          </section>
        </div>
      )}
    </div>
  );
}
