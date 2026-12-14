import 'dart:io';
import 'package:camera/camera.dart';
import 'package:flutter/material.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:permission_handler/permission_handler.dart';
import '../models/signali_models.dart';
import '../services/signali_api_service.dart';

enum _CinSide { recto, verso }

class KycCinFinalPayload {
  final String cin;
  final String lastName;
  final String firstName;
  final String birthDate;
  final String birthPlace;
  final String address;
  final PayoutChannel channel;
  final String destination;
  final String rectoPath;
  final String versoPath;

  const KycCinFinalPayload({
    required this.cin,
    required this.lastName,
    required this.firstName,
    required this.birthDate,
    required this.birthPlace,
    required this.address,
    required this.channel,
    required this.destination,
    required this.rectoPath,
    required this.versoPath,
  });
}

class KycCinStep3Widget extends StatefulWidget {
  final SignaliStore store;
  final String verifiedPhoneLabel;
  final String initialCin;
  final String initialFullName;
  final PayoutChannel initialChannel;
  final String initialDestination;
  final bool submitting;
  final String? serverError;
  final Future<void> Function(KycCinFinalPayload payload) onSubmitFinal;

  const KycCinStep3Widget({
    super.key,
    required this.store,
    required this.verifiedPhoneLabel,
    required this.initialCin,
    required this.initialFullName,
    required this.initialChannel,
    required this.initialDestination,
    required this.submitting,
    required this.serverError,
    required this.onSubmitFinal,
  });

  @override
  State<KycCinStep3Widget> createState() => _KycCinStep3WidgetState();
}

class _KycCinStep3WidgetState extends State<KycCinStep3Widget> {
  _CinSide _activeSide = _CinSide.recto;
  CameraController? _cameraController;
  bool _cameraReady = false;
  bool _cameraInitializing = false;
  String? _cameraError;

  XFile? _rectoFile;
  XFile? _versoFile;

  bool _ocrBusy = false;
  String? _ocrNotice;
  bool _ocrSuccess = false;

  late final TextEditingController _cinController;
  late final TextEditingController _lastNameController;
  late final TextEditingController _firstNameController;
  final TextEditingController _birthDateController = TextEditingController();
  final TextEditingController _birthPlaceController = TextEditingController();
  final TextEditingController _addressController = TextEditingController();
  late final TextEditingController _destController;

  late PayoutChannel _channel;
  String? _localError;

  @override
  void initState() {
    super.initState();
    final parts = widget.initialFullName
        .trim()
        .split(RegExp(r'\s+'))
        .where((p) => p.isNotEmpty)
        .toList();
    final defaultFirst = parts.isNotEmpty ? parts.first : '';
    final defaultLast = parts.length > 1 ? parts.sublist(1).join(' ') : '';

    _cinController = TextEditingController(text: widget.initialCin);
    _firstNameController = TextEditingController(text: defaultFirst);
    _lastNameController = TextEditingController(text: defaultLast);
    _channel = widget.initialChannel;
    _destController = TextEditingController(text: widget.initialDestination);

    _initLiveCamera();
  }

  @override
  void dispose() {
    _cameraController?.dispose();
    _cinController.dispose();
    _lastNameController.dispose();
    _firstNameController.dispose();
    _birthDateController.dispose();
    _birthPlaceController.dispose();
    _addressController.dispose();
    _destController.dispose();
    super.dispose();
  }

  Future<void> _initLiveCamera() async {
    setState(() {
      _cameraInitializing = true;
      _cameraError = null;
    });

    final status = await Permission.camera.request();
    if (!status.isGranted) {
      if (!mounted) return;
      setState(() {
        _cameraInitializing = false;
        _cameraReady = false;
        _cameraError =
            'Autorisation caméra requise pour photographier votre CIN en direct (l’import galerie est désactivé).';
      });
      return;
    }

    try {
      final cameras = await availableCameras();
      if (cameras.isEmpty) {
        if (!mounted) return;
        setState(() {
          _cameraInitializing = false;
          _cameraReady = false;
          _cameraError = 'Aucune caméra détectée sur cet appareil.';
        });
        return;
      }

      final backCamera = cameras.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.back,
        orElse: () => cameras.first,
      );
      await _cameraController?.dispose();
      final controller = CameraController(
        backCamera,
        ResolutionPreset.high,
        enableAudio: false,
      );
      await controller.initialize();
      if (!mounted) {
        await controller.dispose();
        return;
      }
      setState(() {
        _cameraController = controller;
        _cameraReady = true;
        _cameraInitializing = false;
        _cameraError = null;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _cameraInitializing = false;
        _cameraReady = false;
        _cameraError = 'Caméra matérielle indisponible. Réessayez.';
      });
    }
  }

  Future<void> _captureCurrentSide() async {
    if (_cameraController == null || !_cameraController!.value.isInitialized) {
      setState(() => _cameraError = 'Activez la caméra en direct avant de photographier.');
      return;
    }

    try {
      final captured = await _cameraController!.takePicture();
      if (!mounted) return;
      setState(() {
        _localError = null;
        if (_activeSide == _CinSide.recto) {
          _rectoFile = captured;
          _activeSide = _CinSide.verso;
        } else {
          _versoFile = captured;
        }
      });

      if (_rectoFile != null && _versoFile != null) {
        await _cameraController?.dispose();
        _cameraController = null;
        if (mounted) {
          setState(() => _cameraReady = false);
        }
        await _runCinOcr(_rectoFile!.path, _versoFile!.path);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() => _cameraError = 'Échec de capture caméra : $e');
    }
  }

  Future<void> _retakeSide(_CinSide side) async {
    setState(() {
      _localError = null;
      _activeSide = side;
      if (side == _CinSide.recto) {
        _rectoFile = null;
      } else {
        _versoFile = null;
      }
    });
    await _initLiveCamera();
  }

  Future<void> _runCinOcr(String rectoPath, String versoPath) async {
    setState(() {
      _ocrBusy = true;
      _ocrNotice = null;
    });

    CinOcrExtractedData? merged = await widget.store.api.extractCinOcr(
      rectoPath: rectoPath,
      versoPath: versoPath,
    );

    if (merged == null || merged.nonEmptyFieldCount < 3) {
      final recognizer = TextRecognizer(script: TextRecognitionScript.latin);
      try {
        final rectoRes = await recognizer.processImage(InputImage.fromFilePath(rectoPath));
        final versoRes = await recognizer.processImage(InputImage.fromFilePath(versoPath));
        final localParsed = CinOcrParser.parseFromRawText(
          rectoText: rectoRes.text,
          versoText: versoRes.text,
        );
        merged = CinOcrExtractedData(
          cin: (merged?.cin.isNotEmpty ?? false) ? merged!.cin : localParsed.cin,
          lastName: (merged?.lastName.isNotEmpty ?? false) ? merged!.lastName : localParsed.lastName,
          firstName:
              (merged?.firstName.isNotEmpty ?? false) ? merged!.firstName : localParsed.firstName,
          birthDate:
              (merged?.birthDate.isNotEmpty ?? false) ? merged!.birthDate : localParsed.birthDate,
          birthPlace:
              (merged?.birthPlace.isNotEmpty ?? false) ? merged!.birthPlace : localParsed.birthPlace,
          address: (merged?.address.isNotEmpty ?? false) ? merged!.address : localParsed.address,
        );
      } catch (_) {
        // Saisie manuelle toujours possible si OCR échoue
      } finally {
        await recognizer.close();
      }
    }

    if (!mounted) return;
    if (merged != null && merged.nonEmptyFieldCount > 0) {
      if (merged.cin.isNotEmpty && SignaliValidators.isValidCin(merged.cin)) {
        _cinController.text = merged.cin;
      }
      if (merged.lastName.isNotEmpty) _lastNameController.text = merged.lastName;
      if (merged.firstName.isNotEmpty) _firstNameController.text = merged.firstName;
      if (merged.birthDate.isNotEmpty) _birthDateController.text = merged.birthDate;
      if (merged.birthPlace.isNotEmpty) _birthPlaceController.text = merged.birthPlace;
      if (merged.address.isNotEmpty) _addressController.text = merged.address;

      setState(() {
        _ocrBusy = false;
        _ocrSuccess = merged!.nonEmptyFieldCount >= 4;
        _ocrNotice = merged.nonEmptyFieldCount >= 4
            ? 'Champs pré-remplis par OCR. Vérifiez et modifiez-les si besoin.'
            : 'OCR partiel : complétez ou corrigez manuellement les champs manquants ci-dessous.';
      });
    } else {
      setState(() {
        _ocrBusy = false;
        _ocrSuccess = false;
        _ocrNotice =
            'Extraction OCR automatique indisponible ou illisible. Saisissez vos informations manuellement ci-dessous.';
      });
    }
  }

  Future<void> _submitForm() async {
    if (_rectoFile == null || _versoFile == null) {
      setState(() => _localError = 'Capturez en direct le Recto et le Verso de votre CIN.');
      return;
    }

    final identityErr = SignaliValidators.validateKycIdentityFields(
      cin: _cinController.text,
      lastName: _lastNameController.text,
      firstName: _firstNameController.text,
      birthDate: _birthDateController.text,
      birthPlace: _birthPlaceController.text,
      address: _addressController.text,
    );
    if (identityErr != null) {
      setState(() => _localError = identityErr);
      return;
    }

    final dest = _destController.text.replaceAll(RegExp(r'\s+'), '');
    if (!SignaliValidators.isValidPayoutDestination(_channel, dest)) {
      setState(() => _localError = _channel == PayoutChannel.rib
          ? 'Un RIB bancaire tunisien valide comporte 20 chiffres.'
          : 'Saisissez un numéro mobile ${SignaliValidators.channelLabel(_channel)} à 8 chiffres.');
      return;
    }

    setState(() => _localError = null);
    await widget.onSubmitFinal(
      KycCinFinalPayload(
        cin: _cinController.text.trim(),
        lastName: _lastNameController.text.trim(),
        firstName: _firstNameController.text.trim(),
        birthDate: _birthDateController.text.trim(),
        birthPlace: _birthPlaceController.text.trim(),
        address: _addressController.text.trim(),
        channel: _channel,
        destination: dest,
        rectoPath: _rectoFile!.path,
        versoPath: _versoFile!.path,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final needsCapture = _rectoFile == null || _versoFile == null;
    final displayError = _localError ?? widget.serverError;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: const Color(0xFFECFDF5),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: const Color(0xFFA7F3D0)),
          ),
          child: Row(
            children: [
              const Icon(Icons.verified, size: 18, color: Color(0xFF059669)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Numéro ${widget.verifiedPhoneLabel} vérifié par Firebase Phone Auth',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: Color(0xFF059669),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        const Text(
          'Capture directe CIN (Recto puis Verso)',
          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
        ),
        const SizedBox(height: 4),
        const Text(
          'Caméra en direct obligatoire · Zéro import depuis la galerie',
          style: TextStyle(fontSize: 12, color: Color(0xFF475569)),
        ),
        const SizedBox(height: 12),

        if (needsCapture) ...[
          Container(
            height: 220,
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(16),
            ),
            clipBehavior: Clip.antiAlias,
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (_cameraReady && _cameraController != null)
                  CameraPreview(_cameraController!)
                else
                  Center(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(Icons.camera_alt_outlined, color: Color(0xFF34D399), size: 30),
                          const SizedBox(height: 8),
                          Text(
                            _cameraInitializing
                                ? 'Activation de la caméra en direct...'
                                : (_cameraError ?? 'Initialisez la caméra pour capturer la CIN.'),
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Colors.white, fontSize: 12),
                          ),
                          const SizedBox(height: 10),
                          OutlinedButton(
                            onPressed: _cameraInitializing ? null : _initLiveCamera,
                            style: OutlinedButton.styleFrom(
                              foregroundColor: Colors.white,
                              side: const BorderSide(color: Color(0xFF34D399)),
                            ),
                            child: const Text('Activer caméra'),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (_cameraReady)
                  IgnorePointer(
                    child: Container(
                      margin: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        border: Border.all(color: const Color(0xFF34D399), width: 2),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      alignment: Alignment.bottomCenter,
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                        decoration: BoxDecoration(
                          color: const Color(0xCC0F172A),
                          borderRadius: BorderRadius.circular(6),
                        ),
                        child: Text(
                          _activeSide == _CinSide.recto
                              ? 'CADREZ LE RECTO DE LA CIN'
                              : 'CADREZ LE VERSO DE LA CIN',
                          style: const TextStyle(
                            color: Color(0xFF34D399),
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          ElevatedButton.icon(
            onPressed: _cameraReady ? _captureCurrentSide : null,
            icon: const Icon(Icons.camera_alt),
            label: Text(
              _activeSide == _CinSide.recto ? 'Capturer le Recto' : 'Capturer le Verso',
            ),
            style: ElevatedButton.styleFrom(
              minimumSize: const Size.fromHeight(48),
              backgroundColor: const Color(0xFF059669),
              foregroundColor: Colors.white,
            ),
          ),
          const SizedBox(height: 12),
        ],

        Row(
          children: [
            Expanded(
              child: _CinPhotoCard(
                label: '1. Recto CIN',
                filePath: _rectoFile?.path,
                onRetake: () => _retakeSide(_CinSide.recto),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _CinPhotoCard(
                label: '2. Verso CIN',
                filePath: _versoFile?.path,
                onRetake: () => _retakeSide(_CinSide.verso),
              ),
            ),
          ],
        ),

        if (_rectoFile != null && _versoFile != null) ...[
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Extraction OCR',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
              ),
              TextButton.icon(
                onPressed: _ocrBusy ? null : () => _runCinOcr(_rectoFile!.path, _versoFile!.path),
                icon: const Icon(Icons.document_scanner_outlined, size: 16),
                label: Text(_ocrBusy ? 'Analyse...' : 'Relancer l’OCR'),
              ),
            ],
          ),
          if (_ocrBusy)
            const LinearProgressIndicator(color: Color(0xFF059669)),
          if (_ocrNotice != null) ...[
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: _ocrSuccess ? const Color(0xFFECFDF5) : const Color(0xFFFFFBEB),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(
                  color: _ocrSuccess ? const Color(0xFFA7F3D0) : const Color(0xFFFDE68A),
                ),
              ),
              child: Text(
                _ocrNotice!,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: _ocrSuccess ? const Color(0xFF047857) : const Color(0xFF92400E),
                ),
              ),
            ),
          ],
        ],

        const SizedBox(height: 16),
        const Text(
          'Identité CIN complète (tous les champs restent éditables)',
          style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Color(0xFF0F172A)),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _cinController,
          keyboardType: TextInputType.number,
          maxLength: 8,
          decoration: const InputDecoration(
            labelText: 'Numéro CIN (8 chiffres)',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _lastNameController,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(
                  labelText: 'Nom',
                  border: OutlineInputBorder(),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _firstNameController,
                textCapitalization: TextCapitalization.words,
                decoration: const InputDecoration(
                  labelText: 'Prénom',
                  border: OutlineInputBorder(),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _birthDateController,
          decoration: const InputDecoration(
            labelText: 'Date de naissance',
            hintText: 'JJ/MM/AAAA',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _birthPlaceController,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(
            labelText: 'Lieu de naissance',
            hintText: 'Ex. Tunis',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _addressController,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
            labelText: 'Adresse complète',
            border: OutlineInputBorder(),
          ),
        ),

        const SizedBox(height: 16),
        const Text(
          'Canal de retrait des récompenses (70%)',
          style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14, color: Color(0xFF0F172A)),
        ),
        const SizedBox(height: 10),
        SegmentedButton<PayoutChannel>(
          segments: const [
            ButtonSegment(value: PayoutChannel.d17, label: Text('D17')),
            ButtonSegment(value: PayoutChannel.flouci, label: Text('Flouci')),
            ButtonSegment(value: PayoutChannel.rib, label: Text('RIB')),
          ],
          selected: {_channel},
          onSelectionChanged: (sel) {
            setState(() {
              _channel = sel.first;
              _destController.text =
                  _channel == PayoutChannel.rib ? '' : widget.initialDestination;
            });
          },
        ),
        const SizedBox(height: 10),
        TextField(
          controller: _destController,
          keyboardType: TextInputType.number,
          maxLength: _channel == PayoutChannel.rib ? 20 : 8,
          decoration: InputDecoration(
            labelText: _channel == PayoutChannel.rib
                ? 'RIB bancaire (20 chiffres)'
                : 'Numéro ${SignaliValidators.channelLabel(_channel)} (8 chiffres)',
            border: const OutlineInputBorder(),
          ),
        ),

        if (displayError != null) ...[
          const SizedBox(height: 10),
          Text(
            displayError,
            style: const TextStyle(
              color: Color(0xFFDC2626),
              fontWeight: FontWeight.w600,
              fontSize: 13,
            ),
          ),
        ],

        const SizedBox(height: 14),
        ElevatedButton(
          onPressed: widget.submitting ? null : _submitForm,
          style: ElevatedButton.styleFrom(
            minimumSize: const Size.fromHeight(48),
            backgroundColor: const Color(0xFF059669),
            foregroundColor: Colors.white,
          ),
          child: Text(
            widget.submitting
                ? 'Enregistrement sécurisé...'
                : 'Enregistrer le profil et les photos CIN',
          ),
        ),
      ],
    );
  }
}

class _CinPhotoCard extends StatelessWidget {
  final String label;
  final String? filePath;
  final VoidCallback onRetake;

  const _CinPhotoCard({
    required this.label,
    required this.filePath,
    required this.onRetake,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: Color(0xFF0F172A)),
          ),
          const SizedBox(height: 6),
          if (filePath != null)
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.file(
                File(filePath!),
                height: 88,
                fit: BoxFit.cover,
              ),
            )
          else
            Container(
              height: 88,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: const Color(0xFFCBD5E1)),
              ),
              child: const Text(
                'En attente',
                style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8)),
              ),
            ),
          if (filePath != null) ...[
            const SizedBox(height: 6),
            OutlinedButton(
              onPressed: onRetake,
              style: OutlinedButton.styleFrom(
                minimumSize: const Size.fromHeight(36),
                padding: const EdgeInsets.symmetric(horizontal: 8),
              ),
              child: const Text('Reprendre', style: TextStyle(fontSize: 12)),
            ),
          ],
        ],
      ),
    );
  }
}
