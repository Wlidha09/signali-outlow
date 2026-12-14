import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  CreditCard,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ScanText,
  Sparkles,
} from 'lucide-react';
import type { PayoutChannel } from '../../types/signali';
import { ApiError, signaliApi } from '../../utils/apiClient';
import { validatePayoutDestination, validateTunisianCin } from '../../utils/signaliLogic';

type CinSide = 'recto' | 'verso';

export interface KycCinSubmitPayload {
  cin: string;
  lastName: string;
  firstName: string;
  birthDate: string;
  birthPlace: string;
  address: string;
  payoutChannel: PayoutChannel;
  payoutDestination: string;
  cinRectoBlob: Blob;
  cinVersoBlob: Blob;
}

interface KycCinStep3Props {
  verifiedPhoneLabel: string;
  initialCin: string;
  initialFullName: string;
  initialChannel: PayoutChannel;
  initialDestination: string;
  submitting: boolean;
  serverError: string | null;
  onSubmitFinal: (payload: KycCinSubmitPayload) => Promise<void>;
}

function splitInitialName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: parts[0] ?? '', lastName: '' };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

export function KycCinStep3({
  verifiedPhoneLabel,
  initialCin,
  initialFullName,
  initialChannel,
  initialDestination,
  submitting,
  serverError,
  onSubmitFinal,
}: KycCinStep3Props) {
  const nameDefaults = splitInitialName(initialFullName);

  // Capture caméra directe obligatoire (Recto -> Verso, sans import galerie)
  const [activeSide, setActiveSide] = useState<CinSide>('recto');
  const [rectoBlob, setRectoBlob] = useState<Blob | null>(null);
  const [versoBlob, setVersoBlob] = useState<Blob | null>(null);
  const [rectoPreviewUrl, setRectoPreviewUrl] = useState<string | null>(null);
  const [versoPreviewUrl, setVersoPreviewUrl] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [flashActive, setFlashActive] = useState(false);

  // Extraction OCR (pré-remplissage éditable + repli manuel total)
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrStatusNotice, setOcrStatusNotice] = useState<{
    tone: 'success' | 'warning';
    text: string;
  } | null>(null);

  // Champs profil complet (tous éditables)
  const [cin, setCin] = useState(initialCin);
  const [lastName, setLastName] = useState(nameDefaults.lastName);
  const [firstName, setFirstName] = useState(nameDefaults.firstName);
  const [birthDate, setBirthDate] = useState('');
  const [birthPlace, setBirthPlace] = useState('');
  const [address, setAddress] = useState('');

  // Canal de retrait
  const [channel, setChannel] = useState<PayoutChannel>(initialChannel);
  const [destination, setDestination] = useState(initialDestination);
  const [localError, setLocalError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rectoUrlRef = useRef<string | null>(null);
  const versoUrlRef = useRef<string | null>(null);
  const lastOcrPairRef = useRef<string>('');

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startLiveCamera = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraActive(false);
      setCameraError(
        'Votre navigateur ne permet pas la capture caméra en direct. Utilisez un appareil doté d’une caméra.'
      );
      return;
    }

    stopCamera();
    setCameraStarting(true);
    setCameraError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 800 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch {
      setCameraActive(false);
      setCameraError(
        'Accès à la caméra refusé ou aucune caméra détectée. Autorisez la caméra en direct (l’import depuis la galerie est désactivé).'
      );
    } finally {
      setCameraStarting(false);
    }
  }, [stopCamera]);

  const needsCameraCapture = !rectoBlob || !versoBlob;

  useEffect(() => {
    if (needsCameraCapture) {
      void startLiveCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [needsCameraCapture, startLiveCamera, stopCamera]);

  useEffect(() => {
    return () => {
      if (rectoUrlRef.current) URL.revokeObjectURL(rectoUrlRef.current);
      if (versoUrlRef.current) URL.revokeObjectURL(versoUrlRef.current);
    };
  }, []);

  const runCinOcr = useCallback(async (recto: Blob, verso: Blob) => {
    setOcrLoading(true);
    setOcrStatusNotice(null);

    try {
      const result = await signaliApi.extractCinOcr(recto, verso);
      const ext = result.extracted;
      let filledCount = 0;

      if (ext.cin && /^\d{8}$/.test(ext.cin)) {
        setCin(ext.cin);
        filledCount += 1;
      }
      if (ext.lastName) {
        setLastName(ext.lastName);
        filledCount += 1;
      }
      if (ext.firstName) {
        setFirstName(ext.firstName);
        filledCount += 1;
      }
      if (ext.birthDate) {
        setBirthDate(ext.birthDate);
        filledCount += 1;
      }
      if (ext.birthPlace) {
        setBirthPlace(ext.birthPlace);
        filledCount += 1;
      }
      if (ext.address) {
        setAddress(ext.address);
        filledCount += 1;
      }

      if (filledCount >= 4) {
        setOcrStatusNotice({
          tone: 'success',
          text: 'Informations extraites automatiquement par OCR. Vérifiez et corrigez chaque champ si nécessaire.',
        });
      } else if (filledCount > 0) {
        setOcrStatusNotice({
          tone: 'warning',
          text: 'Extraction OCR partielle : certains champs de la CIN n’étaient pas lisibles. Complétez ou corrigez manuellement ci-dessous.',
        });
      } else {
        setOcrStatusNotice({
          tone: 'warning',
          text: 'Aucun texte exploitable détecté automatiquement. Saisissez vos informations CIN manuellement ci-dessous.',
        });
      }
    } catch (err) {
      setOcrStatusNotice({
        tone: 'warning',
        text:
          err instanceof ApiError
            ? err.message
            : 'Extraction OCR indisponible. Saisissez ou corrigez vos informations manuellement ci-dessous.',
      });
    } finally {
      setOcrLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!rectoBlob || !versoBlob) return;
    const pairKey = `${rectoBlob.size}:${versoBlob.size}`;
    if (lastOcrPairRef.current === pairKey) return;
    lastOcrPairRef.current = pairKey;
    void runCinOcr(rectoBlob, versoBlob);
  }, [rectoBlob, versoBlob, runCinOcr]);

  const handleCaptureSide = () => {
    setLocalError(null);
    if (!cameraActive || !videoRef.current || videoRef.current.videoWidth === 0) {
      setCameraError(
        'Initialisez d’abord la caméra en direct pour photographier votre CIN (sans galerie).'
      );
      return;
    }

    setFlashActive(true);
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 1280;
    canvas.height = videoRef.current.videoHeight || 800;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setFlashActive(false);
      setCameraError('Impossible de capturer l’image caméra.');
      return;
    }

    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        setFlashActive(false);
        if (!blob || blob.size === 0) {
          setCameraError('Échec de la capture caméra. Réessayez.');
          return;
        }
        if (blob.size > 5 * 1024 * 1024) {
          setCameraError('Image CIN trop volumineuse (maximum 5 Mo).');
          return;
        }

        const previewUrl = URL.createObjectURL(blob);
        if (activeSide === 'recto') {
          if (rectoUrlRef.current) URL.revokeObjectURL(rectoUrlRef.current);
          rectoUrlRef.current = previewUrl;
          setRectoBlob(blob);
          setRectoPreviewUrl(previewUrl);
          setActiveSide('verso');
        } else {
          if (versoUrlRef.current) URL.revokeObjectURL(versoUrlRef.current);
          versoUrlRef.current = previewUrl;
          setVersoBlob(blob);
          setVersoPreviewUrl(previewUrl);
        }
      },
      'image/jpeg',
      0.9
    );
  };

  const handleRetakeSide = (side: CinSide) => {
    setLocalError(null);
    lastOcrPairRef.current = '';
    if (side === 'recto') {
      if (rectoUrlRef.current) URL.revokeObjectURL(rectoUrlRef.current);
      rectoUrlRef.current = null;
      setRectoBlob(null);
      setRectoPreviewUrl(null);
      setActiveSide('recto');
    } else {
      if (versoUrlRef.current) URL.revokeObjectURL(versoUrlRef.current);
      versoUrlRef.current = null;
      setVersoBlob(null);
      setVersoPreviewUrl(null);
      setActiveSide('verso');
    }
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!rectoBlob || !versoBlob) {
      setLocalError('Capturez d’abord en direct le Recto et le Verso de votre CIN.');
      return;
    }
    const cinCheck = validateTunisianCin(cin);
    if (!cinCheck.valid) {
      setLocalError(cinCheck.error ?? 'Le numéro CIN doit contenir exactement 8 chiffres.');
      return;
    }
    if (lastName.trim().length < 2) {
      setLocalError('Saisissez votre nom de famille (minimum 2 caractères).');
      return;
    }
    if (firstName.trim().length < 2) {
      setLocalError('Saisissez votre prénom (minimum 2 caractères).');
      return;
    }
    if (birthDate.trim().length < 4 || !/\d/.test(birthDate)) {
      setLocalError('Saisissez votre date de naissance (ex. 14/05/1995).');
      return;
    }
    if (birthPlace.trim().length < 2) {
      setLocalError('Saisissez votre lieu de naissance.');
      return;
    }
    if (address.trim().length < 4) {
      setLocalError('Saisissez votre adresse complète (minimum 4 caractères).');
      return;
    }

    const payoutCheck = validatePayoutDestination(channel, destination);
    if (!payoutCheck.valid) {
      setLocalError(payoutCheck.error ?? 'Destination de retrait invalide.');
      return;
    }

    await onSubmitFinal({
      cin: cin.trim(),
      lastName: lastName.trim(),
      firstName: firstName.trim(),
      birthDate: birthDate.trim(),
      birthPlace: birthPlace.trim(),
      address: address.trim(),
      payoutChannel: channel,
      payoutDestination: destination.replace(/\s+/g, ''),
      cinRectoBlob: rectoBlob,
      cinVersoBlob: versoBlob,
    });
  };

  const displayError = localError || serverError;

  return (
    <form onSubmit={handleFinalSubmit} className="space-y-6">
      <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#059669]">
        <CheckCircle2 size={16} aria-hidden="true" />
        <span>Numéro {verifiedPhoneLabel} vérifié par Firebase Phone Auth</span>
      </div>

      {/* Bloc 1 : Capture caméra en direct Recto puis Verso (sans galerie) */}
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">
              Capture directe de la CIN (Recto &amp; Verso)
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Caméra en direct obligatoire — l’import depuis la galerie est désactivé pour garantir l’authenticité KYC.
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-[#0F172A] bg-slate-100 border border-slate-200 rounded-lg px-2.5 py-1">
            {rectoBlob && versoBlob
              ? '2 / 2 faces capturées'
              : rectoBlob
              ? '1 / 2 · Placez le Verso'
              : '0 / 2 · Placez le Recto'}
          </span>
        </div>

        {/* Viseur caméra actif tant que Recto ou Verso manque */}
        {needsCameraCapture && (
          <div className="rounded-2xl overflow-hidden bg-[#0F172A] border border-slate-800 relative">
            <div className="relative aspect-[16/10] w-full bg-[#0F172A] flex items-center justify-center">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              {flashActive && <div className="absolute inset-0 bg-white/80 pointer-events-none" />}

              {cameraActive ? (
                <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-5">
                  <div className="w-full max-w-md aspect-[1.58/1] border-2 border-dashed border-[#34D399] rounded-xl bg-emerald-950/15 flex items-end justify-center pb-3">
                    <span className="px-3 py-1 rounded-md bg-[#0F172A]/85 text-[#34D399] font-mono text-xs font-bold tracking-wide">
                      {activeSide === 'recto'
                        ? 'CADREZ LE RECTO DE VOTRE CIN'
                        : 'CADREZ LE VERSO DE VOTRE CIN'}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center space-y-3 max-w-sm">
                  <Camera size={28} className="mx-auto text-[#34D399]" aria-hidden="true" />
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {cameraStarting
                      ? 'Activation de la caméra en direct...'
                      : cameraError ||
                        'Autorisez la caméra pour photographier en direct le Recto puis le Verso de votre CIN.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      void startLiveCamera();
                    }}
                    disabled={cameraStarting}
                    className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-2"
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Activer la caméra en direct</span>
                  </button>
                </div>
              )}
            </div>

            <div className="p-3.5 bg-[#0F172A] border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Lock size={14} className="text-[#34D399]" aria-hidden="true" />
                <span>
                  Étape en cours :{' '}
                  <strong className="text-white">
                    {activeSide === 'recto' ? 'Photo Recto (face avant)' : 'Photo Verso (adresse)'}
                  </strong>
                </span>
              </div>

              <button
                type="button"
                onClick={handleCaptureSide}
                disabled={!cameraActive}
                className="min-h-[48px] px-5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-45 text-white font-bold text-sm inline-flex items-center gap-2 transition-colors"
              >
                <Camera size={17} aria-hidden="true" />
                <span>
                  {activeSide === 'recto' ? 'Capturer le Recto' : 'Capturer le Verso'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Aperçus Recto & Verso capturés */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#0F172A]">1. CIN Recto</span>
              <span
                className={`font-semibold ${
                  rectoBlob ? 'text-[#059669]' : 'text-slate-400'
                }`}
              >
                {rectoBlob ? 'Capturée' : 'En attente'}
              </span>
            </div>
            {rectoPreviewUrl ? (
              <img
                src={rectoPreviewUrl}
                alt="Aperçu Recto CIN capturé en direct"
                className="w-full h-32 object-cover rounded-lg border border-slate-200 bg-slate-900"
              />
            ) : (
              <div className="w-full h-32 rounded-lg border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400 text-xs gap-1">
                <CreditCard size={20} aria-hidden="true" />
                <span>Recto non capturé</span>
              </div>
            )}
            {rectoBlob && (
              <button
                type="button"
                onClick={() => handleRetakeSide('recto')}
                className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] inline-flex items-center justify-center gap-1.5"
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>Reprendre le Recto</span>
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-[#0F172A]">2. CIN Verso</span>
              <span
                className={`font-semibold ${
                  versoBlob ? 'text-[#059669]' : 'text-slate-400'
                }`}
              >
                {versoBlob ? 'Capturée' : 'En attente'}
              </span>
            </div>
            {versoPreviewUrl ? (
              <img
                src={versoPreviewUrl}
                alt="Aperçu Verso CIN capturé en direct"
                className="w-full h-32 object-cover rounded-lg border border-slate-200 bg-slate-900"
              />
            ) : (
              <div className="w-full h-32 rounded-lg border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-slate-400 text-xs gap-1">
                <CreditCard size={20} aria-hidden="true" />
                <span>Verso non capturé</span>
              </div>
            )}
            {versoBlob && (
              <button
                type="button"
                onClick={() => handleRetakeSide('verso')}
                className="w-full min-h-[40px] rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-[#0F172A] inline-flex items-center justify-center gap-1.5"
              >
                <RotateCcw size={13} aria-hidden="true" />
                <span>Reprendre le Verso</span>
              </button>
            )}
          </div>
        </div>

        {/* Statut extraction OCR + relance manuelle */}
        {rectoBlob && versoBlob && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F172A]">
                <ScanText size={16} className="text-[#059669]" aria-hidden="true" />
                <span>Extraction OCR automatique (modifiable ci-dessous)</span>
              </div>
              <button
                type="button"
                disabled={ocrLoading}
                onClick={() => {
                  void runCinOcr(rectoBlob, versoBlob);
                }}
                className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5"
              >
                {ocrLoading ? (
                  <Loader2 size={13} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles size={13} aria-hidden="true" />
                )}
                <span>{ocrLoading ? 'Analyse OCR...' : 'Relancer l’OCR'}</span>
              </button>
            </div>

            {ocrLoading && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-center gap-2 text-xs text-slate-700">
                <Loader2 size={15} className="animate-spin text-[#059669]" aria-hidden="true" />
                <span>Lecture automatique de votre CIN tunisienne en cours...</span>
              </div>
            )}

            {!ocrLoading && ocrStatusNotice && (
              <div
                className={`rounded-xl px-3.5 py-2.5 flex items-start gap-2 text-xs font-medium border ${
                  ocrStatusNotice.tone === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-[#047857]'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <AlertCircle size={15} className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>{ocrStatusNotice.text}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bloc 2 : Informations extraites / éditables manuellement */}
      <div className="pt-2 border-t border-slate-100 space-y-4">
        <div>
          <h3 className="text-base font-bold text-[#0F172A]">
            Identité CIN complète (tous les champs sont modifiables)
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Vérifiez les données extraites ou complétez-les manuellement si l’OCR est partiel.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="kyc-cin-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
              Numéro CIN (8 chiffres)
            </label>
            <input
              id="kyc-cin-input"
              type="text"
              inputMode="numeric"
              maxLength={8}
              value={cin}
              onChange={(e) => {
                setCin(e.target.value.replace(/\D/g, ''));
                setLocalError(null);
              }}
              placeholder="09481234"
              className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-base font-bold tracking-widest text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div>
            <label htmlFor="kyc-birthdate-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
              Date de naissance
            </label>
            <input
              id="kyc-birthdate-input"
              type="text"
              value={birthDate}
              onChange={(e) => {
                setBirthDate(e.target.value);
                setLocalError(null);
              }}
              placeholder="JJ/MM/AAAA (ex. 14/05/1995)"
              className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div>
            <label htmlFor="kyc-lastname-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
              Nom
            </label>
            <input
              id="kyc-lastname-input"
              type="text"
              value={lastName}
              onChange={(e) => {
                setLastName(e.target.value);
                setLocalError(null);
              }}
              placeholder="Ex : Ben Salem"
              className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div>
            <label htmlFor="kyc-firstname-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
              Prénom
            </label>
            <input
              id="kyc-firstname-input"
              type="text"
              value={firstName}
              onChange={(e) => {
                setFirstName(e.target.value);
                setLocalError(null);
              }}
              placeholder="Ex : Amira"
              className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="kyc-birthplace-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
              Lieu de naissance
            </label>
            <input
              id="kyc-birthplace-input"
              type="text"
              value={birthPlace}
              onChange={(e) => {
                setBirthPlace(e.target.value);
                setLocalError(null);
              }}
              placeholder="Ex : Tunis"
              className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#059669]"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="kyc-address-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
              Adresse complète
            </label>
            <input
              id="kyc-address-input"
              type="text"
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setLocalError(null);
              }}
              placeholder="Ex : 14 Av. de la Liberté, 1002 Tunis"
              className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 text-sm font-medium text-[#0F172A] focus:outline-none focus:border-[#059669]"
            />
          </div>
        </div>
      </div>

      {/* Bloc 3 : Configuration du moyen de retrait */}
      <div className="pt-2 border-t border-slate-100 space-y-4">
        <div>
          <h3 className="text-base font-bold text-[#0F172A]">Canal de versement (70% des amendes)</h3>
          <p className="text-xs text-slate-600 mt-0.5">
            Choisissez votre compte de retrait Signali.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Canal de retrait">
          {(['D17', 'Flouci', 'RIB'] as PayoutChannel[]).map((option) => {
            const selected = channel === option;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  setChannel(option);
                  setLocalError(null);
                  if (option === 'RIB') {
                    setDestination('');
                  } else if (!destination || destination.length === 20) {
                    setDestination(initialDestination);
                  }
                }}
                className={`min-h-[56px] rounded-xl px-3 py-2.5 border text-left transition-colors ${
                  selected
                    ? 'bg-[#0F172A] border-[#0F172A] text-white'
                    : 'bg-[#F8FAFC] border-slate-200 text-[#0F172A] hover:border-slate-300'
                }`}
              >
                <span className="block text-sm font-bold">{option}</span>
                <span
                  className={`block text-[11px] ${
                    selected ? 'text-slate-300' : 'text-slate-500'
                  }`}
                >
                  {option === 'D17'
                    ? 'Poste Tunisienne'
                    : option === 'Flouci'
                    ? 'Instantané'
                    : 'Virement RIB'}
                </span>
              </button>
            );
          })}
        </div>

        <div>
          <label htmlFor="payout-dest-input" className="block text-xs font-bold text-[#0F172A] mb-1.5">
            {channel === 'RIB'
              ? 'Numéro RIB bancaire (20 chiffres)'
              : `Numéro mobile ${channel} (8 chiffres)`}
          </label>
          <input
            id="payout-dest-input"
            type="text"
            inputMode="numeric"
            maxLength={channel === 'RIB' ? 20 : 8}
            value={destination}
            onChange={(e) => {
              setDestination(e.target.value.replace(/\D/g, ''));
              setLocalError(null);
            }}
            placeholder={channel === 'RIB' ? '08001234567890123456' : '22458910'}
            className="w-full h-12 px-4 rounded-xl bg-[#F8FAFC] border border-slate-200 font-mono text-base font-bold text-[#0F172A] tabular-nums focus:outline-none focus:border-[#059669]"
          />
        </div>
      </div>

      {displayError && (
        <p
          role="alert"
          className="text-xs font-semibold text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5"
        >
          {displayError}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2 text-center transition-colors"
      >
        <CheckCircle2 size={17} className="shrink-0" aria-hidden="true" />
        <span>
          {submitting
            ? 'Enregistrement sécurisé...'
            : 'Enregistrer le profil complet et les photos CIN'}
        </span>
      </button>
    </form>
  );
}
