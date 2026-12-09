import 'package:flutter/material.dart';
import '../models/signali_models.dart';
import '../services/signali_api_service.dart';

class KycAuthScreen extends StatefulWidget {
  final SignaliStore store;
  final VoidCallback onVerified;

  const KycAuthScreen({
    super.key,
    required this.store,
    required this.onVerified,
  });

  @override
  State<KycAuthScreen> createState() => _KycAuthScreenState();
}

class _KycAuthScreenState extends State<KycAuthScreen> {
  late final TextEditingController _fullNameController;
  late final TextEditingController _cinController;
  late final TextEditingController _phoneController;
  final TextEditingController _otpController = TextEditingController();
  late final TextEditingController _destController;

  late PayoutChannel _channel;
  bool _otpSent = false;
  bool _loading = false;
  String? _sandboxOtpNotice;
  String? _error;

  @override
  void initState() {
    super.initState();
    final current = widget.store.user;
    _fullNameController = TextEditingController(text: current?.fullName ?? '');
    _cinController = TextEditingController(text: current?.cin ?? '');
    _phoneController = TextEditingController(text: current?.phone ?? '');
    _channel = current?.payoutChannel ?? PayoutChannel.d17;
    _destController = TextEditingController(text: current?.payoutDestination ?? '');
  }

  @override
  void dispose() {
    _fullNameController.dispose();
    _cinController.dispose();
    _phoneController.dispose();
    _otpController.dispose();
    _destController.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    final cin = _cinController.text.trim();
    final phone = SignaliValidators.normalizePhone(_phoneController.text);
    if (!SignaliValidators.isValidCin(cin)) {
      setState(() => _error = 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.');
      return;
    }
    if (!SignaliValidators.isValidTunisianPhone(phone)) {
      setState(() => _error = 'Numéro tunisien (+216) à 8 chiffres requis.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final outcome = await widget.store.api.requestSmsOtp(cin: cin, phone: phone);
      if (!mounted) return;
      if (_channel != PayoutChannel.rib && _destController.text.trim().isEmpty) {
        _destController.text = phone;
      }
      setState(() {
        _loading = false;
        _otpSent = true;
        _sandboxOtpNotice = outcome.sandboxOtpPreview != null
            ? 'Mode hors-production (sans passerelle SMS) : code ${outcome.sandboxOtpPreview}'
            : null;
      });
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _confirmKyc() async {
    final fullName = _fullNameController.text.trim();
    final cin = _cinController.text.trim();
    final phone = SignaliValidators.normalizePhone(_phoneController.text);
    final otp = _otpController.text.trim();
    final dest = _destController.text.replaceAll(RegExp(r'\s+'), '');

    if (!SignaliValidators.isValidOtp(otp)) {
      setState(() => _error = 'Saisissez le code OTP SMS à 6 chiffres.');
      return;
    }
    if (!SignaliValidators.isValidPayoutDestination(_channel, dest)) {
      setState(() => _error = _channel == PayoutChannel.rib
          ? 'Un RIB bancaire tunisien valide comporte 20 chiffres.'
          : 'Saisissez un numéro mobile ${SignaliValidators.channelLabel(_channel)} à 8 chiffres.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.store.completeKyc(
        fullName: fullName,
        cin: cin,
        phone: phone,
        otpCode: otp,
        channel: _channel,
        destination: dest,
      );
      if (!mounted) return;
      setState(() => _loading = false);
      widget.onVerified();
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Authentification & Vérification KYC',
            style: TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w800,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Identité CIN tunisienne, vérification OTP SMS et canal de versement (70% des amendes validées).',
            style: TextStyle(fontSize: 13, color: Color(0xFF475569)),
          ),
          const SizedBox(height: 20),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: _fullNameController,
                  textCapitalization: TextCapitalization.words,
                  decoration: const InputDecoration(
                    labelText: 'Nom complet (optionnel)',
                    hintText: 'Ex. Amira Ben Salem',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _cinController,
                  keyboardType: TextInputType.number,
                  maxLength: 8,
                  decoration: const InputDecoration(
                    labelText: 'Numéro CIN tunisien (8 chiffres)',
                    hintText: '09481234',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _phoneController,
                  keyboardType: TextInputType.phone,
                  maxLength: 8,
                  decoration: const InputDecoration(
                    labelText: 'Téléphone mobile (+216)',
                    prefixText: '+216 ',
                    hintText: '22458910',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                ElevatedButton(
                  onPressed: _loading ? null : _sendOtp,
                  style: ElevatedButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                    backgroundColor: const Color(0xFF0F172A),
                    foregroundColor: Colors.white,
                  ),
                  child: Text(_loading && !_otpSent
                      ? 'Envoi en cours...'
                      : _otpSent
                          ? 'Renvoyer le code OTP SMS'
                          : 'Envoyer le code OTP SMS'),
                ),
                if (_otpSent) ...[
                  const SizedBox(height: 16),
                  if (_sandboxOtpNotice != null) ...[
                    Container(
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: const Color(0xFFECFDF5),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: const Color(0xFFA7F3D0)),
                      ),
                      child: Text(
                        _sandboxOtpNotice!,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: Color(0xFF059669),
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextField(
                    controller: _otpController,
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    decoration: const InputDecoration(
                      labelText: 'Code OTP SMS (6 chiffres)',
                      hintText: 'Code à 6 chiffres',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text(
                    'Canal de retrait des récompenses',
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                  ),
                  const SizedBox(height: 8),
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
                        _destController.text = _channel == PayoutChannel.rib
                            ? ''
                            : SignaliValidators.normalizePhone(_phoneController.text);
                      });
                    },
                  ),
                  const SizedBox(height: 12),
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
                  const SizedBox(height: 12),
                  ElevatedButton(
                    onPressed: _loading ? null : _confirmKyc,
                    style: ElevatedButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                      backgroundColor: const Color(0xFF059669),
                      foregroundColor: Colors.white,
                    ),
                    child: Text(_loading ? 'Validation en cours...' : 'Valider mon identité KYC'),
                  ),
                ],
                if (_error != null) ...[
                  const SizedBox(height: 12),
                  Text(
                    _error!,
                    style: const TextStyle(
                      color: Color(0xFFDC2626),
                      fontWeight: FontWeight.w600,
                      fontSize: 13,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
