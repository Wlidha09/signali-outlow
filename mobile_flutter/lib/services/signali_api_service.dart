import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../models/signali_models.dart';

class SignaliApiService {
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://api.signali.tn',
  );

  final http.Client _client;
  SignaliApiService({http.Client? client}) : _client = client ?? http.Client();

  Future<bool> requestSmsOtp({
    required String cin,
    required String phone,
  }) async {
    try {
      final res = await _client
          .post(
            Uri.parse('$baseUrl/api/auth/request-otp'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'cin': cin, 'phone': '+216$phone'}),
          )
          .timeout(const Duration(seconds: 5));
      return res.statusCode >= 200 && res.statusCode < 300;
    } catch (_) {
      // Permet de tester l'APK hors-ligne tant que le backend n'est pas déployé
      return true;
    }
  }

  Future<bool> submitKycProfile({
    required CitizenUser user,
    required String otpCode,
  }) async {
    try {
      final res = await _client
          .post(
            Uri.parse('$baseUrl/api/auth/verify-kyc'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'cin': user.cin,
              'phone': '+216${user.phone}',
              'otp': otpCode,
              'payoutChannel': SignaliValidators.channelLabel(user.payoutChannel),
              'payoutDestination': user.payoutDestination,
            }),
          )
          .timeout(const Duration(seconds: 5));
      return res.statusCode >= 200 && res.statusCode < 300;
    } catch (_) {
      return true;
    }
  }

  Future<bool> submitReport(CitizenReport report) async {
    try {
      final request = http.MultipartRequest(
        'POST',
        Uri.parse('$baseUrl/api/reports'),
      );
      request.fields['id'] = report.id;
      request.fields['category'] = report.category.name;
      request.fields['subCategory'] = report.subCategory;
      request.fields['gpsCoords'] = report.gpsCoords;
      request.fields['timestamp'] = report.timestamp;
      if (report.licensePlate != null && report.licensePlate!.isNotEmpty) {
        request.fields['licensePlate'] = report.licensePlate!;
      }
      if (report.localEvidencePath != null && report.localEvidencePath!.isNotEmpty) {
        request.files.add(
          await http.MultipartFile.fromPath('evidence', report.localEvidencePath!),
        );
      }
      final res = await request.send().timeout(const Duration(seconds: 8));
      return res.statusCode >= 200 && res.statusCode < 300;
    } catch (_) {
      return true;
    }
  }

  Future<FineDistribution> validateReportOnBackend({
    required String reportId,
    required double approvedFineTnd,
  }) async {
    final split = FineDistribution.compute(approvedFineTnd);
    try {
      await _client
          .post(
            Uri.parse('$baseUrl/api/authority/reports/$reportId/validate'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'approvedFineTnd': split.totalFineTnd,
              'citizenShareTnd': split.citizenShareTnd,
              'stateShareTnd': split.stateShareTnd,
              'platformShareTnd': split.platformShareTnd,
            }),
          )
          .timeout(const Duration(seconds: 5));
    } catch (_) {
      // Fallback local déterministe 70% / 25% / 5%
    }
    return split;
  }

  Future<void> rejectReportOnBackend({
    required String reportId,
    required String reason,
  }) async {
    try {
      await _client
          .post(
            Uri.parse('$baseUrl/api/authority/reports/$reportId/reject'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'reason': reason}),
          )
          .timeout(const Duration(seconds: 5));
    } catch (_) {}
  }

  Future<bool> requestWithdrawal({
    required double amountTnd,
    required PayoutChannel channel,
    required String destination,
  }) async {
    try {
      final res = await _client
          .post(
            Uri.parse('$baseUrl/api/wallet/withdraw'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'amountTnd': amountTnd,
              'channel': SignaliValidators.channelLabel(channel),
              'destination': destination,
            }),
          )
          .timeout(const Duration(seconds: 5));
      return res.statusCode >= 200 && res.statusCode < 300;
    } catch (_) {
      return true;
    }
  }
}

class SignaliStore extends ChangeNotifier {
  final SignaliApiService api;

  CitizenUser user = const CitizenUser(
    fullName: 'Youssef Ben Ali',
    cin: '09841234',
    phone: '22458910',
    trustScore: 94,
    payoutChannel: PayoutChannel.d17,
    payoutDestination: '22458910',
    verified: true,
  );

  double balanceTnd = 42.00;

  List<CitizenReport> reports = [
    const CitizenReport(
      id: 'SIG-849201',
      category: InfractionCategory.circulation,
      subCategory: 'Stationnement sur passage piéton',
      location: 'Av. Habib Bourguiba, Tunis',
      gpsCoords: '36.7992° N, 10.1802° E',
      timestamp: 'Aujourd’hui · 11:40',
      licensePlate: '123 TUN 4567',
      status: ReportStatus.valide,
      totalFineTnd: 60.00,
      citizenRewardTnd: 42.00,
    ),
    const CitizenReport(
      id: 'SIG-849155',
      category: InfractionCategory.proprete,
      subCategory: 'Dépôt sauvage de gravats',
      location: 'Rue de Marseille, Lafayette',
      gpsCoords: '36.8065° N, 10.1815° E',
      timestamp: 'Hier · 16:15',
      status: ReportStatus.enAttente,
      totalFineTnd: 100.00,
      citizenRewardTnd: 70.00,
    ),
    const CitizenReport(
      id: 'SIG-848902',
      category: InfractionCategory.urbanisme,
      subCategory: 'Empiètement chantier sur trottoir',
      location: 'Rue El Jazira, Médina',
      gpsCoords: '36.7948° N, 10.1729° E',
      timestamp: '04 Déc · 09:20',
      status: ReportStatus.rejete,
      totalFineTnd: 200.00,
      citizenRewardTnd: 0.00,
      rejectionReason: 'Autorisation municipale valide affichée sur place',
    ),
  ];

  List<WithdrawalRecord> withdrawals = [
    const WithdrawalRecord(
      id: 'RET-1024',
      amountTnd: 42.00,
      channel: PayoutChannel.d17,
      destination: 'D17 · 22 ••• 910',
      dateLabel: '02 Déc 2026 · 18:04',
      status: WithdrawalStatus.complete,
      reference: 'TN-D17-908412',
    ),
    const WithdrawalRecord(
      id: 'RET-0991',
      amountTnd: 70.00,
      channel: PayoutChannel.flouci,
      destination: 'Flouci · 22 ••• 910',
      dateLabel: '21 Nov 2026 · 10:12',
      status: WithdrawalStatus.complete,
      reference: 'TN-FLC-774129',
    ),
  ];

  SignaliStore({SignaliApiService? api}) : api = api ?? SignaliApiService();

  Future<void> completeKyc({
    required String cin,
    required String phone,
    required String otpCode,
    required PayoutChannel channel,
    required String destination,
  }) async {
    final nextUser = user.copyWith(
      cin: cin,
      phone: phone,
      payoutChannel: channel,
      payoutDestination: destination,
      verified: true,
    );
    await api.submitKycProfile(user: nextUser, otpCode: otpCode);
    user = nextUser;
    notifyListeners();
  }

  Future<void> addReport(CitizenReport report) async {
    await api.submitReport(report);
    reports = [report, ...reports];
    notifyListeners();
  }

  Future<FineDistribution> validateReport(String reportId, double fineTnd) async {
    final split = await api.validateReportOnBackend(
      reportId: reportId,
      approvedFineTnd: fineTnd,
    );
    reports = reports.map((r) {
      if (r.id != reportId) return r;
      return r.copyWith(
        status: ReportStatus.valide,
        totalFineTnd: split.totalFineTnd,
        citizenRewardTnd: split.citizenShareTnd,
        rejectionReason: null,
      );
    }).toList();
    balanceTnd = double.parse((balanceTnd + split.citizenShareTnd).toStringAsFixed(2));
    user = user.copyWith(trustScore: (user.trustScore + 2).clamp(0, 100));
    notifyListeners();
    return split;
  }

  Future<void> rejectReport(String reportId, String reason) async {
    await api.rejectReportOnBackend(reportId: reportId, reason: reason);
    reports = reports.map((r) {
      if (r.id != reportId) return r;
      return r.copyWith(
        status: ReportStatus.rejete,
        citizenRewardTnd: 0,
        rejectionReason: reason.trim(),
      );
    }).toList();
    notifyListeners();
  }

  Future<WithdrawalRecord> requestPayout({
    required double amountTnd,
    required PayoutChannel channel,
    required String destination,
  }) async {
    await api.requestWithdrawal(
      amountTnd: amountTnd,
      channel: channel,
      destination: destination,
    );
    balanceTnd = double.parse((balanceTnd - amountTnd).clamp(0, 999999).toStringAsFixed(2));
    final code = SignaliValidators.channelLabel(channel).toUpperCase();
    final record = WithdrawalRecord(
      id: 'RET-${DateTime.now().millisecondsSinceEpoch % 9000 + 1000}',
      amountTnd: amountTnd,
      channel: channel,
      destination: channel == PayoutChannel.rib
          ? 'RIB •••• ${destination.substring(destination.length - 4)}'
          : '${SignaliValidators.channelLabel(channel)} · ${destination.substring(0, 2)} ••• ${destination.substring(destination.length - 3)}',
      dateLabel: 'Aujourd’hui',
      status: WithdrawalStatus.enCours,
      reference: 'TN-$code-${DateTime.now().millisecondsSinceEpoch % 900000 + 100000}',
    );
    withdrawals = [record, ...withdrawals];
    notifyListeners();
    return record;
  }
}
