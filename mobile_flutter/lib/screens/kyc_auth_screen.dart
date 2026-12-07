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
  late final TextEditingController _cinController;
  late final TextEditingController _phoneController;
  final TextEditingController _otpController = TextEditingController();
  late final TextEditingController _destController;

  late PayoutChannel _channel;
  bool _otpSent = false;
  bool _loading = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _cinController = TextEditingController(text: widget.store.user.cin);
    _phoneController = TextEditingController(text: widget.store.user.phone);
    _channel = widget.store.user.payoutChannel;
    _destController = TextEditingController(text: widget.store.user.payoutDestination);
  }

  @override
  void dispose() {
    _cinController.dispose();
    _phoneController.dispose();
    _otpController.dispose();
    _destController.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    final cin = _cinController.text.trim();
    final phone = _phoneController.text.trim();
    if (!SignaliValidators.isValidCin(cin)) {
      setState(() => _error = 'Le numéro CIN tunisien doit contenir 8 chiffres.');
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
    await widget.store.api.requestSmsOtp(cin: cin, phone: phone);
    if (!mounted) return;
    setState(() {
      _loading = false;
      _otpSent = true;
    });
  }

  Future<void> _confirmKyc() async {
    final cin = _cinController.text.trim();
    final phone = _phoneController.text.trim();
    final otp = _otpController.text.trim();
    final dest = _destController.text.trim();

    if (!SignaliValidators.isValidOtp(otp)) {
      setState(() => _error = 'Saisissez le code OTP SMS à 6 chiffres.');
      return;
    }
    if (!SignaliValidators.isValidPayoutDestination(_channel, dest)) {
      setState(() => _error = _channel == PayoutChannel.rib
          ? 'Un RIB bancaire valide comporte 20 chiffres.'
          : 'Saisissez un numéro mobile ${SignaliValidators.channelLabel(_channel)} à 8 chiffres.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    await widget.store.completeKyc(
      cin: cin,
      phone: phone,
      otpCode: otp,
      channel: _channel,
      destination: dest,
    );
    if (!mounted) return;
    setState(() => _loading = false);
    widget.onVerified();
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
                  controller: _cinController,
                  keyboardType: TextInputType.number,
                  maxLength: 8,
                  decoration: const InputDecoration(
                    labelText: 'Numéro CIN tunisien (8 chiffres)',
                    hintText: '09841234',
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
                  child: Text(_otpSent ? 'Renvoyer le code OTP SMS' : 'Envoyer le code OTP SMS'),
                ),
                if (_otpSent) ...[
                  const SizedBox(height: 16),
                  TextField(
                    controller: _otpController,
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    decoration: const InputDecoration(
                      labelText: 'Code OTP SMS (6 chiffres)',
                      hintText: '482910',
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
                        if (_channel == PayoutChannel.rib && _destController.text.length < 20) {
                          _destController.text = '08001234567890128841';
                        } else if (_channel != PayoutChannel.rib) {
                          _destController.text = _phoneController.text.trim();
                        }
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
                    child: const Text('Valider mon identité KYC'),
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
