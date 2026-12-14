import 'dart:async';
import 'package:flutter/material.dart';
import '../models/signali_models.dart';
import '../services/biometric_auth_service.dart';
import '../services/firebase_phone_auth_service.dart';
import '../services/signali_api_service.dart';
import 'kyc_cin_step3_widget.dart';

class KycAuthScreen extends StatefulWidget {
  final SignaliStore store;
  final FirebasePhoneAuthService phoneAuthService;
  final BiometricAuthService biometricAuthService;
  final VoidCallback onVerified;

  KycAuthScreen({
    super.key,
    required this.store,
    FirebasePhoneAuthService? phoneAuthService,
    BiometricAuthService? biometricAuthService,
    required this.onVerified,
  })  : phoneAuthService = phoneAuthService ?? FirebasePhoneAuthService(),
        biometricAuthService = biometricAuthService ?? BiometricAuthService();

  @override
  State<KycAuthScreen> createState() => _KycAuthScreenState();
}

enum _AuthTab { login, signup }

enum _SignupStep { identity, otp, payout }

class _KycAuthScreenState extends State<KycAuthScreen> {
  static const List<Map<String, String>> _countryPrefixes = [
    {'code': '+216', 'label': 'TN (+216)'},
    {'code': '+33', 'label': 'FR (+33)'},
    {'code': '+213', 'label': 'DZ (+213)'},
    {'code': '+212', 'label': 'MA (+212)'},
    {'code': '+39', 'label': 'IT (+39)'},
    {'code': '+1', 'label': 'US/CA (+1)'},
  ];

  _AuthTab _authTab = _AuthTab.login;
  _SignupStep _signupStep = _SignupStep.identity;

  // Contrôleurs Connexion
  final TextEditingController _loginIdentifierController = TextEditingController();
  final TextEditingController _loginPasswordController = TextEditingController();
  final TextEditingController _loginPhoneController = TextEditingController();
  final TextEditingController _loginOtpController = TextEditingController();
  bool _obscureLoginPassword = true;
  bool _needsLoginPhoneOtp = false;
  String? _loginVerificationId;
  int? _loginResendToken;

  // État biométrique (local_auth + flutter_secure_storage)
  bool _biometricAvailable = false;
  bool _hasBiometricCredentials = false;
  String? _savedBioHint;

  // Contrôleurs Inscription (Étape 1 -> Étape 2 Firebase OTP -> Étape 3 CIN + Retrait)
  late final TextEditingController _fullNameController;
  late final TextEditingController _cinController;
  late final TextEditingController _phoneController;
  final TextEditingController _signupPasswordController = TextEditingController();
  final TextEditingController _signupConfirmController = TextEditingController();
  bool _obscureSignupPassword = true;
  final TextEditingController _otpController = TextEditingController();
  late final TextEditingController _destController;

  String _countryCode = '+216';
  late PayoutChannel _channel;
  bool _loading = false;
  String? _verificationId;
  int? _resendToken;
  FirebasePhoneSession? _verifiedFirebaseSession;
  int _resendCountdownSeconds = 0;
  Timer? _countdownTimer;
  String? _infoNotice;
  String? _error;

  @override
  void initState() {
    super.initState();
    final current = widget.store.user;
    if (current != null) {
      _authTab = _AuthTab.signup;
    }
    _fullNameController = TextEditingController(text: current?.fullName ?? '');
    _cinController = TextEditingController(text: current?.cin ?? '');
    _phoneController = TextEditingController(text: current?.phone ?? '');
    _channel = current?.payoutChannel ?? PayoutChannel.d17;
    _destController = TextEditingController(text: current?.payoutDestination ?? '');
    _refreshBiometricState();
  }

  @override
  void dispose() {
    _countdownTimer?.cancel();
    _loginIdentifierController.dispose();
    _loginPasswordController.dispose();
    _loginPhoneController.dispose();
    _loginOtpController.dispose();
    _fullNameController.dispose();
    _cinController.dispose();
    _phoneController.dispose();
    _signupPasswordController.dispose();
    _signupConfirmController.dispose();
    _otpController.dispose();
    _destController.dispose();
    super.dispose();
  }

  Future<void> _refreshBiometricState() async {
    final available = await widget.biometricAuthService.isBiometricAvailable();
    final hasCreds = await widget.biometricAuthService.hasSavedCredentials();
    final hint = hasCreds ? await widget.biometricAuthService.getSavedIdentifierHint() : null;
    if (!mounted) return;
    setState(() {
      _biometricAvailable = available;
      _hasBiometricCredentials = hasCreds;
      _savedBioHint = hint;
    });
  }

  Future<void> _maybeOfferBiometricEnrollment({
    required String identifier,
    required String password,
  }) async {
    if (!mounted || !_biometricAvailable || _hasBiometricCredentials) {
      return;
    }
    final wantsBio = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Connexion par empreinte digitale'),
        content: const Text(
          'Souhaitez-vous activer la connexion rapide par empreinte digitale pour vos prochaines ouvertures de Signali ?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Plus tard'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF059669),
              foregroundColor: Colors.white,
            ),
            child: const Text('Activer l’empreinte'),
          ),
        ],
      ),
    );

    if (wantsBio == true) {
      try {
        await widget.biometricAuthService.enableBiometricLogin(
          identifier: identifier,
          password: password,
        );
        await _refreshBiometricState();
      } on BiometricAuthException catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.message)),
        );
      }
    }
  }

  Future<void> _loginWithPassword() async {
    final identifier = _loginIdentifierController.text.trim();
    final password = _loginPasswordController.text;

    if (!SignaliValidators.isValidCitizenIdentifier(identifier)) {
      setState(() => _error = 'Entrez un N° CIN (8 chiffres) ou numéro de téléphone (+216...).');
      return;
    }
    if (!SignaliValidators.isValidPassword(password)) {
      setState(() => _error = 'Le mot de passe doit contenir au moins 8 caractères.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
      _infoNotice = null;
    });

    try {
      await widget.store.loginCitizen(
        identifier: identifier,
        password: password,
      );
      if (!mounted) return;
      setState(() {
        _loading = false;
        _needsLoginPhoneOtp = false;
      });
      await _maybeOfferBiometricEnrollment(
        identifier: identifier,
        password: password,
      );
      if (!mounted) return;
      widget.onVerified();
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'NEEDS_FIREBASE_PHONE_AUTH') {
        final compact = identifier.replaceAll(RegExp(r'[\s()-]'), '');
        if (!SignaliValidators.isValidCin(compact) && _loginPhoneController.text.trim().isEmpty) {
          _loginPhoneController.text = SignaliValidators.normalizePhone(identifier);
        }
        setState(() {
          _loading = false;
          _needsLoginPhoneOtp = true;
          _infoNotice =
              'Nouvel appareil détecté : confirmez votre téléphone par SMS Firebase pour ouvrir votre session Firestore.';
        });
        return;
      }
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _sendLoginPhoneOtp() async {
    final intlPhone = SignaliValidators.formatInternationalPhone(
      _loginPhoneController.text,
      defaultCountryCode: _countryCode,
    );
    if (!SignaliValidators.isValidInternationalPhone(intlPhone)) {
      setState(() => _error = 'Saisissez le numéro de téléphone du compte (+216...).');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
      _infoNotice = null;
    });

    await widget.phoneAuthService.verifyPhoneNumber(
      internationalPhone: intlPhone,
      forceResendingToken: _loginResendToken,
      onCodeSent: (verificationId, resendToken) {
        if (!mounted) return;
        _loginOtpController.clear();
        setState(() {
          _loading = false;
          _loginVerificationId = verificationId;
          _loginResendToken = resendToken;
          _infoNotice = 'Code SMS envoyé au $intlPhone. Saisissez-le pour finaliser la connexion.';
        });
      },
      onAutoCompleted: (_) async {
        if (!mounted) return;
        await _loginWithPassword();
      },
      onAutoRetrievalTimeout: (verificationId) {
        if (!mounted) return;
        setState(() => _loginVerificationId = verificationId);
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

  Future<void> _confirmLoginPhoneOtp() async {
    if (_loginVerificationId == null || _loginVerificationId!.isEmpty) {
      setState(() => _error = 'Demandez d’abord un code SMS.');
      return;
    }
    final otp = _loginOtpController.text.trim();
    if (!SignaliValidators.isValidOtp(otp)) {
      setState(() => _error = 'Saisissez le code SMS à 6 chiffres.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await widget.phoneAuthService.verifySmsCode(
        verificationId: _loginVerificationId!,
        smsCode: otp,
      );
      if (!mounted) return;
      _loginOtpController.clear();
      await _loginWithPassword();
    } on FirebasePhoneAuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _loginWithBiometrics() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final creds = await widget.biometricAuthService.authenticateAndReadCredentials();
      await widget.store.loginCitizen(
        identifier: creds.identifier,
        password: creds.password,
      );
      if (!mounted) return;
      setState(() => _loading = false);
      widget.onVerified();
    } on BiometricAuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    } on SignaliApiException catch (e) {
      if (!mounted) return;
      if (e.code == 'NEEDS_FIREBASE_PHONE_AUTH') {
        _loginIdentifierController.text =
            (await widget.biometricAuthService.getSavedIdentifierHint()) ?? '';
        setState(() {
          _loading = false;
          _needsLoginPhoneOtp = true;
          _infoNotice =
              'Session Firebase expirée sur cet appareil : confirmez votre SMS pour rétablir l’accès biométrique.';
        });
        return;
      }
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  Future<void> _forgetBiometrics() async {
    await widget.biometricAuthService.clearCredentials();
    await _refreshBiometricState();
    if (!mounted) return;
    setState(() => _infoNotice = 'Empreinte digitale dissociée de cet appareil.');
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

  /// Étape 1 -> Vérification unicité CIN/Téléphone côté backend puis envoi obligatoire SMS OTP via Firebase
  Future<void> _submitStep1AndSendFirebaseOtp({bool isResend = false}) async {
    final cin = _cinController.text.trim();
    final intlPhone = _buildInternationalPhone();
    final password = _signupPasswordController.text;
    final confirm = _signupConfirmController.text;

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
    if (!SignaliValidators.isValidPassword(password)) {
      setState(() => _error = 'Choisissez un mot de passe d’au moins 8 caractères.');
      return;
    }
    if (password != confirm) {
      setState(() => _error = 'Les deux mots de passe ne correspondent pas.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
      _infoNotice = null;
      _verifiedFirebaseSession = null;
    });

    if (!isResend && widget.store.user == null) {
      try {
        await widget.store.checkSignupAvailability(
          cin: cin,
          intlPhone: intlPhone,
        );
      } on SignaliApiException catch (e) {
        if (!mounted) return;
        setState(() {
          _loading = false;
          _error = e.message;
        });
        return;
      }
    }

    await widget.phoneAuthService.verifyPhoneNumber(
      internationalPhone: intlPhone,
      forceResendingToken: isResend ? _resendToken : null,
      onCodeSent: (verificationId, resendToken) {
        if (!mounted) return;
        _otpController.clear();
        setState(() {
          _loading = false;
          _verificationId = verificationId;
          _resendToken = resendToken;
          _signupStep = _SignupStep.otp;
          _infoNotice = 'Code SMS envoyé par Firebase Auth au $intlPhone.';
        });
        _startResendCountdown();
      },
      onAutoCompleted: (session) {
        if (!mounted) return;
        _countdownTimer?.cancel();
        if (_channel != PayoutChannel.rib && _destController.text.trim().isEmpty) {
          _destController.text = SignaliValidators.normalizePhone(_phoneController.text);
        }
        setState(() {
          _loading = false;
          _verifiedFirebaseSession = session;
          _signupStep = _SignupStep.payout;
          _infoNotice =
              'Vérification SMS automatique réussie (${session.phoneNumber}). Configurez votre canal de versement.';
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

  /// Étape 2 -> Validation obligatoire du code OTP à 6 chiffres via Firebase avant de débloquer l'étape 3
  Future<void> _verifyOtpStep2() async {
    final otp = _otpController.text.trim();
    if (_verificationId == null || _verificationId!.isEmpty) {
      setState(() => _error = 'Session SMS expirée. Renvoyez un nouveau code.');
      return;
    }
    if (!SignaliValidators.isValidOtp(otp)) {
      setState(() => _error = 'Saisissez le code OTP SMS à 6 chiffres.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final session = await widget.phoneAuthService.verifySmsCode(
        verificationId: _verificationId!,
        smsCode: otp,
      );
      if (!mounted) return;
      _countdownTimer?.cancel();
      if (_channel != PayoutChannel.rib && _destController.text.trim().isEmpty) {
        _destController.text = SignaliValidators.normalizePhone(_phoneController.text);
      }
      setState(() {
        _loading = false;
        _verifiedFirebaseSession = session;
        _signupStep = _SignupStep.payout;
        _infoNotice = 'Numéro ${session.phoneNumber} vérifié par Firebase Phone Auth.';
      });
    } on FirebasePhoneAuthException catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = e.message;
      });
    }
  }

  /// Étape 3 -> Finalisation du compte Signali + photos CIN protégées + profil complet + canal de retrait
  Future<void> _finishSignupPayoutStep3(KycCinFinalPayload payload) async {
    final session = _verifiedFirebaseSession;
    if (session == null) {
      setState(() {
        _signupStep = _SignupStep.otp;
        _error = 'Validez d’abord votre code SMS à 6 chiffres à l’étape 2.';
      });
      return;
    }

    final password = _signupPasswordController.text;

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      await widget.store.completeFirebaseKyc(
        cin: payload.cin,
        intlPhone: session.phoneNumber.isNotEmpty
            ? session.phoneNumber
            : _buildInternationalPhone(),
        firstName: payload.firstName,
        lastName: payload.lastName,
        birthDate: payload.birthDate,
        birthPlace: payload.birthPlace,
        address: payload.address,
        password: password,
        channel: payload.channel,
        destination: payload.destination,
        cinRectoPath: payload.rectoPath,
        cinVersoPath: payload.versoPath,
      );
      if (!mounted) return;
      setState(() => _loading = false);
      await _maybeOfferBiometricEnrollment(
        identifier: payload.cin,
        password: password,
      );
      if (!mounted) return;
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
    final currentUser = widget.store.user;

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text(
            'Espace Citoyen Signali',
            style: TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w800,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Connexion par CIN / téléphone (+216) ou inscription KYC sécurisée avec Firebase Phone Auth.',
            style: TextStyle(fontSize: 13, color: Color(0xFF475569)),
          ),
          if (currentUser != null) ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: const Color(0xFFECFDF5),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFA7F3D0)),
              ),
              child: Row(
                children: [
                  const Icon(Icons.verified_user, color: Color(0xFF059669), size: 20),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Connecté · ${currentUser.fullName} (CIN •••• ${currentUser.cin.length >= 4 ? currentUser.cin.substring(currentUser.cin.length - 4) : currentUser.cin})',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF0F172A),
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: () async {
                      await widget.store.signOutCitizen();
                      if (!mounted) return;
                      setState(() {
                        _authTab = _AuthTab.login;
                        _signupStep = _SignupStep.identity;
                        _verifiedFirebaseSession = null;
                        _infoNotice = 'Session fermée.';
                      });
                    },
                    child: const Text(
                      'Déconnexion',
                      style: TextStyle(color: Color(0xFFDC2626), fontWeight: FontWeight.w700),
                    ),
                  ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 16),
          SegmentedButton<_AuthTab>(
            segments: const [
              ButtonSegment(
                value: _AuthTab.login,
                icon: Icon(Icons.login),
                label: Text('Connexion'),
              ),
              ButtonSegment(
                value: _AuthTab.signup,
                icon: Icon(Icons.person_add_alt_1),
                label: Text('Inscription'),
              ),
            ],
            selected: {_authTab},
            onSelectionChanged: _loading
                ? null
                : (sel) {
                    setState(() {
                      _authTab = sel.first;
                      _error = null;
                      _infoNotice = null;
                    });
                  },
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: _authTab == _AuthTab.login ? _buildLoginForm() : _buildSignupForm(),
          ),
        ],
      ),
    );
  }

  Widget _buildLoginForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _loginIdentifierController,
          keyboardType: TextInputType.text,
          decoration: const InputDecoration(
            labelText: 'Identifiant (CIN 8 chiffres ou Tél +216...)',
            hintText: '09481234 ou +216 22458910',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _loginPasswordController,
          obscureText: _obscureLoginPassword,
          decoration: InputDecoration(
            labelText: 'Mot de passe',
            border: const OutlineInputBorder(),
            suffixIcon: IconButton(
              onPressed: () => setState(() => _obscureLoginPassword = !_obscureLoginPassword),
              icon: Icon(
                _obscureLoginPassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
              ),
            ),
          ),
        ),
        const SizedBox(height: 16),
        ElevatedButton(
          onPressed: _loading ? null : _loginWithPassword,
          style: ElevatedButton.styleFrom(
            minimumSize: const Size.fromHeight(48),
            backgroundColor: const Color(0xFF059669),
            foregroundColor: Colors.white,
          ),
          child: Text(_loading ? 'Connexion en cours...' : 'Se connecter'),
        ),
        if (_needsLoginPhoneOtp) ...[
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFCBD5E1)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Vérification SMS Firebase requise',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _loginPhoneController,
                  keyboardType: TextInputType.phone,
                  decoration: const InputDecoration(
                    labelText: 'Téléphone du compte (+216...)',
                    hintText: '22458910',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  onPressed: _loading ? null : _sendLoginPhoneOtp,
                  child: Text(
                    _loginVerificationId == null ? 'Envoyer le code SMS' : 'Renvoyer le SMS',
                  ),
                ),
                if (_loginVerificationId != null) ...[
                  const SizedBox(height: 8),
                  TextField(
                    controller: _loginOtpController,
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    decoration: const InputDecoration(
                      labelText: 'Code SMS (6 chiffres)',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  ElevatedButton(
                    onPressed: _loading ? null : _confirmLoginPhoneOtp,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: const Color(0xFF0F172A),
                      foregroundColor: Colors.white,
                    ),
                    child: const Text('Valider le SMS et ouvrir la session'),
                  ),
                ],
              ],
            ),
          ),
        ],
        if (_biometricAvailable && _hasBiometricCredentials) ...[
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _loading ? null : _loginWithBiometrics,
            icon: const Icon(Icons.fingerprint, size: 22),
            label: Text(
              _savedBioHint != null
                  ? 'Connexion par empreinte ($_savedBioHint)'
                  : 'Connexion par empreinte digitale',
            ),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(48),
              foregroundColor: const Color(0xFF0F172A),
              side: const BorderSide(color: Color(0xFF0F172A)),
            ),
          ),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: _loading ? null : _forgetBiometrics,
              child: const Text(
                'Oublier l’empreinte enregistrée',
                style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
              ),
            ),
          ),
        ],
        if (_infoNotice != null) ...[
          const SizedBox(height: 12),
          Text(
            _infoNotice!,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: Color(0xFF059669),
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
    );
  }

  Widget _buildSignupStepHeader() {
    final stepNum = _signupStep == _SignupStep.identity
        ? 1
        : _signupStep == _SignupStep.otp
            ? 2
            : 3;

    return Column(
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              'ÉTAPE 0$stepNum / 03',
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w800,
                color: Color(0xFF059669),
              ),
            ),
            Row(
              children: [1, 2, 3]
                  .map(
                    (idx) => Container(
                      width: 28,
                      height: 6,
                      margin: const EdgeInsets.only(left: 6),
                      decoration: BoxDecoration(
                        color: idx <= stepNum
                            ? const Color(0xFF059669)
                            : const Color(0xFFE2E8F0),
                        borderRadius: BorderRadius.circular(99),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ],
        ),
        const SizedBox(height: 14),
        const Divider(height: 1, color: Color(0xFFF1F5F9)),
        const SizedBox(height: 16),
      ],
    );
  }

  Widget _buildSignupForm() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _buildSignupStepHeader(),
        if (_signupStep == _SignupStep.identity) ...[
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
          TextField(
            controller: _signupPasswordController,
            obscureText: _obscureSignupPassword,
            decoration: InputDecoration(
              labelText: 'Mot de passe (min. 8 caractères)',
              border: const OutlineInputBorder(),
              suffixIcon: IconButton(
                onPressed: () => setState(() => _obscureSignupPassword = !_obscureSignupPassword),
                icon: Icon(
                  _obscureSignupPassword ? Icons.visibility_outlined : Icons.visibility_off_outlined,
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _signupConfirmController,
            obscureText: _obscureSignupPassword,
            decoration: const InputDecoration(
              labelText: 'Confirmer le mot de passe',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 16),
          ElevatedButton(
            onPressed: _loading ? null : () => _submitStep1AndSendFirebaseOtp(isResend: false),
            style: ElevatedButton.styleFrom(
              minimumSize: const Size.fromHeight(48),
              backgroundColor: const Color(0xFF059669),
              foregroundColor: Colors.white,
            ),
            child: Text(
              _loading ? 'Vérification & envoi SMS...' : 'Vérifier et envoyer le SMS Firebase',
            ),
          ),
        ],
        if (_signupStep == _SignupStep.otp) ...[
          Text(
            'Validation SMS obligatoire (Firebase Phone Auth)',
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: Color(0xFF0F172A),
            ),
          ),
          const SizedBox(height: 6),
          Text(
            'Entrez le code à 6 chiffres envoyé au ${_buildInternationalPhone()}.',
            style: const TextStyle(fontSize: 12, color: Color(0xFF475569)),
          ),
          const SizedBox(height: 14),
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
          const SizedBox(height: 6),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              TextButton(
                onPressed: (_loading || _resendCountdownSeconds > 0)
                    ? null
                    : () => _submitStep1AndSendFirebaseOtp(isResend: true),
                child: Text(
                  _resendCountdownSeconds > 0
                      ? 'Renvoyer dans ${_resendCountdownSeconds}s'
                      : 'Renvoyer le SMS',
                ),
              ),
              TextButton(
                onPressed: _loading
                    ? null
                    : () {
                        _countdownTimer?.cancel();
                        setState(() {
                          _signupStep = _SignupStep.identity;
                          _error = null;
                          _infoNotice = null;
                        });
                      },
                child: const Text('Modifier mes infos'),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ElevatedButton(
            onPressed: _loading ? null : _verifyOtpStep2,
            style: ElevatedButton.styleFrom(
              minimumSize: const Size.fromHeight(48),
              backgroundColor: const Color(0xFF059669),
              foregroundColor: Colors.white,
            ),
            child: Text(
              _loading ? 'Validation Firebase...' : 'Valider le code SMS (6 chiffres)',
            ),
          ),
        ],
        if (_signupStep == _SignupStep.payout) ...[
          KycCinStep3Widget(
            store: widget.store,
            verifiedPhoneLabel:
                _verifiedFirebaseSession?.phoneNumber ?? _buildInternationalPhone(),
            initialCin: _cinController.text.trim(),
            initialFullName: _fullNameController.text.trim(),
            initialChannel: _channel,
            initialDestination: _destController.text.trim().isNotEmpty
                ? _destController.text.trim()
                : SignaliValidators.normalizePhone(_phoneController.text),
            submitting: _loading,
            serverError: _error,
            onSubmitFinal: _finishSignupPayoutStep3,
          ),
        ],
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
    );
  }
}
