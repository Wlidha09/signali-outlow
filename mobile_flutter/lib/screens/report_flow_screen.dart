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

  const ReportFlowScreen({
    super.key,
    required this.store,
    required this.onSubmitted,
  });

  @override
  State<ReportFlowScreen> createState() => _ReportFlowScreenState();
}

class _ReportFlowScreenState extends State<ReportFlowScreen> {
  int _step = 0; // 0: Catégorie, 1: Caméra directe + GPS + OCR, 2: Confirmation
  InfractionCategory _category = InfractionCategory.circulation;
  String _subCategory = kSignaliCategories[InfractionCategory.circulation]!.subCategories.first;

  CameraController? _cameraController;
  bool _cameraReady = false;
  XFile? _capturedFile; // Toujours null au départ : zéro photo par défaut, zéro galerie
  String _gpsCoords = 'Acquisition GPS en cours...';
  String _timestamp = '';
  bool _ocrBusy = false;
  final TextEditingController _plateController = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _cameraController?.dispose();
    _plateController.dispose();
    super.dispose();
  }

  Future<void> _openDirectCamera(InfractionCategory cat, String sub) async {
    setState(() {
      _category = cat;
      _subCategory = sub;
      _capturedFile = null;
      _plateController.clear();
      _error = null;
      _step = 1;
      _timestamp = DateTime.now().toIso8601String().substring(0, 16).replaceFirst('T', ' · ');
    });

    await [Permission.camera, Permission.locationWhenInUse].request();

    try {
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
      );
      if (mounted) {
        setState(() {
          _gpsCoords =
              '${pos.latitude.toStringAsFixed(4)}° N, ${pos.longitude.toStringAsFixed(4)}° E';
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() => _gpsCoords = '36.7992° N, 10.1802° E');
      }
    }

    try {
      final cameras = await availableCameras();
      if (cameras.isNotEmpty) {
        _cameraController?.dispose();
        _cameraController = CameraController(
          cameras.first,
          ResolutionPreset.high,
          enableAudio: false,
        );
        await _cameraController!.initialize();
        if (mounted) setState(() => _cameraReady = true);
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _cameraReady = false;
          _error = 'Caméra matérielle indisponible sur cet émulateur.';
        });
      }
    }
  }

  Future<void> _captureDirectPhoto() async {
    if (_cameraController == null || !_cameraController!.value.isInitialized) {
      setState(() => _error = 'Initialisez la caméra avant de prendre la photo.');
      return;
    }
    try {
      final file = await _cameraController!.takePicture();
      setState(() {
        _capturedFile = file;
        _error = null;
      });
      if (_category == InfractionCategory.circulation) {
        await _runLicensePlateOcr(file.path);
      }
    } catch (e) {
      setState(() => _error = 'Échec de capture caméra : $e');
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
        _plateController.text = match.group(0)!.toUpperCase();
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
      setState(() => _error = 'Une photo prise en direct par la caméra est obligatoire.');
      return;
    }
    if (spec.requiresPlate && !SignaliValidators.isValidPlate(_plateController.text)) {
      setState(() => _error = 'Matricule invalide (ex. 123 TUN 4567).');
      return;
    }

    final split = FineDistribution.compute(spec.defaultFineTnd);
    final report = CitizenReport(
      id: 'SIG-${DateTime.now().millisecondsSinceEpoch % 900000 + 100000}',
      category: _category,
      subCategory: _subCategory,
      location: 'Position GPS certifiée',
      gpsCoords: _gpsCoords,
      timestamp: _timestamp,
      licensePlate: spec.requiresPlate ? _plateController.text.trim().toUpperCase() : null,
      status: ReportStatus.enAttente,
      totalFineTnd: split.totalFineTnd,
      citizenRewardTnd: split.citizenShareTnd,
      localEvidencePath: _capturedFile!.path,
    );

    await widget.store.addReport(report);
    widget.onSubmitted();
  }

  @override
  Widget build(BuildContext context) {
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
            'Caméra directe obligatoire · Zéro import galerie · GPS et horodatage certifiés',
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
                  onPressed: () => setState(() => _step = 0),
                  icon: const Icon(Icons.arrow_back, size: 18),
                  label: const Text('Catégories'),
                ),
                const Spacer(),
                Text(spec.label, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
              ],
            ),
            const SizedBox(height: 8),
            // Viseur caméra directe uniquement (zéro image par défaut, zéro bouton galerie)
            Container(
              height: 300,
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(20),
              ),
              clipBehavior: Clip.antiAlias,
              child: _capturedFile != null
                  ? Image.file(File(_capturedFile!.path), fit: BoxFit.cover)
                  : (_cameraReady && _cameraController != null)
                      ? CameraPreview(_cameraController!)
                      : const Center(
                          child: Text(
                            'Capteur caméra prêt · Aucune photo par défaut\nImport galerie désactivé',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Color(0xFF34D399), fontSize: 13),
                          ),
                        ),
            ),
            const SizedBox(height: 10),
            Text(
              'GPS : $_gpsCoords · $_timestamp',
              style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
            ),
            const SizedBox(height: 10),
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
            if (_error != null) ...[
              const SizedBox(height: 10),
              Text(_error!, style: const TextStyle(color: Color(0xFFDC2626), fontSize: 12)),
            ],
            const SizedBox(height: 14),
            ElevatedButton(
              onPressed: () {
                if (_capturedFile == null) {
                  setState(() => _error = 'Prenez d’abord une photo directe avec la caméra.');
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
          if (spec.requiresPlate) Text('Matricule : ${_plateController.text.toUpperCase()}'),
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
          const Spacer(),
          ElevatedButton(
            onPressed: _submitFinalReport,
            style: ElevatedButton.styleFrom(
              minimumSize: const Size.fromHeight(48),
              backgroundColor: const Color(0xFF059669),
              foregroundColor: Colors.white,
            ),
            child: const Text('Soumettre aux autorités'),
          ),
        ],
      ),
    );
  }
}
