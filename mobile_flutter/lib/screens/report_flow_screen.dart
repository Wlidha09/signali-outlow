import 'dart:async';
import 'dart:io';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:permission_handler/permission_handler.dart';
import '../models/signali_models.dart';
import '../services/signali_api_service.dart';

class ReportFlowScreen extends StatefulWidget {
  final SignaliStore store;
  final VoidCallback onSubmitted;
  final VoidCallback onOpenKyc;

  const ReportFlowScreen({
    super.key,
    required this.store,
    required this.onSubmitted,
    required this.onOpenKyc,
  });

  @override
  State<ReportFlowScreen> createState() => _ReportFlowScreenState();
}

class _ReportFlowScreenState extends State<ReportFlowScreen> {
  int _step = 0; // 0: Catégorie, 1: Caméra directe + GPS + OCR, 2: Confirmation
  InfractionCategory _category = InfractionCategory.circulation;
  String _subCategory = kSignaliCategories[InfractionCategory.circulation]!.subCategories.first;

  EvidenceMediaType _captureMode = EvidenceMediaType.image;
  CameraController? _cameraController;
  bool _cameraReady = false;
  bool _isRecordingVideo = false;
  int _recordingSeconds = 0;
  Timer? _recordingTimer;
  XFile? _capturedFile; // Toujours null au départ : zéro média par défaut, zéro galerie
  String _gpsCoords = '';
  String _timestamp = '';
  bool _ocrBusy = false;
  bool _submitting = false;
  final TextEditingController _plateController = TextEditingController();
  final TextEditingController _noteController = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _recordingTimer?.cancel();
    _cameraController?.dispose();
    _plateController.dispose();
    _noteController.dispose();
    super.dispose();
  }

  Future<void> _acquireGps() async {
    try {
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
      );
      if (mounted) {
        setState(() {
          final latDir = pos.latitude >= 0 ? 'N' : 'S';
          final lngDir = pos.longitude >= 0 ? 'E' : 'W';
          _gpsCoords =
              '${pos.latitude.abs().toStringAsFixed(4)}° $latDir, ${pos.longitude.abs().toStringAsFixed(4)}° $lngDir';
          _error = null;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _gpsCoords = '';
          _error = 'Localisation GPS indisponible. Activez le GPS puis appuyez sur Actualiser GPS.';
        });
      }
    }
  }

  Future<void> _openDirectCamera(InfractionCategory cat, String sub) async {
    setState(() {
      _category = cat;
      _subCategory = sub;
      _capturedFile = null;
      _isRecordingVideo = false;
      _recordingSeconds = 0;
      _plateController.clear();
      _noteController.clear();
      _gpsCoords = '';
      _error = null;
      _step = 1;
      _timestamp = DateTime.now().toIso8601String().substring(0, 16).replaceFirst('T', ' · ');
    });

    await [
      Permission.camera,
      Permission.microphone,
      Permission.locationWhenInUse,
    ].request();
    await _acquireGps();
    await _initCameraController();
  }

  Future<void> _initCameraController() async {
    try {
      final cameras = await availableCameras();
      if (cameras.isNotEmpty) {
        await _cameraController?.dispose();
        final controller = CameraController(
          cameras.first,
          ResolutionPreset.high,
          enableAudio: _captureMode == EvidenceMediaType.video,
        );
        await controller.initialize();
        if (!mounted) {
          await controller.dispose();
          return;
        }
        setState(() {
          _cameraController = controller;
          _cameraReady = true;
        });
      } else if (mounted) {
        setState(() {
          _cameraReady = false;
          _error = 'Aucune caméra détectée sur cet appareil.';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _cameraReady = false;
          _error = 'Caméra matérielle indisponible.';
        });
      }
    }
  }

  Future<void> _switchCaptureMode(EvidenceMediaType mode) async {
    if (_captureMode == mode || _isRecordingVideo) return;
    setState(() {
      _captureMode = mode;
      _capturedFile = null;
      _cameraReady = false;
      _error = null;
    });
    await _initCameraController();
  }

  Future<void> _captureDirectPhoto() async {
    if (_cameraController == null || !_cameraController!.value.isInitialized) {
      setState(() => _error = 'Initialisez la caméra avant de prendre la photo.');
      return;
    }
    try {
      final file = await _cameraController!.takePicture();
      if (!mounted) return;
      setState(() {
        _capturedFile = file;
        _timestamp = DateTime.now().toIso8601String().substring(0, 16).replaceFirst('T', ' · ');
        _error = null;
      });
      if (_category == InfractionCategory.circulation) {
        await _runLicensePlateOcr(file.path);
      }
    } catch (e) {
      setState(() => _error = 'Échec de capture caméra : $e');
    }
  }

  Future<void> _startVideoCapture() async {
    if (_cameraController == null || !_cameraController!.value.isInitialized) {
      setState(() => _error = 'Initialisez la caméra avant de filmer.');
      return;
    }
    try {
      await _cameraController!.startVideoRecording();
      _recordingTimer?.cancel();
      setState(() {
        _isRecordingVideo = true;
        _recordingSeconds = 0;
        _error = null;
      });
      _recordingTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (!mounted) {
          timer.cancel();
          return;
        }
        if (_recordingSeconds >= 14) {
          timer.cancel();
          _stopVideoCapture();
        } else {
          setState(() => _recordingSeconds += 1);
        }
      });
    } catch (e) {
      setState(() => _error = 'Impossible de démarrer la vidéo : $e');
    }
  }

  Future<void> _stopVideoCapture() async {
    _recordingTimer?.cancel();
    if (_cameraController == null || !_cameraController!.value.isRecordingVideo) {
      setState(() => _isRecordingVideo = false);
      return;
    }
    try {
      final file = await _cameraController!.stopVideoRecording();
      if (!mounted) return;
      setState(() {
        _isRecordingVideo = false;
        _capturedFile = file;
        _timestamp = DateTime.now().toIso8601String().substring(0, 16).replaceFirst('T', ' · ');
        _error = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isRecordingVideo = false;
        _error = 'Erreur arrêt vidéo : $e';
      });
    }
  }

  Future<void> _runLicensePlateOcr(String imagePath) async {
    setState(() => _ocrBusy = true);
    final recognizer = TextRecognizer(script: TextRecognitionScript.latin);
    try {
      final input = InputImage.fromFilePath(imagePath);
      final recognized = await recognizer.processImage(input);
      final match = RegExp(r'\d{1,3}\s?(?:TUN|RS|NT)\s?\d{1,4}', caseSensitive: false)
          .firstMatch(recognized.text);
      if (match != null && mounted) {
        _plateController.text = SignaliValidators.normalizePlate(match.group(0)!);
      }
    } catch (_) {
      // Saisie manuelle possible si plaque peu lisible
    } finally {
      await recognizer.close();
      if (mounted) setState(() => _ocrBusy = false);
    }
  }

  Future<void> _submitFinalReport() async {
    final spec = kSignaliCategories[_category]!;
    if (_capturedFile == null) {
      setState(() => _error = 'Une preuve photo ou vidéo prise en direct est obligatoire.');
      return;
    }
    if (!SignaliValidators.isValidGps(_gpsCoords)) {
      setState(() => _error = 'Coordonnées GPS valides obligatoires.');
      return;
    }
    if (spec.requiresPlate && !SignaliValidators.isValidPlate(_plateController.text)) {
      setState(() => _error = 'Matricule invalide (ex. 123 TUN 4567).');
      return;
    }

    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      await widget.store.submitNewReport(
        category: _category,
        subCategory: _subCategory,
        location: 'Position GPS certifiée',
        gpsCoords: _gpsCoords,
        timestamp: _timestamp,
        localEvidencePath: _capturedFile!.path,
        mediaType: _captureMode,
        licensePlate: spec.requiresPlate ? _plateController.text : null,
        note: _noteController.text.trim().isNotEmpty ? _noteController.text.trim() : null,
      );
      if (!mounted) return;
      setState(() => _submitting = false);
      widget.onSubmitted();
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _submitting = false;
        _error = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.store.user == null || widget.store.citizenToken == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(24),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const Icon(Icons.verified_user_outlined, size: 36, color: Color(0xFF059669)),
                const SizedBox(height: 12),
                const Text(
                  'Vérification KYC requise',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Authentifiez votre CIN tunisien et votre numéro mobile avant de transmettre un signalement certifié.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 13, color: Color(0xFF475569)),
                ),
                const SizedBox(height: 16),
                ElevatedButton(
                  onPressed: widget.onOpenKyc,
                  style: ElevatedButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                    backgroundColor: const Color(0xFF059669),
                    foregroundColor: Colors.white,
                  ),
                  child: const Text('Activer mon compte KYC'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    final spec = kSignaliCategories[_category]!;

    if (_step == 0) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            'Nouveau Signalement Citoyen',
            style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
          ),
          const SizedBox(height: 4),
          const Text(
            'Photo ou vidéo directe obligatoire · Zéro import galerie · GPS et horodatage certifiés',
            style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
          ),
          const SizedBox(height: 16),
          ...kSignaliCategories.values.map(
            (cat) => Container(
              margin: const EdgeInsets.only(bottom: 14),
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        cat.label,
                        style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
                      ),
                      Text(
                        '+${FineDistribution.compute(cat.defaultFineTnd).citizenShareTnd.toStringAsFixed(0)} TND (70%)',
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 12,
                          color: Color(0xFF059669),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 4),
                  Text(
                    cat.requiresPlate
                        ? 'Matricule + Scan OCR requis pour cette catégorie'
                        : 'Sans matricule · Caméra directe uniquement',
                    style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
                  ),
                  const SizedBox(height: 10),
                  ...cat.subCategories.map(
                    (sub) => Padding(
                      padding: const EdgeInsets.only(bottom: 6),
                      child: OutlinedButton(
                        onPressed: () => _openDirectCamera(cat.category, sub),
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size.fromHeight(44),
                          alignment: Alignment.centerLeft,
                        ),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(child: Text(sub, style: const TextStyle(fontSize: 13))),
                            const Icon(Icons.camera_alt, size: 16, color: Color(0xFF059669)),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      );
    }

    if (_step == 1) {
      return SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                TextButton.icon(
                  onPressed: _isRecordingVideo ? null : () => setState(() => _step = 0),
                  icon: const Icon(Icons.arrow_back, size: 18),
                  label: const Text('Catégories'),
                ),
                const Spacer(),
                Text(spec.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
              ],
            ),
            const SizedBox(height: 8),
            SegmentedButton<EvidenceMediaType>(
              segments: const [
                ButtonSegment(
                  value: EvidenceMediaType.image,
                  icon: Icon(Icons.camera_alt_outlined, size: 16),
                  label: Text('Photo directe'),
                ),
                ButtonSegment(
                  value: EvidenceMediaType.video,
                  icon: Icon(Icons.videocam_outlined, size: 16),
                  label: Text('Vidéo directe (15s max)'),
                ),
              ],
              selected: {_captureMode},
              onSelectionChanged: (sel) => _switchCaptureMode(sel.first),
            ),
            const SizedBox(height: 10),
            Container(
              height: 280,
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(20),
              ),
              clipBehavior: Clip.antiAlias,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (_capturedFile != null && _captureMode == EvidenceMediaType.image)
                    Image.file(File(_capturedFile!.path), fit: BoxFit.cover)
                  else if (_capturedFile != null && _captureMode == EvidenceMediaType.video)
                    const Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.check_circle, color: Color(0xFF34D399), size: 42),
                          SizedBox(height: 8),
                          Text(
                            'Vidéo directe enregistrée\nPrête pour envoi vers Firebase Storage',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
                          ),
                        ],
                      ),
                    )
                  else if (_cameraReady && _cameraController != null)
                    CameraPreview(_cameraController!)
                  else
                    const Center(
                      child: Text(
                        'Capteur caméra prêt · Aucun média par défaut\nImport galerie désactivé',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Color(0xFF34D399), fontSize: 13),
                      ),
                    ),
                  if (_isRecordingVideo)
                    Positioned(
                      top: 12,
                      left: 12,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: const Color(0xFFDC2626),
                          borderRadius: BorderRadius.circular(99),
                        ),
                        child: Text(
                          'ENREGISTREMENT ${_recordingSeconds}s / 15s',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: Text(
                    _gpsCoords.isEmpty
                        ? 'GPS : en attente de position...'
                        : 'GPS : $_gpsCoords · $_timestamp',
                    style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
                  ),
                ),
                TextButton(
                  onPressed: _acquireGps,
                  child: const Text('Actualiser GPS', style: TextStyle(fontSize: 12)),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (_captureMode == EvidenceMediaType.image)
              ElevatedButton.icon(
                onPressed: _capturedFile == null
                    ? _captureDirectPhoto
                    : () => setState(() => _capturedFile = null),
                icon: Icon(_capturedFile == null ? Icons.camera : Icons.refresh),
                label: Text(
                  _capturedFile == null ? 'Prendre la photo en direct' : 'Reprendre la photo',
                ),
                style: ElevatedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  backgroundColor: const Color(0xFF059669),
                  foregroundColor: Colors.white,
                ),
              )
            else
              ElevatedButton.icon(
                onPressed: _capturedFile != null
                    ? () => setState(() => _capturedFile = null)
                    : (_isRecordingVideo ? _stopVideoCapture : _startVideoCapture),
                icon: Icon(
                  _capturedFile != null
                      ? Icons.refresh
                      : (_isRecordingVideo ? Icons.stop : Icons.videocam),
                ),
                label: Text(
                  _capturedFile != null
                      ? 'Refilmer la preuve vidéo'
                      : (_isRecordingVideo
                          ? 'Arrêter la vidéo (${_recordingSeconds}s)'
                          : 'Démarrer la vidéo en direct'),
                ),
                style: ElevatedButton.styleFrom(
                  minimumSize: const Size.fromHeight(48),
                  backgroundColor:
                      _isRecordingVideo ? const Color(0xFFDC2626) : const Color(0xFF059669),
                  foregroundColor: Colors.white,
                ),
              ),
            if (spec.requiresPlate) ...[
              const SizedBox(height: 14),
              TextField(
                controller: _plateController,
                textCapitalization: TextCapitalization.characters,
                decoration: InputDecoration(
                  labelText: 'Matricule véhicule (OCR Circulation)',
                  hintText: '123 TUN 4567',
                  suffixText: _ocrBusy ? 'OCR...' : null,
                  border: const OutlineInputBorder(),
                ),
              ),
            ],
            const SizedBox(height: 12),
            TextField(
              controller: _noteController,
              maxLength: 500,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Commentaire ou précision (optionnel)',
                hintText: 'Ex : Véhicule immobilisé devant la sortie piétonne',
                border: OutlineInputBorder(),
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
            ],
            const SizedBox(height: 14),
            ElevatedButton(
              onPressed: () {
                if (_capturedFile == null) {
                  setState(() => _error = 'Prenez d’abord une photo ou vidéo directe.');
                  return;
                }
                if (!SignaliValidators.isValidGps(_gpsCoords)) {
                  setState(() => _error = 'Position GPS valide obligatoire.');
                  return;
                }
                if (spec.requiresPlate && !SignaliValidators.isValidPlate(_plateController.text)) {
                  setState(() => _error = 'Matricule requis (ex. 123 TUN 4567).');
                  return;
                }
                setState(() {
                  _error = null;
                  _step = 2;
                });
              },
              style: ElevatedButton.styleFrom(
                minimumSize: const Size.fromHeight(48),
                backgroundColor: const Color(0xFF0F172A),
                foregroundColor: Colors.white,
              ),
              child: const Text('Continuer vers l’envoi'),
            ),
          ],
        ),
      );
    }

    final split = FineDistribution.compute(spec.defaultFineTnd);
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(_subCategory, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
          const SizedBox(height: 6),
          Text('${spec.label} · $_gpsCoords'),
          Text(
            _captureMode == EvidenceMediaType.video
                ? 'Preuve vidéo directe (Firebase Storage)'
                : 'Preuve photo directe (Firebase Storage)',
            style: const TextStyle(fontSize: 12, color: Color(0xFF059669), fontWeight: FontWeight.w700),
          ),
          if (spec.requiresPlate)
            Text('Matricule : ${SignaliValidators.normalizePlate(_plateController.text)}'),
          if (_noteController.text.trim().isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('Note : ${_noteController.text.trim()}'),
            ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(18),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Part citoyenne estimée (70%) : +${split.citizenShareTnd.toStringAsFixed(2)} TND',
                  style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                Text(
                  'État 25% (${split.stateShareTnd.toStringAsFixed(2)} TND) · Signali 5% (${split.platformShareTnd.toStringAsFixed(2)} TND)',
                  style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
                ),
              ],
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: 12),
            Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
          ],
          const Spacer(),
          ElevatedButton(
            onPressed: _submitting ? null : _submitFinalReport,
            style: ElevatedButton.styleFrom(
              minimumSize: const Size.fromHeight(48),
              backgroundColor: const Color(0xFF059669),
              foregroundColor: Colors.white,
            ),
            child: Text(
              _submitting
                  ? 'Envoi vers Firebase Storage & Firestore...'
                  : 'Soumettre aux autorités',
            ),
          ),
        ],
      ),
    );
  }
}
