import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:http/http.dart' as http;
import '../firebase_options.dart';
import '../models/signali_models.dart';
import 'biometric_auth_service.dart';
import 'firebase_phone_auth_service.dart';
import 'firestore_storage_service.dart';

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

class ResetTestOutcome {
  final int clearedUsers;
  final int clearedReports;
  final int clearedWithdrawals;
  final int clearedMediaFiles;
  final int clearedComments;
  final SignaliStats stats;

  const ResetTestOutcome({
    required this.clearedUsers,
    required this.clearedReports,
    required this.clearedWithdrawals,
    required this.clearedMediaFiles,
    required this.clearedComments,
    required this.stats,
  });
}

/// Client HTTP strictement limité à l'OCR CIN sans état (`/api/auth/cin-ocr`).
/// Toutes les données et médias sont persistés sur Cloud Firestore et Firebase Storage.
class SignaliApiService {
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://api.signali.tn',
  );

  static const int maxImageBytes = 5 * 1024 * 1024;
  static const Duration _requestTimeout = Duration(seconds: 12);

  final http.Client _client;
  SignaliApiService({http.Client? client}) : _client = client ?? http.Client();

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
      request.headers['Accept'] = 'application/json';
      request.files.add(await http.MultipartFile.fromPath('recto', rectoPath));
      request.files.add(await http.MultipartFile.fromPath('verso', versoPath));

      final streamed = await request.send().timeout(_requestTimeout);
      final res = await http.Response.fromStream(streamed);
      if (res.statusCode < 200 || res.statusCode >= 300) {
        return null;
      }
      final decoded = jsonDecode(res.body);
      if (decoded is Map<String, dynamic> && decoded['extracted'] is Map<String, dynamic>) {
        return CinOcrExtractedData.fromJson(decoded['extracted'] as Map<String, dynamic>);
      }
      return null;
    } catch (_) {
      return null;
    }
  }
}

class SignaliStore extends ChangeNotifier {
  final SignaliApiService api;
  final FirestoreStorageService? _injectedCloud;

  String? citizenToken;
  String? adminToken;
  CitizenUser? user;
  double balanceTnd = 0.0;
  List<CitizenReport> reports = <CitizenReport>[];
  List<CitizenReport> authorityReports = <CitizenReport>[];
  Map<String, CitizenAuthoritySummary> authorityCitizens = <String, CitizenAuthoritySummary>{};
  List<WithdrawalRecord> withdrawals = <WithdrawalRecord>[];
  SignaliStats stats = const SignaliStats();

  SignaliStore({
    SignaliApiService? api,
    FirestoreStorageService? cloud,
  })  : api = api ?? SignaliApiService(),
        _injectedCloud = cloud;

  FirestoreStorageService get _cloud => _injectedCloud ?? FirestoreStorageService();

  Never _rethrowAsSignaliError(Object e) {
    if (e is SignaliApiException) throw e;
    if (e is FirestoreServiceException) {
      throw SignaliApiException(
        message: e.message,
        statusCode: e.statusCode,
        code: e.code,
      );
    }
    if (e is FirebaseException) {
      throw SignaliApiException(
        message: e.message ?? 'Erreur Firebase (${e.code}).',
        statusCode: 500,
        code: e.code,
      );
    }
    throw SignaliApiException(
      message: e.toString(),
      statusCode: 500,
      code: 'CLOUD_ERROR',
    );
  }

  Future<void> checkSignupAvailability({
    required String cin,
    required String intlPhone,
  }) async {
    try {
      await _cloud.checkSignupAvailability(cin: cin, intlPhone: intlPhone);
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<void> refreshSession() async {
    try {
      final firebaseUser = FirebaseAuth.instance.currentUser;
      if (firebaseUser == null) {
        citizenToken = null;
        adminToken = null;
        user = null;
        balanceTnd = 0.0;
        reports = <CitizenReport>[];
        withdrawals = <WithdrawalRecord>[];
        notifyListeners();
        return;
      }

      if ((firebaseUser.email ?? '').toLowerCase() == SignaliFirebaseOptions.adminAuthorityEmail) {
        adminToken = firebaseUser.uid;
      }

      final session = await _cloud.loadCitizenSession(firebaseUser.uid);
      if (session.user != null) {
        citizenToken = firebaseUser.uid;
        user = session.user;
        balanceTnd = session.balanceTnd;
        reports = session.reports;
        withdrawals = session.withdrawals;
      } else {
        citizenToken = null;
        user = null;
        balanceTnd = 0.0;
        reports = <CitizenReport>[];
        withdrawals = <WithdrawalRecord>[];
      }
      notifyListeners();
    } catch (_) {
      // Hors environnement Firebase initialisé (ex: tests unitaires), ne pas planter.
    }
  }

  Future<void> completeFirebaseKyc({
    required String cin,
    required String intlPhone,
    required String firstName,
    required String lastName,
    required String birthDate,
    required String birthPlace,
    required String address,
    required String password,
    required PayoutChannel channel,
    required String destination,
    required String cinRectoPath,
    required String cinVersoPath,
  }) async {
    try {
      final session = await _cloud.completeCitizenSignup(
        cin: cin,
        intlPhone: intlPhone,
        firstName: firstName,
        lastName: lastName,
        birthDate: birthDate,
        birthPlace: birthPlace,
        address: address,
        password: password,
        payoutChannel: channel,
        payoutDestination: destination,
        cinRectoLocalPath: cinRectoPath,
        cinVersoLocalPath: cinVersoPath,
      );
      citizenToken = session.user?.id;
      user = session.user;
      balanceTnd = session.balanceTnd;
      reports = session.reports;
      withdrawals = session.withdrawals;
      notifyListeners();
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<void> loginCitizen({
    required String identifier,
    required String password,
  }) async {
    try {
      final session = await _cloud.loginCitizenWithFirestore(
        identifier: identifier,
        password: password,
      );
      citizenToken = session.user?.id;
      user = session.user;
      balanceTnd = session.balanceTnd;
      reports = session.reports;
      withdrawals = session.withdrawals;
      notifyListeners();
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<CitizenReport> submitNewReport({
    required InfractionCategory category,
    required String subCategory,
    required String location,
    required String gpsCoords,
    required String timestamp,
    required String localEvidencePath,
    EvidenceMediaType mediaType = EvidenceMediaType.image,
    String? licensePlate,
    String? note,
  }) async {
    final currentUser = user;
    final uid = FirebaseAuth.instance.currentUser?.uid ?? currentUser?.id;
    if (uid == null || uid.isEmpty || currentUser == null) {
      throw const SignaliApiException(
        message: 'Vérification KYC requise avant d’envoyer un signalement.',
        statusCode: 401,
        code: 'KYC_REQUIRED',
      );
    }
    try {
      final created = await _cloud.submitReport(
        uid: uid,
        category: category,
        subCategory: subCategory,
        location: location,
        gpsCoords: gpsCoords,
        timestamp: timestamp,
        localEvidencePath: localEvidencePath,
        mediaType: mediaType,
        authorLabel: currentUser.fullName,
        licensePlate: licensePlate,
        note: note,
      );
      reports = <CitizenReport>[created, ...reports];
      notifyListeners();
      return created;
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<List<ReportComment>> listReportComments(String reportId) async {
    try {
      return await _cloud.listReportComments(reportId);
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<ReportComment> addReportComment({
    required String reportId,
    required String authorRole,
    required String authorLabel,
    required String body,
  }) async {
    try {
      return await _cloud.addReportComment(
        reportId: reportId,
        authorRole: authorRole,
        authorLabel: authorLabel,
        body: body,
      );
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<WithdrawalRecord> requestPayout({
    required double amountTnd,
    required PayoutChannel channel,
    required String destination,
  }) async {
    final currentUser = user;
    final uid = FirebaseAuth.instance.currentUser?.uid ?? currentUser?.id;
    if (uid == null || uid.isEmpty || currentUser == null) {
      throw const SignaliApiException(
        message: 'Connectez-vous via KYC avant de demander un retrait.',
        statusCode: 401,
        code: 'KYC_REQUIRED',
      );
    }
    try {
      final res = await _cloud.requestWithdrawal(
        uid: uid,
        currentBalanceTnd: balanceTnd,
        amountTnd: amountTnd,
        channel: channel,
        destination: destination,
      );
      balanceTnd = res['newBalanceTnd'] as double;
      final record = res['record'] as WithdrawalRecord;
      withdrawals = <WithdrawalRecord>[record, ...withdrawals];
      notifyListeners();
      return record;
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<void> authenticateAdminWithGoogle() async {
    try {
      final uid = await _cloud.authenticateAdminWithGoogle();
      adminToken = uid;
      await refreshAuthorityQueue();
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<void> refreshAuthorityQueue() async {
    if (adminToken == null || adminToken!.isEmpty) return;
    try {
      final queue = await _cloud.loadAuthorityQueue();
      authorityReports = queue.reports;
      authorityCitizens = queue.citizenSummaries;
      stats = queue.stats;
      notifyListeners();
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<FineDistribution> validateReport(String reportId, double fineTnd) async {
    if (adminToken == null || adminToken!.isEmpty) {
      throw const SignaliApiException(
        message: 'Connexion autorité requise.',
        statusCode: 401,
        code: 'ADMIN_REQUIRED',
      );
    }
    try {
      final split = await _cloud.validateReport(
        reportId: reportId,
        approvedFineTnd: fineTnd,
      );
      await refreshAuthorityQueue();
      if (citizenToken != null) {
        await refreshSession();
      }
      return split;
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<void> rejectReport(String reportId, String reason) async {
    if (adminToken == null || adminToken!.isEmpty) {
      throw const SignaliApiException(
        message: 'Connexion autorité requise.',
        statusCode: 401,
        code: 'ADMIN_REQUIRED',
      );
    }
    try {
      await _cloud.rejectReport(reportId: reportId, reason: reason);
      await refreshAuthorityQueue();
      if (citizenToken != null) {
        await refreshSession();
      }
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
  }

  Future<ResetTestOutcome> resetTestData() async {
    if (adminToken == null || adminToken!.isEmpty) {
      throw const SignaliApiException(
        message: 'Authentification administrateur requise pour purger les données.',
        statusCode: 401,
        code: 'ADMIN_REQUIRED',
      );
    }
    try {
      final res = await _cloud.resetAllFirestoreAndStorageTestData();
      citizenToken = null;
      user = null;
      balanceTnd = 0.0;
      reports = <CitizenReport>[];
      authorityReports = <CitizenReport>[];
      authorityCitizens = <String, CitizenAuthoritySummary>{};
      withdrawals = <WithdrawalRecord>[];
      stats = const SignaliStats();
      await BiometricAuthService().clearCredentials();
      notifyListeners();
      return ResetTestOutcome(
        clearedUsers: res.clearedUsers,
        clearedReports: res.clearedReports,
        clearedWithdrawals: res.clearedWithdrawals,
        clearedMediaFiles: res.clearedMediaFiles,
        clearedComments: res.clearedComments,
        stats: stats,
      );
    } catch (e) {
      _rethrowAsSignaliError(e);
    }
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

  Future<void> signOutAdmin() async {
    adminToken = null;
    authorityReports = <CitizenReport>[];
    authorityCitizens = <String, CitizenAuthoritySummary>{};
    try {
      await GoogleSignIn().signOut();
      await FirebaseAuth.instance.signOut();
    } catch (_) {
      // ignorer hors environnement natif
    }
    notifyListeners();
  }
}
