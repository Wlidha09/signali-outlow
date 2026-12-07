import { useState } from 'react';
import {
  Camera,
  Car,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  HardHat,
  MapPin,
  RotateCcw,
  ScanLine,
  Send,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { CitizenReport, InfractionCategory, ReportStep } from '../../types/signali';
import {
  CATEGORY_CATALOG,
  calculateFineDistribution,
  createSubmittedReport,
  formatTnd,
  requiresLicensePlate,
  validateTunisianPlate,
} from '../../utils/signaliLogic';

interface SignalerFlowScreenProps {
  step: ReportStep;
  onChangeStep: (step: ReportStep) => void;
  selectedCategory: InfractionCategory;
  onSelectCategory: (category: InfractionCategory) => void;
  onSubmitReport: (report: CitizenReport) => void;
  onCancelToHome: () => void;
}

export function SignalerFlowScreen({
  step,
  onChangeStep,
  selectedCategory,
  onSelectCategory,
  onSubmitReport,
  onCancelToHome,
}: SignalerFlowScreenProps) {
  const [selectedSubCategory, setSelectedSubCategory] = useState<string>(
    CATEGORY_CATALOG[selectedCategory].subCategories[0]
  );
  const [captured, setCaptured] = useState(false);
  const [flashActive, setFlashActive] = useState(false);
  const [ocrScanning, setOcrScanning] = useState(false);
  const [licensePlate, setLicensePlate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const meta = CATEGORY_CATALOG[selectedCategory];
  const needsPlate = requiresLicensePlate(selectedCategory);
  const fineSplit = calculateFineDistribution(meta.estimatedFineTnd);

  const handleChooseCategoryAndSub = (cat: InfractionCategory, subCat: string) => {
    onSelectCategory(cat);
    setSelectedSubCategory(subCat);
    setCaptured(false);
    setError(null);
    setLicensePlate('');
    setNote('');
    onChangeStep('camera');
  };

  const handleTriggerOcrScan = () => {
    if (!needsPlate) return;
    setOcrScanning(true);
    setError(null);
    setTimeout(() => {
      setOcrScanning(false);
      setLicensePlate(meta.samplePlate);
    }, 500);
  };

  const handleCapturePhoto = () => {
    setFlashActive(true);
    setError(null);
    setTimeout(() => {
      setFlashActive(false);
      setCaptured(true);
      if (needsPlate && !licensePlate) {
        setLicensePlate(meta.samplePlate);
      }
    }, 140);
  };

  const handleProceedToConfirm = () => {
    if (!captured) {
      setError('Prenez d’abord une photo en direct via la caméra intégrée.');
      return;
    }
    if (needsPlate) {
      const check = validateTunisianPlate(licensePlate);
      if (!check.valid) {
        setError(check.error ?? 'Matricule invalide.');
        return;
      }
    }
    setError(null);
    onChangeStep('confirm');
  };

  const handleFinalSubmit = () => {
    const newReport = createSubmittedReport({
      category: selectedCategory,
      subCategory: selectedSubCategory,
      location: meta.sampleLocation,
      gpsCoords: meta.sampleGps,
      timestamp: 'À l’instant · 14:24',
      licensePlate: needsPlate ? licensePlate : undefined,
      evidenceImage: meta.sampleImage,
    });
    setCaptured(false);
    setLicensePlate('');
    setNote('');
    onSubmitReport(newReport);
  };

  const stepsMeta: Array<{ id: ReportStep; num: string; label: string }> = [
    { id: 'category', num: '01', label: 'Catégorie & sous-catégorie' },
    { id: 'camera', num: '02', label: 'Caméra directe & preuve' },
    { id: 'confirm', num: '03', label: 'Récapitulatif & envoi' },
  ];

  const categories: Array<{
    id: InfractionCategory;
    icon: typeof Car;
    accentClass: string;
  }> = [
    { id: 'circulation', icon: Car, accentClass: 'bg-[#0F172A] text-white' },
    { id: 'proprete', icon: Trash2, accentClass: 'bg-emerald-50 text-[#059669]' },
    { id: 'urbanisme', icon: HardHat, accentClass: 'bg-amber-50 text-[#B45309]' },
  ];

  return (
    <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
      {/* Header + 3-Step Progress Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              if (step === 'camera') onChangeStep('category');
              else if (step === 'confirm') onChangeStep('camera');
              else onCancelToHome();
            }}
            className="min-h-[44px] px-3.5 rounded-xl bg-white card-elevated text-xs font-semibold text-[#0F172A] hover:bg-slate-50 flex items-center gap-1"
          >
            <ChevronLeft size={16} aria-hidden="true" />
            <span>{step === 'category' ? 'Accueil' : 'Étape précédente'}</span>
          </button>

          <div>
            <h1 className="text-xl lg:text-2xl font-extrabold tracking-tight text-[#0F172A]">
              Nouveau Signalement Citoyen
            </h1>
            <p className="text-sm text-slate-600">
              Capture directe certifiée par GPS &amp; horodatage · Zéro import galerie
            </p>
          </div>
        </div>

        <ol className="flex flex-wrap items-center gap-2" aria-label="Étapes du signalement">
          {stepsMeta.map((item) => {
            const active = step === item.id;
            return (
              <li
                key={item.id}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#0F172A] text-white'
                    : 'bg-white text-slate-500 border border-slate-200/80'
                }`}
              >
                <span className="font-mono text-[#34D399]">{item.num}</span>
                <span>{item.label}</span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* ÉTAPE 1 : CATÉGORIES & SOUS-CATÉGORIES */}
      {step === 'category' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          {categories.map(({ id, icon: Icon, accentClass }) => {
            const cat = CATEGORY_CATALOG[id];
            const split = calculateFineDistribution(cat.estimatedFineTnd);
            return (
              <section
                key={id}
                className="rounded-3xl bg-white card-elevated p-6 flex flex-col justify-between gap-5"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className={`w-12 h-12 rounded-2xl flex items-center justify-center ${accentClass}`}
                    >
                      <Icon size={24} aria-hidden="true" />
                    </div>
                    <span className="font-mono text-xs font-bold text-[#059669] tabular-nums">
                      +{split.citizenShareTnd.toFixed(0)} TND est. (70%)
                    </span>
                  </div>

                  <div>
                    <h2 className="text-lg font-bold text-[#0F172A]">{cat.label}</h2>
                    <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                      {cat.description}
                    </p>
                    <p className="mt-2 text-xs font-semibold">
                      {cat.requiresPlate ? (
                        <span className="text-[#0F172A]">Matricule + Scan OCR requis</span>
                      ) : (
                        <span className="text-[#059669]">Sans matricule · Caméra directe</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <p className="text-[11px] font-semibold text-slate-500">
                    Choisissez la sous-catégorie pour ouvrir la caméra :
                  </p>
                  {cat.subCategories.map((sub) => (
                    <button
                      key={sub}
                      type="button"
                      onClick={() => handleChooseCategoryAndSub(id, sub)}
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#F8FAFC] hover:bg-emerald-50/70 border border-slate-200/80 hover:border-[#059669] text-xs font-semibold text-[#0F172A] flex items-center justify-between gap-2 text-left transition-colors"
                    >
                      <span>{sub}</span>
                      <Camera size={15} className="text-[#059669] shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* ÉTAPE 2 : CAMÉRA IN-APP DIRECTE (SANS IMAGE PAR DÉFAUT & ZÉRO GALERIE) */}
      {step === 'camera' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Direct Optical Viewfinder */}
          <section
            aria-label="Viseur caméra intégrée"
            className="lg:col-span-7 rounded-3xl bg-[#0F172A] text-white p-5 space-y-4 shadow-[0_16px_36px_-10px_rgba(15,23,42,0.45)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="inline-flex items-center gap-1.5 text-[#34D399]">
                <MapPin size={14} aria-hidden="true" />
                <span>GPS : {meta.sampleGps}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <Clock size={14} aria-hidden="true" />
                <span>Direct · 14:24 · Caméra seule (aucun import galerie)</span>
              </span>
            </div>

            <div className="relative rounded-2xl overflow-hidden bg-[#1E293B] h-[340px] lg:h-[400px] border border-white/10">
              {captured ? (
                <img
                  src={meta.sampleImage}
                  alt={`Preuve capturée en direct — ${selectedSubCategory}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-[center_60%]"
                />
              ) : (
                <div
                  data-testid="camera-empty-viewfinder"
                  className="w-full h-full bg-gradient-to-b from-[#0F172A] via-[#1E293B] to-[#0F172A] flex flex-col items-center justify-center p-6 text-center"
                >
                  <div className="w-64 h-36 rounded-2xl border-2 border-dashed border-[#10B981]/80 flex flex-col items-center justify-center gap-2 px-4">
                    <Camera size={28} className="text-[#34D399]" aria-hidden="true" />
                    <p className="text-xs font-mono font-semibold text-[#34D399]">
                      Capteur prêt · Aucune image par défaut
                    </p>
                    <p className="text-[11px] text-slate-300">
                      {needsPlate
                        ? 'Cadrez le véhicule et sa plaque avant capture'
                        : `Cadrez la preuve : ${selectedSubCategory}`}
                    </p>
                  </div>
                </div>
              )}

              {ocrScanning && (
                <div className="absolute inset-x-0 top-0 h-1.5 bg-[#10B981] shadow-[0_0_16px_#10B981] animate-bounce" />
              )}

              {flashActive && (
                <div className="absolute inset-0 bg-white z-30 pointer-events-none" />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-300">
                {captured
                  ? 'Photo verrouillée avec métadonnées GPS et horodatage certifiés.'
                  : 'La prise de vue en direct garantit l’authenticité devant les autorités.'}
              </p>

              {!captured ? (
                <button
                  type="button"
                  onClick={handleCapturePhoto}
                  aria-label="Capturer la photo d'infraction"
                  className="min-h-[48px] px-6 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Camera size={18} aria-hidden="true" />
                  <span>Prendre la photo en direct</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setCaptured(false);
                    setError(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-semibold text-xs flex items-center gap-2 whitespace-nowrap"
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>Reprendre la photo</span>
                </button>
              )}
            </div>
          </section>

          {/* Right: Metadata & Conditional OCR Plate Field */}
          <section className="lg:col-span-5 rounded-3xl bg-white card-elevated p-6 space-y-5">
            <div>
              <p className="font-mono text-xs text-[#059669] font-semibold">
                {meta.label}
              </p>
              <h2 className="text-lg font-bold text-[#0F172A] mt-0.5">
                {selectedSubCategory}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Lieu détecté : {meta.sampleLocation}
              </p>
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/70 p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Source média</span>
                <span className="font-semibold text-[#0F172A]">Caméra directe uniquement</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Coordonnées GPS</span>
                <span className="font-mono font-semibold text-[#0F172A]">{meta.sampleGps}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Part citoyenne estimée (70%)</span>
                <span className="font-mono font-bold text-[#059669] tabular-nums">
                  +{formatTnd(fineSplit.citizenShareTnd)}
                </span>
              </div>
            </div>

            {needsPlate ? (
              <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/80 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="plate-ocr-input"
                    className="text-xs font-bold text-[#0F172A]"
                  >
                    Matricule véhicule (obligatoire pour Circulation)
                  </label>
                  <button
                    type="button"
                    onClick={handleTriggerOcrScan}
                    className="text-xs font-bold text-[#059669] hover:text-[#047857] flex items-center gap-1"
                  >
                    <ScanLine size={14} aria-hidden="true" />
                    <span>{ocrScanning ? 'Scan OCR...' : 'Scan OCR'}</span>
                  </button>
                </div>

                <input
                  id="plate-ocr-input"
                  type="text"
                  value={licensePlate}
                  onChange={(e) => {
                    setLicensePlate(e.target.value.toUpperCase());
                    setError(null);
                  }}
                  placeholder="Ex : 123 TUN 4567"
                  className="w-full h-12 px-3.5 rounded-xl bg-white border border-slate-300 font-mono text-base font-bold tracking-wider text-[#0F172A] focus:outline-none focus:border-[#059669]"
                />
              </div>
            ) : (
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 p-3.5 text-xs text-[#059669] font-medium">
                Aucun matricule véhicule requis pour la catégorie {meta.label}.
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5"
              >
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={handleProceedToConfirm}
              className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <span>Continuer vers le récapitulatif</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </section>
        </div>
      )}

      {/* ÉTAPE 3 : RÉCAPITULATIF & ENVOI */}
      {step === 'confirm' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-3xl bg-white card-elevated overflow-hidden">
            <div className="relative h-72 bg-[#0F172A]">
              <img
                src={meta.sampleImage}
                alt={selectedSubCategory}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-[center_60%]"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F172A]/90 to-transparent p-4 flex items-center justify-between text-xs text-white">
                <span className="font-semibold">{selectedSubCategory}</span>
                <span className="font-mono text-[#34D399]">Preuve certifiée · Direct 14:24</span>
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Catégorie</p>
                <p className="font-bold text-[#0F172A] mt-0.5">{meta.label}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Localisation &amp; GPS</p>
                <p className="font-bold text-[#0F172A] mt-0.5">{meta.sampleLocation}</p>
                <p className="font-mono text-xs text-slate-500">{meta.sampleGps}</p>
              </div>
              {needsPlate && (
                <div>
                  <p className="text-xs text-slate-500">Matricule OCR vérifié</p>
                  <p className="font-mono text-base font-bold text-[#0F172A] mt-0.5">
                    {licensePlate}
                  </p>
                </div>
              )}
              <div>
                <p className="text-xs text-slate-500">Horodatage</p>
                <p className="font-mono text-xs font-semibold text-[#0F172A] mt-0.5">
                  À l’instant · 14:24
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-3xl bg-white card-elevated p-6 space-y-5">
            <div className="rounded-2xl bg-gradient-to-r from-[#0F172A] to-[#1E293B] text-white p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Votre part si validée (70%)</span>
                <span className="font-mono text-2xl font-bold text-[#34D399] tabular-nums">
                  +{formatTnd(fineSplit.citizenShareTnd)}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Amende estimée {formatTnd(fineSplit.totalFineTnd)} · État 25% ({formatTnd(fineSplit.stateShareTnd)}) · Signali 5% ({formatTnd(fineSplit.platformShareTnd)})
              </p>
            </div>

            <div>
              <label
                htmlFor="report-note-input"
                className="block text-xs font-bold text-[#0F172A] mb-1.5"
              >
                Précision complémentaire (optionnel)
              </label>
              <input
                id="report-note-input"
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex : Véhicule bloquant le passage piéton"
                className="w-full h-11 px-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm text-[#0F172A] focus:outline-none focus:border-[#059669]"
              />
            </div>

            <div className="flex items-start gap-2 text-xs text-slate-600">
              <ShieldAlert size={15} className="shrink-0 mt-0.5 text-slate-400" aria-hidden="true" />
              <span>
                Tout signalement falsifié ou hors contexte réduit votre Trust Score citoyen.
              </span>
            </div>

            <button
              type="button"
              onClick={handleFinalSubmit}
              className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Send size={17} aria-hidden="true" />
              <span>Envoyer le signalement</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
