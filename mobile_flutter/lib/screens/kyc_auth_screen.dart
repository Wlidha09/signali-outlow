import 'dart:async';
import 'package:flutter/material.dart';
import '../models/signali_models.dart';
import '../services/firebase_phone_auth_service.dart';
import '../services/signali_api_service.dart';

class KycAuthScreen extends StatefulWidget {
  final SignaliStore store;
  final FirebasePhoneAuthService phoneAuthService;
  final VoidCallback onVerified;

  KycAuthScreen({
    super.key,
    required this.store,
    FirebasePhoneAuthService? phoneAuthService,
    required this.onVerified,
  }) : phoneAuthService = phoneAuthService ?? FirebasePhoneAuthService();

  @override
  State<KycAuthScreen> createState() => _KycAuthScreenState();
}

class _KycAuthScreenState extends State<KycAuthScreen> {
  static const List<Map<String, String>> _countryPrefixes = [
    {'code': '+216', 'label': 'TN (+216)'},
    {'code': '+33', 'label': 'FR (+33)'},
    {'code': '+213', 'label': 'DZ (+213)'},
    {'code': '+212', 'label': 'MA (+212)'},
    {'code': '+39', 'label': 'IT (+39)'},
    {'code': '+1', 'label': 'US/CA (+1)'},
  ];

  late final TextEditingController _fullNameController;
  late final TextEditingController _cinController;
  late final TextEditingController _phoneController;
  final TextEditingController _otpController = TextEditingController();
  late final TextEditingController _destController;

  String _countryCode = '+216';
  late PayoutChannel _channel;
  bool _otpSent = false;
  bool _loading = false;
  String? _verificationId;
  int? _resendToken;
  FirebasePhoneSession? _autoCompletedSession;
  int _resendCountdownSeconds = 0;
  Timer? _countdownTimer;
  String? _infoNotice;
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
    _countdownTimer?.cancel();
    _fullNameController.dispose();
    _cinController.dispose();
    _phoneController.dispose();
    _otpController.dispose();
    _destController.dispose();
    super.dispose();
  }

  void _startResendCountdown() {
    _countdownTimer?.cancel();
    setState(() => _resendCountdownSeconds = 60);
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_resendCountdownSeconds <= 1) {
        timer.cancel();
        setState(() => _resendCountdownSeconds = 0);
      } else {
        setState(() => _resendCountdownSeconds -= 1);
      }
    });
  }

  String _buildInternationalPhone() {
    return SignaliValidators.formatInternationalPhone(
      _phoneController.text,
      defaultCountryCode: _countryCode,
    );
  }

  Future<void> _sendFirebaseOtp({bool isResend = false}) async {
    final cin = _cinController.text.trim();
    final intlPhone = _buildInternationalPhone();

    if (!SignaliValidators.isValidCin(cin)) {
      setState(() => _error = 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.');
      return;
    }
    if (!SignaliValidators.isValidInternationalPhone(intlPhone)) {
      setState(() => _error = 'Numéro international invalide (ex. $_countryCode 22458910).');
      return;
    }
    if (_countryCode == '+216' && !SignaliValidators.isValidTunisianPhone(_phoneController.text)) {
      setState(() => _error = 'Numéro tunisien (+216) à 8 chiffres requis.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
      _infoNotice = null;
      _autoCompletedSession = null;
    });

    await widget.phoneAuthService.verifyPhoneNumber(
      internationalPhone: intlPhone,
      forceResendingToken: isResend ? _resendToken : null,
      onCodeSent: (verificationId, resendToken) {
        if (!mounted) return;
        if (_channel != PayoutChannel.rib && _destController.text.trim().isEmpty) {
          _destController.text = SignaliValidators.normalizePhone(_phoneController.text);
        }
        setState(() {
          _loading = false;
          _otpSent = true;
          _verificationId = verificationId;
          _resendToken = resendToken;
          _infoNotice = 'Code SMS envoyé par Firebase Auth au $intlPhone.';
        });
        _startResendCountdown();
      },
      onAutoCompleted: (session) {
        if (!mounted) return;
        setState(() {
          _loading = false;
          _otpSent = true;
          _autoCompletedSession = session;
          _infoNotice =
              'Vérification SMS automatique réussie (${session.phoneNumber}). Configurez votre canal de retrait et confirmez.';
        });
      },
      onAutoRetrievalTimeout: (verificationId) {
        if (!mounted) return;
        setState(() => _verificationId = verificationId);
      },
      onFailed: (err) {
        if (!mounted) return;
        setState(() {
          _loading = false;
          _error = err.message;
        });
      },
    );
  }

  Future<void> _confirmFirebaseKyc() async {
    final fullName = _fullNameController.text.trim();
    final cin = _cinController.text.trim();
    final otp = _otpController.text.trim();
    final dest = _destController.text.replaceAll(RegExp(r'\s+'), '');

    if (!SignaliValidators.isValidCin(cin)) {
      setState(() => _error = 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.');
      return;
    }
    if (_autoCompletedSession == null) {
      if (_verificationId == null || _verificationId!.isEmpty) {
        setState(() => _error = 'Demandez d’abord l’envoi du code SMS.');
        return;
      }
      if (!SignaliValidators.isValidOtp(otp)) {
        setState(() => _error = 'Saisissez le code OTP SMS à 6 chiffres.');
        return;
      }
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
      final session = _autoCompletedSession ??
          await widget.phoneAuthService.verifySmsCode(
            verificationId: _verificationId!,
            smsCode: otp,
          );

      await widget.store.completeFirebaseKyc(
        firebaseIdToken: session.idToken,
        fullName: fullName,
        cin: cin,
        channel: _channel,
        destination: dest,
      );
      if (!mounted) return;
      _countdownTimer?.cancel();
      setState(() => _loading = false);
      widget.onVerified();
    } on FirebasePhoneAuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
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
            'Connexion SMS Firebase & KYC',
            style: TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w800,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Authentification téléphonique Firebase (format international +216 par défaut), CIN tunisien et canal de versement (70%).',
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
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      width: 126,
                      child: DropdownButtonFormField<String>(
                        value: _countryCode,
                        decoration: const InputDecoration(
                          labelText: 'Indicatif',
                          border: OutlineInputBorder(),
                          contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 16),
                        ),
                        items: _countryPrefixes
                            .map(
                              (item) => DropdownMenuItem<String>(
                                value: item['code'],
                                child: Text(
                                  item['label']!,
                                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                                ),
                              ),
                            )
                            .toList(),
                        onChanged: _loading
                            ? null
                            : (val) {
                                if (val != null) setState(() => _countryCode = val);
                              },
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _phoneController,
                        keyboardType: TextInputType.phone,
                        maxLength: 15,
                        decoration: const InputDecoration(
                          labelText: 'Téléphone mobile',
                          hintText: '22458910',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                ElevatedButton(
                  onPressed: (_loading || (_otpSent && _resendCountdownSeconds > 0))
                      ? null
                      : () => _sendFirebaseOtp(isResend: _otpSent),
                  style: ElevatedButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                    backgroundColor: const Color(0xFF0F172A),
                    foregroundColor: Colors.white,
                  ),
                  child: Text(
                    _loading && !_otpSent
                        ? 'Envoi SMS Firebase...'
                        : _otpSent
                            ? (_resendCountdownSeconds > 0
                                ? 'Renvoyer le code dans ${_resendCountdownSeconds}s'
                                : 'Renvoyer le code SMS')
                            : 'Envoyer le code SMS Firebase',
                  ),
                ),
                if (_infoNotice != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: const Color(0xFFECFDF5),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(color: const Color(0xFFA7F3D0)),
                    ),
                    child: Text(
                      _infoNotice!,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: Color(0xFF059669),
                      ),
                    ),
                  ),
                ],
                if (_otpSent) ...[
                  const SizedBox(height: 16),
                  if (_autoCompletedSession == null) ...[
                    TextField(
                      controller: _otpController,
                      keyboardType: TextInputType.number,
                      maxLength: 6,
                      decoration: const InputDecoration(
                        labelText: 'Code OTP SMS à 6 chiffres',
                        hintText: '123456',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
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
                    onPressed: _loading ? null : _confirmFirebaseKyc,
                    style: ElevatedButton.styleFrom(
                      minimumSize: const Size.fromHeight(48),
                      backgroundColor: const Color(0xFF059669),
                      foregroundColor: Colors.white,
                    ),
                    child: Text(
                      _loading ? 'Synchronisation Signali...' : 'Valider et lier mon compte Signali',
                    ),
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
