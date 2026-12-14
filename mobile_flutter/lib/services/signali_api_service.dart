import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../models/signali_models.dart';
import 'biometric_auth_service.dart';
import 'firebase_phone_auth_service.dart';

class SignaliApiException implements Exception {
  final String message;
  final int statusCode;
  final String code;

  const SignaliApiException({
    required this.message,
    required this.statusCode,
    required this.code,
  });

  @override
  String toString() => message;
}

class OtpRequestOutcome {
  final bool sent;
  final int expiresInSeconds;
  final String? sandboxOtpPreview;

  const OtpRequestOutcome({
    required this.sent,
    required this.expiresInSeconds,
    this.sandboxOtpPreview,
  });
}

class AdminStatusOutcome {
  final bool envPasscodeConfigured;
  final bool needsInitialClaim;
  final SignaliStats stats;

  const AdminStatusOutcome({
    required this.envPasscodeConfigured,
    required this.needsInitialClaim,
    required this.stats,
  });
}

class ResetTestOutcome {
  final int clearedUsers;
  final int clearedReports;
  final int clearedWithdrawals;
  final int clearedMediaFiles;
  final int preservedAdmins;
  final SignaliStats stats;

  const ResetTestOutcome({
    required this.clearedUsers,
    required this.clearedReports,
    required this.clearedWithdrawals,
    required this.clearedMediaFiles,
    required this.preservedAdmins,
    required this.stats,
  });
}

class SignaliApiService {
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://api.signali.tn',
  );

  static const int maxImageBytes = 5 * 1024 * 1024;
  static const Duration _requestTimeout = Duration(seconds: 12);

  final http.Client _client;
  SignaliApiService({http.Client? client}) : _client = client ?? http.Client();

  Map<String, String> _headers({String? bearerToken, bool jsonBody = true}) {
    final headers = <String, String>{
      'Accept': 'application/json',
    };
    if (jsonBody) {
      headers['Content-Type'] = 'application/json';
    }
    if (bearerToken != null && bearerToken.isNotEmpty) {
      headers['Authorization'] = 'Bearer $bearerToken';
    }
    return headers;
  }

  Map<String, dynamic> _decodeJson(http.Response res) {
    if (res.body.isEmpty) {
      return <String, dynamic>{};
    }
    try {
      final decoded = jsonDecode(res.body);
      if (decoded is Map<String, dynamic>) {
        return decoded;
      }
      return <String, dynamic>{};
    } catch (_) {
      return <String, dynamic>{};
    }
  }

  Never _throwForResponse(http.Response res) {
    final payload = _decodeJson(res);
    throw SignaliApiException(
      message: (payload['error'] ?? 'Erreur serveur (${res.statusCode}).').toString(),
      statusCode: res.statusCode,
      code: (payload['code'] ?? 'HTTP_${res.statusCode}').toString(),
    );
  }

  Future<http.Response> _send(Future<http.Response> Function() fn) async {
    try {
      final res = await fn().timeout(_requestTimeout);
      if (res.statusCode < 200 || res.statusCode >= 300) {
        _throwForResponse(res);
      }
      return res;
    } on SignaliApiException {
      rethrow;
    } on TimeoutException {
      throw const SignaliApiException(
        message: 'Délai réseau dépassé. Vérifiez la connexion au serveur Signali.',
        statusCode: 408,
        code: 'NETWORK_TIMEOUT',
      );
    } on SocketException {
      throw const SignaliApiException(
        message: 'Serveur Signali inaccessible. Vérifiez votre connexion Internet.',
        statusCode: 0,
        code: 'NETWORK_UNREACHABLE',
      );
    } on http.ClientException {
      throw const SignaliApiException(
        message: 'Connexion réseau interrompue avec le serveur Signali.',
        statusCode: 0,
        code: 'CLIENT_NETWORK_ERROR',
      );
    }
  }

  Future<Map<String, dynamic>> bootstrap({String? citizenToken}) async {
    final res = await _send(
      () => _client.get(
        Uri.parse('$baseUrl/api/bootstrap'),
        headers: _headers(bearerToken: citizenToken, jsonBody: false),
      ),
    );
    return _decodeJson(res);
  }

  Future<OtpRequestOutcome> requestSmsOtp({
    required String cin,
    required String phone,
  }) async {
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/auth/request-otp'),
        headers: _headers(),
        body: jsonEncode({
          'cin': cin.trim(),
          'phone': SignaliValidators.normalizePhone(phone),
        }),
      ),
    );
    final data = _decodeJson(res);
    return OtpRequestOutcome(
      sent: data['sent'] == true,
      expiresInSeconds: (data['expiresInSeconds'] as num?)?.toInt() ?? 300,
      sandboxOtpPreview: data['sandboxOtpPreview']?.toString(),
    );
  }

  Future<Map<String, dynamic>> verifyKycProfile({
    required String fullName,
    required String cin,
    required String phone,
    required String otpCode,
    required PayoutChannel channel,
    required String destination,
    String? password,
  }) async {
    final payload = <String, dynamic>{
      'fullName': fullName.trim().isEmpty ? 'Citoyen Vérifié' : fullName.trim(),
      'cin': cin.trim(),
      'phone': SignaliValidators.normalizePhone(phone),
      'otp': otpCode.trim(),
      'payoutChannel': SignaliValidators.channelLabel(channel),
      'payoutDestination': destination.replaceAll(RegExp(r'\s+'), ''),
    };
    if (password != null && password.isNotEmpty) {
      payload['password'] = password;
    }
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/auth/verify-kyc'),
        headers: _headers(),
        body: jsonEncode(payload),
      ),
    );
    return _decodeJson(res);
  }

  Future<void> checkSignupAvailability({
    required String cin,
    required String phone,
    required String password,
  }) async {
    await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/auth/signup/check'),
        headers: _headers(),
        body: jsonEncode({
          'cin': cin.trim(),
          'phone': phone.trim(),
          'password': password,
        }),
      ),
    );
  }

  Future<void> _validateLocalImageFile(String localPath) async {
    final file = File(localPath);
    if (!await file.exists()) {
      throw const SignaliApiException(
        message: 'La photo capturée est introuvable sur l’appareil.',
        statusCode: 400,
        code: 'MISSING_LOCAL_FILE',
      );
    }
    final byteLength = await file.length();
    if (byteLength <= 0 || byteLength > maxImageBytes) {
      throw const SignaliApiException(
        message: 'Image invalide ou supérieure à 5 Mo.',
        statusCode: 413,
        code: 'INVALID_IMAGE_SIZE',
      );
    }
    final lowerPath = localPath.toLowerCase();
    final validExt = lowerPath.endsWith('.jpg') ||
        lowerPath.endsWith('.jpeg') ||
        lowerPath.endsWith('.png') ||
        lowerPath.endsWith('.webp');
    if (!validExt) {
      throw const SignaliApiException(
        message: 'Format d’image non autorisé (JPEG, PNG ou WebP requis).',
        statusCode: 415,
        code: 'UNSUPPORTED_IMAGE_EXTENSION',
      );
    }
  }

  Future<CinOcrExtractedData?> extractCinOcr({
    required String rectoPath,
    required String versoPath,
  }) async {
    await _validateLocalImageFile(rectoPath);
    await _validateLocalImageFile(versoPath);

    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/api/auth/cin-ocr'),
      );
      request.headers.addAll(_headers(jsonBody: false));
      request.files.add(await http.MultipartFile.fromPath('recto', rectoPath));
      request.files.add(await http.MultipartFile.fromPath('verso', versoPath));

      final streamed = await request.send().timeout(_requestTimeout);
      final res = await http.Response.fromStream(streamed);
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return null;
      }
      final data = _decodeJson(res);
      final ext = data['extracted'];
      if (ext is Map<String, dynamic>) {
        return CinOcrExtractedData.fromJson(ext);
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  Future<Map<String, dynamic>> verifyFirebaseKycProfile({
    required String firebaseIdToken,
    required String fullName,
    required String cin,
    required PayoutChannel channel,
    required String destination,
    String? firstName,
    String? lastName,
    String? birthDate,
    String? birthPlace,
    String? address,
    String? cinRectoPath,
    String? cinVersoPath,
    String? password,
    String? mode,
  }) async {
    if (cinRectoPath != null && cinVersoPath != null) {
      await _validateLocalImageFile(cinRectoPath);
      await _validateLocalImageFile(cinVersoPath);

      try {
        final request = http.MultipartRequest(
          'POST',
          Uri.parse('$baseUrl/api/auth/firebase-kyc'),
        );
        request.headers.addAll(_headers(jsonBody: false));
        request.fields['idToken'] = firebaseIdToken;
        request.fields['fullName'] = fullName.trim().isEmpty ? 'Citoyen Vérifié' : fullName.trim();
        request.fields['cin'] = cin.trim();
        request.fields['payoutChannel'] = SignaliValidators.channelLabel(channel);
        request.fields['payoutDestination'] = destination.replaceAll(RegExp(r'\s+'), '');
        if (firstName != null) request.fields['firstName'] = firstName.trim();
        if (lastName != null) request.fields['lastName'] = lastName.trim();
        if (birthDate != null) request.fields['birthDate'] = birthDate.trim();
        if (birthPlace != null) request.fields['birthPlace'] = birthPlace.trim();
        if (address != null) request.fields['address'] = address.trim();
        if (password != null && password.isNotEmpty) request.fields['password'] = password;
        if (mode != null && mode.isNotEmpty) request.fields['mode'] = mode;
        request.files.add(await http.MultipartFile.fromPath('cinRecto', cinRectoPath));
        request.files.add(await http.MultipartFile.fromPath('cinVerso', cinVersoPath));

        final streamed = await request.send().timeout(_requestTimeout);
        final res = await http.Response.fromStream(streamed);
        if (res.statusCode < 200 || res.statusCode >= 300) {
          _throwForResponse(res);
        }
        return _decodeJson(res);
      } on SignaliApiException {
        rethrow;
      } on TimeoutException {
        throw const SignaliApiException(
          message: 'Délai dépassé lors de l’envoi sécurisé des photos CIN.',
          statusCode: 408,
          code: 'UPLOAD_TIMEOUT',
        );
      } on SocketException {
        throw const SignaliApiException(
          message: 'Serveur Signali inaccessible. Vérifiez votre connexion Internet.',
          statusCode: 0,
          code: 'NETWORK_UNREACHABLE',
        );
      }
    }

    final payload = <String, dynamic>{
      'idToken': firebaseIdToken,
      'fullName': fullName.trim().isEmpty ? 'Citoyen Vérifié' : fullName.trim(),
      'cin': cin.trim(),
      'payoutChannel': SignaliValidators.channelLabel(channel),
      'payoutDestination': destination.replaceAll(RegExp(r'\s+'), ''),
    };
    if (firstName != null) payload['firstName'] = firstName.trim();
    if (lastName != null) payload['lastName'] = lastName.trim();
    if (birthDate != null) payload['birthDate'] = birthDate.trim();
    if (birthPlace != null) payload['birthPlace'] = birthPlace.trim();
    if (address != null) payload['address'] = address.trim();
    if (password != null && password.isNotEmpty) {
      payload['password'] = password;
    }
    if (mode != null && mode.isNotEmpty) {
      payload['mode'] = mode;
    }
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/auth/firebase-kyc'),
        headers: _headers(),
        body: jsonEncode(payload),
      ),
    );
    return _decodeJson(res);
  }

  Future<Map<String, dynamic>> loginCitizen({
    required String identifier,
    required String password,
  }) async {
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/auth/login'),
        headers: _headers(),
        body: jsonEncode({
          'identifier': identifier.trim(),
          'password': password,
        }),
      ),
    );
    return _decodeJson(res);
  }

  Future<CitizenReport> submitReport({
    required String citizenToken,
    required InfractionCategory category,
    required String subCategory,
    required String location,
    required String gpsCoords,
    required String timestamp,
    required String localEvidencePath,
    String? licensePlate,
  }) async {
    final file = File(localEvidencePath);
    if (!await file.exists()) {
      throw const SignaliApiException(
        message: 'La photo capturée est introuvable sur l’appareil.',
        statusCode: 400,
        code: 'MISSING_LOCAL_FILE',
      );
    }
    final byteLength = await file.length();
    if (byteLength <= 0 || byteLength > maxImageBytes) {
      throw const SignaliApiException(
        message: 'Image invalide ou supérieure à 5 Mo.',
        statusCode: 413,
        code: 'INVALID_IMAGE_SIZE',
      );
    }
    final lowerPath = localEvidencePath.toLowerCase();
    final validExt = lowerPath.endsWith('.jpg') ||
        lowerPath.endsWith('.jpeg') ||
        lowerPath.endsWith('.png') ||
        lowerPath.endsWith('.webp');
    if (!validExt) {
      throw const SignaliApiException(
        message: 'Format d’image non autorisé (JPEG, PNG ou WebP requis).',
        statusCode: 415,
        code: 'UNSUPPORTED_IMAGE_EXTENSION',
      );
    }

    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/api/reports'),
      );
      request.headers.addAll(_headers(bearerToken: citizenToken, jsonBody: false));
      request.fields['category'] = category.name;
      request.fields['subCategory'] = subCategory.trim();
      request.fields['location'] = location.trim();
      request.fields['gpsCoords'] = gpsCoords.trim();
      request.fields['timestamp'] = timestamp.trim();
      if (licensePlate != null && licensePlate.trim().isNotEmpty) {
        request.fields['licensePlate'] = SignaliValidators.normalizePlate(licensePlate);
      }
      request.files.add(await http.MultipartFile.fromPath('evidence', localEvidencePath));

      final streamed = await request.send().timeout(_requestTimeout);
      final res = await http.Response.fromStream(streamed);
      if (res.statusCode < 200 || res.statusCode >= 300) {
        _throwForResponse(res);
      }
      final data = _decodeJson(res);
      final reportJson = data['report'];
      if (reportJson is! Map<String, dynamic>) {
        throw const SignaliApiException(
          message: 'Réponse serveur invalide lors de l’envoi du signalement.',
          statusCode: 500,
          code: 'INVALID_SERVER_PAYLOAD',
        );
      }
      return CitizenReport.fromJson(reportJson);
    } on SignaliApiException {
      rethrow;
    } on TimeoutException {
      throw const SignaliApiException(
        message: 'Délai dépassé lors du téléversement de la preuve photo.',
        statusCode: 408,
        code: 'UPLOAD_TIMEOUT',
      );
    } on SocketException {
      throw const SignaliApiException(
        message: 'Connexion impossible au serveur Signali pour envoyer le signalement.',
        statusCode: 0,
        code: 'NETWORK_UNREACHABLE',
      );
    }
  }

  Future<Map<String, dynamic>> requestWithdrawal({
    required String citizenToken,
    required double amountTnd,
    required PayoutChannel channel,
    required String destination,
  }) async {
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/wallet/withdraw'),
        headers: _headers(bearerToken: citizenToken),
        body: jsonEncode({
          'amountTnd': amountTnd,
          'channel': SignaliValidators.channelLabel(channel),
          'destination': destination.replaceAll(RegExp(r'\s+'), ''),
        }),
      ),
    );
    return _decodeJson(res);
  }

  Future<AdminStatusOutcome> fetchAdminStatus() async {
    final res = await _send(
      () => _client.get(
        Uri.parse('$baseUrl/api/admin/status'),
        headers: _headers(jsonBody: false),
      ),
    );
    final data = _decodeJson(res);
    return AdminStatusOutcome(
      envPasscodeConfigured: data['envPasscodeConfigured'] == true,
      needsInitialClaim: data['needsInitialClaim'] == true,
      stats: SignaliStats.fromJson((data['stats'] as Map<String, dynamic>?) ?? {}),
    );
  }

  Future<String> adminBootstrapClaim({
    required String email,
    required String password,
  }) async {
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/admin/bootstrap-claim'),
        headers: _headers(),
        body: jsonEncode({'email': email.trim(), 'password': password}),
      ),
    );
    final data = _decodeJson(res);
    return (data['token'] ?? '').toString();
  }

  Future<String> adminLogin({
    required String email,
    required String password,
  }) async {
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/admin/login'),
        headers: _headers(),
        body: jsonEncode({'email': email.trim(), 'password': password}),
      ),
    );
    final data = _decodeJson(res);
    return (data['token'] ?? '').toString();
  }

  Future<List<CitizenReport>> fetchAuthorityReports({required String adminToken}) async {
    final res = await _send(
      () => _client.get(
        Uri.parse('$baseUrl/api/authority/reports'),
        headers: _headers(bearerToken: adminToken, jsonBody: false),
      ),
    );
    final data = _decodeJson(res);
    final rawList = (data['reports'] as List<dynamic>?) ?? <dynamic>[];
    return rawList
        .whereType<Map<String, dynamic>>()
        .map(CitizenReport.fromJson)
        .toList();
  }

  Future<FineDistribution> validateReportOnBackend({
    required String adminToken,
    required String reportId,
    required double approvedFineTnd,
  }) async {
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/authority/reports/$reportId/validate'),
        headers: _headers(bearerToken: adminToken),
        body: jsonEncode({'approvedFineTnd': approvedFineTnd}),
      ),
    );
    final data = _decodeJson(res);
    final dist = (data['distribution'] as Map<String, dynamic>?) ?? <String, dynamic>{};
    return FineDistribution(
      totalFineTnd: (dist['totalFineTnd'] as num?)?.toDouble() ?? approvedFineTnd,
      citizenShareTnd: (dist['citizenShareTnd'] as num?)?.toDouble() ??
          FineDistribution.compute(approvedFineTnd).citizenShareTnd,
      stateShareTnd: (dist['stateShareTnd'] as num?)?.toDouble() ??
          FineDistribution.compute(approvedFineTnd).stateShareTnd,
      platformShareTnd: (dist['platformShareTnd'] as num?)?.toDouble() ??
          FineDistribution.compute(approvedFineTnd).platformShareTnd,
    );
  }

  Future<void> rejectReportOnBackend({
    required String adminToken,
    required String reportId,
    required String reason,
  }) async {
    await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/authority/reports/$reportId/reject'),
        headers: _headers(bearerToken: adminToken),
        body: jsonEncode({'reason': reason.trim()}),
      ),
    );
  }

  Future<ResetTestOutcome> resetTestData({required String adminToken}) async {
    final res = await _send(
      () => _client.post(
        Uri.parse('$baseUrl/api/admin/reset-test-data'),
        headers: _headers(bearerToken: adminToken),
        body: jsonEncode(<String, dynamic>{}),
      ),
    );
    final data = _decodeJson(res);
    return ResetTestOutcome(
      clearedUsers: (data['clearedUsers'] as num?)?.toInt() ?? 0,
      clearedReports: (data['clearedReports'] as num?)?.toInt() ?? 0,
      clearedWithdrawals: (data['clearedWithdrawals'] as num?)?.toInt() ?? 0,
      clearedMediaFiles: (data['clearedMediaFiles'] as num?)?.toInt() ?? 0,
      preservedAdmins: (data['preservedAdmins'] as num?)?.toInt() ?? 0,
      stats: SignaliStats.fromJson((data['stats'] as Map<String, dynamic>?) ?? {}),
    );
  }
}

class SignaliStore extends ChangeNotifier {
  final SignaliApiService api;

  String? citizenToken;
  String? adminToken;
  CitizenUser? user;
  double balanceTnd = 0.0;
  List<CitizenReport> reports = <CitizenReport>[];
  List<CitizenReport> authorityReports = <CitizenReport>[];
  List<WithdrawalRecord> withdrawals = <WithdrawalRecord>[];
  SignaliStats stats = const SignaliStats();

  SignaliStore({SignaliApiService? api}) : api = api ?? SignaliApiService();

  Future<void> refreshSession() async {
    final data = await api.bootstrap(citizenToken: citizenToken);
    final statsJson = data['stats'] as Map<String, dynamic>?;
    if (statsJson != null) {
      stats = SignaliStats.fromJson(statsJson);
    }
    if (data['authenticated'] == true && data['user'] is Map<String, dynamic>) {
      user = CitizenUser.fromJson(data['user'] as Map<String, dynamic>);
      balanceTnd = (data['balanceTnd'] as num?)?.toDouble() ?? user!.balanceTnd;
      reports = ((data['reports'] as List<dynamic>?) ?? <dynamic>[])
          .whereType<Map<String, dynamic>>()
          .map(CitizenReport.fromJson)
          .toList();
      withdrawals = ((data['withdrawals'] as List<dynamic>?) ?? <dynamic>[])
          .whereType<Map<String, dynamic>>()
          .map(WithdrawalRecord.fromJson)
          .toList();
    } else {
      citizenToken = null;
      user = null;
      balanceTnd = 0.0;
      reports = <CitizenReport>[];
      withdrawals = <WithdrawalRecord>[];
    }
    notifyListeners();
  }

  Future<void> completeKyc({
    required String fullName,
    required String cin,
    required String phone,
    required String otpCode,
    required PayoutChannel channel,
    required String destination,
    String? password,
  }) async {
    final data = await api.verifyKycProfile(
      fullName: fullName,
      cin: cin,
      phone: phone,
      otpCode: otpCode,
      channel: channel,
      destination: destination,
      password: password,
    );
    _applyAuthenticatedSession(data, fallbackError: 'Jeton citoyen manquant dans la réponse KYC.');
  }

  Future<void> completeFirebaseKyc({
    required String firebaseIdToken,
    required String fullName,
    required String cin,
    required PayoutChannel channel,
    required String destination,
    String? firstName,
    String? lastName,
    String? birthDate,
    String? birthPlace,
    String? address,
    String? cinRectoPath,
    String? cinVersoPath,
    String? password,
    String? mode,
  }) async {
    final data = await api.verifyFirebaseKycProfile(
      firebaseIdToken: firebaseIdToken,
      fullName: fullName,
      cin: cin,
      channel: channel,
      destination: destination,
      firstName: firstName,
      lastName: lastName,
      birthDate: birthDate,
      birthPlace: birthPlace,
      address: address,
      cinRectoPath: cinRectoPath,
      cinVersoPath: cinVersoPath,
      password: password,
      mode: mode,
    );
    _applyAuthenticatedSession(data, fallbackError: 'Jeton citoyen manquant après liaison Firebase.');
  }

  Future<void> loginCitizen({
    required String identifier,
    required String password,
  }) async {
    final data = await api.loginCitizen(
      identifier: identifier,
      password: password,
    );
    _applyAuthenticatedSession(data, fallbackError: 'Jeton citoyen manquant après connexion.');
  }

  void _applyAuthenticatedSession(
    Map<String, dynamic> data, {
    required String fallbackError,
  }) {
    citizenToken = (data['token'] ?? '').toString();
    if (citizenToken == null || citizenToken!.isEmpty || data['user'] is! Map<String, dynamic>) {
      throw SignaliApiException(
        message: fallbackError,
        statusCode: 500,
        code: 'MISSING_CITIZEN_TOKEN',
      );
    }
    user = CitizenUser.fromJson(data['user'] as Map<String, dynamic>);
    balanceTnd = (data['balanceTnd'] as num?)?.toDouble() ?? user!.balanceTnd;
    reports = ((data['reports'] as List<dynamic>?) ?? <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(CitizenReport.fromJson)
        .toList();
    withdrawals = ((data['withdrawals'] as List<dynamic>?) ?? <dynamic>[])
        .whereType<Map<String, dynamic>>()
        .map(WithdrawalRecord.fromJson)
        .toList();
    notifyListeners();
  }

  Future<CitizenReport> submitNewReport({
    required InfractionCategory category,
    required String subCategory,
    required String location,
    required String gpsCoords,
    required String timestamp,
    required String localEvidencePath,
    String? licensePlate,
  }) async {
    final token = citizenToken;
    if (token == null || token.isEmpty || user == null) {
      throw const SignaliApiException(
        message: 'Vérification KYC requise avant d’envoyer un signalement.',
        statusCode: 401,
        code: 'KYC_REQUIRED',
      );
    }
    final created = await api.submitReport(
      citizenToken: token,
      category: category,
      subCategory: subCategory,
      location: location,
      gpsCoords: gpsCoords,
      timestamp: timestamp,
      localEvidencePath: localEvidencePath,
      licensePlate: licensePlate,
    );
    reports = <CitizenReport>[created, ...reports];
    notifyListeners();
    return created;
  }

  Future<WithdrawalRecord> requestPayout({
    required double amountTnd,
    required PayoutChannel channel,
    required String destination,
  }) async {
    final token = citizenToken;
    if (token == null || token.isEmpty || user == null) {
      throw const SignaliApiException(
        message: 'Connectez-vous via KYC avant de demander un retrait.',
        statusCode: 401,
        code: 'KYC_REQUIRED',
      );
    }
    final data = await api.requestWithdrawal(
      citizenToken: token,
      amountTnd: amountTnd,
      channel: channel,
      destination: destination,
    );
    balanceTnd = (data['newBalanceTnd'] as num?)?.toDouble() ??
        double.parse((balanceTnd - amountTnd).clamp(0, 999999).toStringAsFixed(2));
    final record = WithdrawalRecord.fromJson(
      (data['record'] as Map<String, dynamic>?) ?? <String, dynamic>{},
    );
    withdrawals = <WithdrawalRecord>[record, ...withdrawals];
    notifyListeners();
    return record;
  }

  Future<void> authenticateAdmin({
    required String email,
    required String password,
    required bool initialClaim,
  }) async {
    final token = initialClaim
        ? await api.adminBootstrapClaim(email: email, password: password)
        : await api.adminLogin(email: email, password: password);
    if (token.isEmpty) {
      throw const SignaliApiException(
        message: 'Jeton administrateur introuvable.',
        statusCode: 500,
        code: 'MISSING_ADMIN_TOKEN',
      );
    }
    adminToken = token;
    authorityReports = await api.fetchAuthorityReports(adminToken: token);
    notifyListeners();
  }

  Future<void> refreshAuthorityQueue() async {
    final token = adminToken;
    if (token == null || token.isEmpty) return;
    authorityReports = await api.fetchAuthorityReports(adminToken: token);
    notifyListeners();
  }

  Future<FineDistribution> validateReport(String reportId, double fineTnd) async {
    final token = adminToken;
    if (token == null || token.isEmpty) {
      throw const SignaliApiException(
        message: 'Connexion autorité requise.',
        statusCode: 401,
        code: 'ADMIN_REQUIRED',
      );
    }
    final split = await api.validateReportOnBackend(
      adminToken: token,
      reportId: reportId,
      approvedFineTnd: fineTnd,
    );
    await refreshAuthorityQueue();
    if (citizenToken != null) {
      await refreshSession();
    }
    return split;
  }

  Future<void> rejectReport(String reportId, String reason) async {
    final token = adminToken;
    if (token == null || token.isEmpty) {
      throw const SignaliApiException(
        message: 'Connexion autorité requise.',
        statusCode: 401,
        code: 'ADMIN_REQUIRED',
      );
    }
    await api.rejectReportOnBackend(
      adminToken: token,
      reportId: reportId,
      reason: reason,
    );
    await refreshAuthorityQueue();
    if (citizenToken != null) {
      await refreshSession();
    }
  }

  Future<ResetTestOutcome> resetTestData() async {
    final token = adminToken;
    if (token == null || token.isEmpty) {
      throw const SignaliApiException(
        message: 'Authentification administrateur requise pour purger les données.',
        statusCode: 401,
        code: 'ADMIN_REQUIRED',
      );
    }
    final outcome = await api.resetTestData(adminToken: token);
    citizenToken = null;
    user = null;
    balanceTnd = 0.0;
    reports = <CitizenReport>[];
    authorityReports = <CitizenReport>[];
    withdrawals = <WithdrawalRecord>[];
    stats = outcome.stats;
    await FirebasePhoneAuthService().signOut();
    await BiometricAuthService().clearCredentials();
    notifyListeners();
    return outcome;
  }

  Future<void> signOutCitizen() async {
    citizenToken = null;
    user = null;
    balanceTnd = 0.0;
    reports = <CitizenReport>[];
    withdrawals = <WithdrawalRecord>[];
    await FirebasePhoneAuthService().signOut();
    notifyListeners();
  }

  void signOutAdmin() {
    adminToken = null;
    authorityReports = <CitizenReport>[];
    notifyListeners();
  }
}
