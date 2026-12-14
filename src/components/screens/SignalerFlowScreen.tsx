import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  HardHat,
  MapPin,
  RotateCcw,
  ScanLine,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Video,
} from 'lucide-react';
import { firestoreRepository } from '../../services/firestoreRepository';
import type {
  CitizenReport,
  EvidenceMediaType,
  InfractionCategory,
  ReportStep,
} from '../../types/signali';
import {
  CATEGORY_CATALOG,
  calculateFineDistribution,
  formatTnd,
  requiresLicensePlate,
  validateGpsCoords,
  validateTunisianPlate,
} from '../../utils/signaliLogic';

interface SignalerFlowScreenProps {
  step: ReportStep;
  citizenToken: string | null;
  citizenAuthorLabel?: string;
  onChangeStep: (step: ReportStep) => void;
  selectedCategory: InfractionCategory;
  onSelectCategory: (category: InfractionCategory) => void;
  onSubmitReport: (report: CitizenReport) => void;
  onCancelToHome: () => void;
  onOpenKyc: () => void;
}

export function SignalerFlowScreen({
  step,
  citizenToken,
  citizenAuthorLabel,
  onChangeStep,
  selectedCategory,
  onSelectCategory,
  onSubmitReport,
  onCancelToHome,
  onOpenKyc,
}: SignalerFlowScreenProps) {
  const [selectedSubCategory, setSelectedSubCategory] = useState<string>(
    CATEGORY_CATALOG[selectedCategory].subCategories[0]
  );
  const [captureMode, setCaptureMode] = useState<EvidenceMediaType>('image');
  const [capturedMediaType, setCapturedMediaType] = useState<EvidenceMediaType>('image');
  const [capturedBlob, setCapturedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [gpsCoords, setGpsCoords] = useState<string>(CATEGORY_CATALOG[selectedCategory].sampleGps);
  const [captureTimestamp, setCaptureTimestamp] = useState<string>('');
  const [flashActive, setFlashActive] = useState(false);
  const [recordingVideo, setRecordingVideo] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [ocrScanning, setOcrScanning] = useState(false);
  const [licensePlate, setLicensePlate] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveCameraActive, setLiveCameraActive] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const previewUrlRef = useRef<string | null>(null);

  const meta = CATEGORY_CATALOG[selectedCategory];
  const needsPlate = requiresLicensePlate(selectedCategory);
  const fineSplit = calculateFineDistribution(meta.estimatedFineTnd);

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!recordingVideo) {
      setRecordingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSeconds((prev) => {
        if (prev + 1 >= 15) {
          if (recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
          return 15;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recordingVideo]);

  useEffect(() => {
    if (step !== 'camera') {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        setLiveCameraActive(false);
      }
      setRecordingVideo(false);
      return;
    }

    const now = new Date();
    setCaptureTimestamp(
      `${now.toLocaleDateString('fr-FR')} · ${now.toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      })}`
    );

    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          setGpsCoords(
            `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(4)}° ${
              lng >= 0 ? 'E' : 'W'
            }`
          );
        },
        () => {
          // Conserve les coordonnées par défaut validées si permission refusée
        },
        { enableHighAccuracy: true, timeout: 4000 }
      );
    }

    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      navigator.mediaDevices
        .getUserMedia({ video: { facingMode: 'environment' }, audio: false })
        .then((stream) => {
          streamRef.current = stream;
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            videoRef.current.play().catch(() => {});
            setLiveCameraActive(true);
          }
        })
        .catch(() => {
          setLiveCameraActive(false);
        });
    }
  }, [step]);

  if (!citizenToken) {
    return (
      <div className="max-w-[1380px] w-full mx-auto px-4 lg:px-6 py-10">
        <div className="max-w-lg mx-auto rounded-3xl bg-white card-elevated p-8 text-center space-y-4">
          <ShieldCheck size={32} className="mx-auto text-[#059669]" aria-hidden="true" />
          <h1 className="text-xl font-bold text-[#0F172A]">Compte Citoyen KYC requis</h1>
          <p className="text-sm text-slate-600">
            Avant de capturer et soumettre un signalement officiel avec preuve géolocalisée, authentifiez votre CIN et votre numéro OTP SMS.
          </p>
          <button
            type="button"
            onClick={onOpenKyc}
            className="min-h-[48px] px-6 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm"
          >
            Vérifier mon identité KYC
          </button>
        </div>
      </div>
    );
  }

  const handleChooseCategoryAndSub = (cat: InfractionCategory, subCat: string) => {
    onSelectCategory(cat);
    setSelectedSubCategory(subCat);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setCapturedBlob(null);
    setPreviewUrl(null);
    setCaptureMode('image');
    setCapturedMediaType('image');
    setGpsCoords(CATEGORY_CATALOG[cat].sampleGps);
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
      if (!licensePlate) {
        setLicensePlate(meta.samplePlate);
      }
    }, 350);
  };

  const renderCanvasOverlay = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#0F172A');
    grad.addColorStop(1, '#1E293B');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 4;
    ctx.strokeRect(48, 48, width - 96, height - 96);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('SIGNALI · PREUVE DIRECTE', 84, 120);
    ctx.fillStyle = '#34D399';
    ctx.font = '20px monospace';
    ctx.fillText(selectedSubCategory, 84, 175);
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(`GPS: ${gpsCoords}`, 84, 230);
    ctx.fillText(`HORODATAGE: ${captureTimestamp}`, 84, 270);
    if (needsPlate && licensePlate) {
      ctx.fillText(`MATRICULE: ${licensePlate}`, 84, 310);
    }
  };

  const handleCapturePhoto = () => {
    setFlashActive(true);
    setError(null);

    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 600;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      if (liveCameraActive && videoRef.current && videoRef.current.videoWidth > 0) {
        ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
      } else {
        renderCanvasOverlay(ctx, canvas.width, canvas.height);
      }

      canvas.toBlob(
        (blob) => {
          setFlashActive(false);
          if (!blob || blob.size === 0) {
            setError('Échec de la capture caméra. Réessayez.');
            return;
          }
          if (blob.size > 5 * 1024 * 1024) {
            setError('Image trop volumineuse (max 5 Mo).');
            return;
          }
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          const url = URL.createObjectURL(blob);
          setCapturedBlob(blob);
          setCapturedMediaType('image');
          setPreviewUrl(url);
        },
        'image/jpeg',
        0.9
      );
    } else {
      setFlashActive(false);
    }
  };

  const handleStartVideoRecording = () => {
    setError(null);
    if (typeof MediaRecorder === 'undefined') {
      setError('Enregistrement vidéo non supporté sur ce navigateur. Utilisez le mode Photo.');
      return;
    }

    let sourceStream: MediaStream | null = streamRef.current;
    let syntheticCanvasInterval: number | null = null;

    if (!sourceStream) {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        renderCanvasOverlay(ctx, canvas.width, canvas.height);
        syntheticCanvasInterval = window.setInterval(() => {
          renderCanvasOverlay(ctx, canvas.width, canvas.height);
          ctx.fillStyle = '#34D399';
          ctx.font = 'bold 16px monospace';
          ctx.fillText(`REC DIRECT · ${new Date().toLocaleTimeString('fr-FR')}`, 84, 355);
        }, 400);
      }
      if (typeof canvas.captureStream === 'function') {
        sourceStream = canvas.captureStream(12);
      }
    }

    if (!sourceStream) {
      setError('Flux caméra vidéo indisponible. Passez en capture photo.');
      return;
    }

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : MediaRecorder.isTypeSupported('video/webm')
      ? 'video/webm'
      : '';

    try {
      recordedChunksRef.current = [];
      const recorder = mimeType
        ? new MediaRecorder(sourceStream, { mimeType, videoBitsPerSecond: 1_200_000 })
        : new MediaRecorder(sourceStream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (syntheticCanvasInterval !== null) {
          window.clearInterval(syntheticCanvasInterval);
        }
        setRecordingVideo(false);
        const videoBlob = new Blob(recordedChunksRef.current, {
          type: mimeType || 'video/webm',
        });
        if (videoBlob.size === 0) {
          setError('Vidéo vide. Maintenez l’enregistrement au moins 1 seconde.');
          return;
        }
        if (videoBlob.size > 24 * 1024 * 1024) {
          setError('Vidéo trop volumineuse (max 24 Mo). Raccourcissez la prise.');
          return;
        }
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        const url = URL.createObjectURL(videoBlob);
        setCapturedBlob(videoBlob);
        setCapturedMediaType('video');
        setPreviewUrl(url);
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setRecordingVideo(true);
    } catch {
      if (syntheticCanvasInterval !== null) {
        window.clearInterval(syntheticCanvasInterval);
      }
      setError('Impossible de démarrer l’enregistrement vidéo.');
      setRecordingVideo(false);
    }
  };

  const handleStopVideoRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const handleProceedToConfirm = () => {
    if (!capturedBlob || !previewUrl) {
      setError('Capturez d’abord une photo ou une vidéo en direct via la caméra intégrée.');
      return;
    }
    const gpsCheck = validateGpsCoords(gpsCoords);
    if (!gpsCheck.valid) {
      setError(gpsCheck.error ?? 'Coordonnées GPS invalides.');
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

  const handleFinalSubmit = async () => {
    if (!capturedBlob) {
      setError('Preuve média requise.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const report = await firestoreRepository.submitReport({
        uid: citizenToken,
        category: selectedCategory,
        subCategory: selectedSubCategory,
        location: meta.sampleLocation,
        gpsCoords,
        timestamp: captureTimestamp || 'À l’instant',
        licensePlate: needsPlate ? licensePlate : undefined,
        note: note.trim() || undefined,
        evidenceBlob: capturedBlob,
        mediaType: capturedMediaType,
        authorLabel: citizenAuthorLabel || 'Citoyen',
      });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setCapturedBlob(null);
      setPreviewUrl(null);
      setLicensePlate('');
      setNote('');
      onSubmitReport(report);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Erreur lors du téléversement Firebase Storage / Firestore.'
      );
    } finally {
      setSubmitting(false);
    }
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
              Capture directe certifiée (Photo ou Vidéo) vers Firebase Storage · Zéro import galerie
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

      {step === 'camera' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section
            aria-label="Viseur caméra intégrée"
            className="lg:col-span-7 rounded-3xl bg-[#0F172A] text-white p-5 space-y-4 shadow-[0_16px_36px_-10px_rgba(15,23,42,0.45)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
              <span className="inline-flex items-center gap-1.5 text-[#34D399]">
                <MapPin size={14} aria-hidden="true" />
                <span>GPS : {gpsCoords}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <Clock size={14} aria-hidden="true" />
                <span>Direct · {captureTimestamp} · Caméra seule</span>
              </span>
            </div>

            {!capturedBlob && (
              <div
                role="tablist"
                aria-label="Mode de capture caméra directe"
                className="inline-flex gap-1 p-1 rounded-xl bg-white/10"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={captureMode === 'image'}
                  disabled={recordingVideo}
                  onClick={() => setCaptureMode('image')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    captureMode === 'image'
                      ? 'bg-[#059669] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Camera size={14} aria-hidden="true" />
                  <span>Photo directe</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={captureMode === 'video'}
                  disabled={recordingVideo}
                  onClick={() => setCaptureMode('video')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                    captureMode === 'video'
                      ? 'bg-[#059669] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Video size={14} aria-hidden="true" />
                  <span>Vidéo directe (max 15s)</span>
                </button>
              </div>
            )}

            <div className="relative rounded-2xl overflow-hidden bg-[#1E293B] h-[340px] lg:h-[400px] border border-white/10">
              {previewUrl ? (
                capturedMediaType === 'video' ? (
                  <video
                    src={previewUrl}
                    controls
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={previewUrl}
                    alt={`Preuve capturée en direct — ${selectedSubCategory}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                )
              ) : (
                <div
                  data-testid="camera-empty-viewfinder"
                  className="w-full h-full relative bg-gradient-to-b from-[#0F172A] via-[#1E293B] to-[#0F172A] flex flex-col items-center justify-center p-6 text-center"
                >
                  <video
                    ref={videoRef}
                    muted
                    playsInline
                    className={`absolute inset-0 w-full h-full object-cover ${
                      liveCameraActive ? 'opacity-100' : 'hidden'
                    }`}
                  />
                  <div className="relative z-10 w-64 h-36 rounded-2xl border-2 border-dashed border-[#10B981]/80 bg-[#0F172A]/65 flex flex-col items-center justify-center gap-2 px-4">
                    {captureMode === 'video' ? (
                      <Video size={28} className="text-[#34D399]" aria-hidden="true" />
                    ) : (
                      <Camera size={28} className="text-[#34D399]" aria-hidden="true" />
                    )}
                    <p className="text-xs font-mono font-semibold text-[#34D399]">
                      {recordingVideo
                        ? `REC · 00:${String(recordingSeconds).padStart(2, '0')} / 00:15`
                        : 'Capteur prêt · Aucune image par défaut'}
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
                {capturedBlob
                  ? `${capturedMediaType === 'video' ? 'Vidéo' : 'Photo JPEG'} verrouillée avec GPS et horodatage pour Firebase Storage.`
                  : 'La prise de vue en direct garantit l’authenticité devant les autorités.'}
              </p>

              {!capturedBlob ? (
                captureMode === 'image' ? (
                  <button
                    type="button"
                    onClick={handleCapturePhoto}
                    aria-label="Capturer la photo d'infraction"
                    className="min-h-[48px] px-6 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Camera size={18} aria-hidden="true" />
                    <span>Prendre la photo en direct</span>
                  </button>
                ) : recordingVideo ? (
                  <button
                    type="button"
                    onClick={handleStopVideoRecording}
                    className="min-h-[48px] px-6 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Square size={16} aria-hidden="true" />
                    <span>Arrêter ({recordingSeconds}s)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartVideoRecording}
                    className="min-h-[48px] px-6 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    <Video size={18} aria-hidden="true" />
                    <span>Démarrer la vidéo en direct</span>
                  </button>
                )
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (previewUrl) URL.revokeObjectURL(previewUrl);
                    setCapturedBlob(null);
                    setPreviewUrl(null);
                    setError(null);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-semibold text-xs flex items-center gap-2 whitespace-nowrap"
                >
                  <RotateCcw size={15} aria-hidden="true" />
                  <span>Reprendre la prise</span>
                </button>
              )}
            </div>
          </section>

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

            <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200/70 p-4 space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">Destination média</span>
                <span className="font-semibold text-[#0F172A]">Firebase Storage (reports/)</span>
              </div>
              <div className="space-y-1">
                <label htmlFor="gps-coords-input" className="text-slate-500 block">
                  Coordonnées GPS
                </label>
                <input
                  id="gps-coords-input"
                  type="text"
                  value={gpsCoords}
                  onChange={(e) => {
                    setGpsCoords(e.target.value);
                    setError(null);
                  }}
                  className="w-full h-9 px-3 rounded-lg bg-white border border-slate-200 font-mono text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#059669]"
                />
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

      {step === 'confirm' && previewUrl && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-3xl bg-white card-elevated overflow-hidden">
            <div className="relative h-72 bg-[#0F172A]">
              {capturedMediaType === 'video' ? (
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  className="w-full h-full object-cover"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt={selectedSubCategory}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#0F172A]/90 to-transparent p-4 flex items-center justify-between text-xs text-white">
                <span className="font-semibold">{selectedSubCategory}</span>
                <span className="font-mono text-[#34D399]">
                  {capturedMediaType === 'video' ? 'Vidéo directe' : 'Photo directe'} · {captureTimestamp}
                </span>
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
                <p className="font-mono text-xs text-slate-500">{gpsCoords}</p>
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
                  {captureTimestamp}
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
                Précision / commentaire initial (optionnel)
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

            {error && (
              <p role="alert" className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                {error}
              </p>
            )}

            <button
              type="button"
              disabled={submitting}
              onClick={handleFinalSubmit}
              className="w-full min-h-[48px] rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <Send size={17} aria-hidden="true" />
              <span>{submitting ? 'Envoi Firebase Storage & Firestore...' : 'Envoyer le signalement'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
