enum InfractionCategory {
  circulation,
  proprete,
  urbanisme,
}

enum ReportStatus {
  enAttente,
  valide,
  rejete,
}

enum PayoutChannel {
  d17,
  flouci,
  rib,
}

enum WithdrawalStatus {
  complete,
  enCours,
  echoue,
}

class FineDistribution {
  final double totalFineTnd;
  final double citizenShareTnd; // 70%
  final double stateShareTnd;   // 25%
  final double platformShareTnd;// 5%

  const FineDistribution({
    required this.totalFineTnd,
    required this.citizenShareTnd,
    required this.stateShareTnd,
    required this.platformShareTnd,
  });

  static FineDistribution compute(double totalFineTnd) {
    final safeTotal = (totalFineTnd < 0 ? 0.0 : totalFineTnd);
    final total = double.parse(safeTotal.toStringAsFixed(2));
    final citizen = double.parse((total * 0.70).toStringAsFixed(2));
    final state = double.parse((total * 0.25).toStringAsFixed(2));
    final platform = double.parse((total - citizen - state).toStringAsFixed(2));
    return FineDistribution(
      totalFineTnd: total,
      citizenShareTnd: citizen,
      stateShareTnd: state,
      platformShareTnd: platform,
    );
  }
}

class CategorySpec {
  final InfractionCategory category;
  final String label;
  final String description;
  final List<String> subCategories;
  final bool requiresPlate;
  final double defaultFineTnd;

  const CategorySpec({
    required this.category,
    required this.label,
    required this.description,
    required this.subCategories,
    required this.requiresPlate,
    required this.defaultFineTnd,
  });
}

const Map<InfractionCategory, CategorySpec> kSignaliCategories = {
  InfractionCategory.circulation: CategorySpec(
    category: InfractionCategory.circulation,
    label: 'Circulation & Stationnement',
    description: 'Stationnement gênant, passage piéton, double file, feu rouge.',
    subCategories: [
      'Stationnement sur passage piéton',
      'Stationnement en double file',
      'Empiètement trottoir / accès PMR',
      'Franchissement feu rouge',
    ],
    requiresPlate: true,
    defaultFineTnd: 60,
  ),
  InfractionCategory.proprete: CategorySpec(
    category: InfractionCategory.proprete,
    label: 'Propreté & Environnement',
    description: 'Dépôt sauvage de gravats, ordures hors bacs, déversement illicite.',
    subCategories: [
      'Dépôt sauvage de gravats',
      'Ordures ménagères hors conteneur',
      'Déversement liquide sur chaussée',
    ],
    requiresPlate: false,
    defaultFineTnd: 100,
  ),
  InfractionCategory.urbanisme: CategorySpec(
    category: InfractionCategory.urbanisme,
    label: 'Urbanisme & Bâtiments',
    description: 'Construction sans permis, empiètement trottoir, chantier non sécurisé.',
    subCategories: [
      'Empiètement chantier sur trottoir',
      'Construction sans permis affiché',
      'Échafaudage ou façade dangereuse',
    ],
    requiresPlate: false,
    defaultFineTnd: 200,
  ),
};

class CitizenUser {
  final String id;
  final String? firebaseUid;
  final String fullName;
  final String cin;
  final String phone;
  final int trustScore;
  final PayoutChannel payoutChannel;
  final String payoutDestination;
  final bool verified;
  final double balanceTnd;

  const CitizenUser({
    this.id = '',
    this.firebaseUid,
    required this.fullName,
    required this.cin,
    required this.phone,
    required this.trustScore,
    required this.payoutChannel,
    required this.payoutDestination,
    required this.verified,
    this.balanceTnd = 0.0,
  });

  factory CitizenUser.fromJson(Map<String, dynamic> json) {
    return CitizenUser(
      id: (json['id'] ?? '').toString(),
      firebaseUid: json['firebaseUid']?.toString(),
      fullName: (json['fullName'] ?? 'Citoyen Vérifié').toString(),
      cin: (json['cin'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      trustScore: (json['trustScore'] as num?)?.toInt() ?? 85,
      payoutChannel: SignaliValidators.parseChannel((json['payoutChannel'] ?? 'D17').toString()),
      payoutDestination: (json['payoutDestination'] ?? '').toString(),
      verified: json['verified'] == true,
      balanceTnd: (json['balanceTnd'] as num?)?.toDouble() ?? 0.0,
    );
  }

  CitizenUser copyWith({
    String? id,
    String? firebaseUid,
    String? fullName,
    String? cin,
    String? phone,
    int? trustScore,
    PayoutChannel? payoutChannel,
    String? payoutDestination,
    bool? verified,
    double? balanceTnd,
  }) {
    return CitizenUser(
      id: id ?? this.id,
      firebaseUid: firebaseUid ?? this.firebaseUid,
      fullName: fullName ?? this.fullName,
      cin: cin ?? this.cin,
      phone: phone ?? this.phone,
      trustScore: trustScore ?? this.trustScore,
      payoutChannel: payoutChannel ?? this.payoutChannel,
      payoutDestination: payoutDestination ?? this.payoutDestination,
      verified: verified ?? this.verified,
      balanceTnd: balanceTnd ?? this.balanceTnd,
    );
  }
}

class CitizenReport {
  final String id;
  final InfractionCategory category;
  final String subCategory;
  final String location;
  final String gpsCoords;
  final String timestamp;
  final String? licensePlate;
  final ReportStatus status;
  final double totalFineTnd;
  final double citizenRewardTnd;
  final String? localEvidencePath;
  final String? evidenceUrl;
  final String? rejectionReason;

  const CitizenReport({
    required this.id,
    required this.category,
    required this.subCategory,
    required this.location,
    required this.gpsCoords,
    required this.timestamp,
    this.licensePlate,
    required this.status,
    required this.totalFineTnd,
    required this.citizenRewardTnd,
    this.localEvidencePath,
    this.evidenceUrl,
    this.rejectionReason,
  });

  factory CitizenReport.fromJson(Map<String, dynamic> json) {
    return CitizenReport(
      id: (json['id'] ?? '').toString(),
      category: SignaliValidators.parseCategory((json['category'] ?? 'circulation').toString()),
      subCategory: (json['subCategory'] ?? json['title'] ?? '').toString(),
      location: (json['location'] ?? 'Position GPS certifiée').toString(),
      gpsCoords: (json['gpsCoords'] ?? '').toString(),
      timestamp: (json['timestamp'] ?? '').toString(),
      licensePlate: json['licensePlate']?.toString(),
      status: SignaliValidators.parseReportStatus((json['status'] ?? 'en_attente').toString()),
      totalFineTnd: (json['totalFineTnd'] as num?)?.toDouble() ?? 0.0,
      citizenRewardTnd: (json['citizenRewardTnd'] as num?)?.toDouble() ?? 0.0,
      evidenceUrl: json['evidenceImage']?.toString(),
      rejectionReason: json['rejectionReason']?.toString(),
    );
  }

  CitizenReport copyWith({
    ReportStatus? status,
    double? totalFineTnd,
    double? citizenRewardTnd,
    String? rejectionReason,
  }) {
    return CitizenReport(
      id: id,
      category: category,
      subCategory: subCategory,
      location: location,
      gpsCoords: gpsCoords,
      timestamp: timestamp,
      licensePlate: licensePlate,
      status: status ?? this.status,
      totalFineTnd: totalFineTnd ?? this.totalFineTnd,
      citizenRewardTnd: citizenRewardTnd ?? this.citizenRewardTnd,
      localEvidencePath: localEvidencePath,
      evidenceUrl: evidenceUrl,
      rejectionReason: rejectionReason,
    );
  }
}

class WithdrawalRecord {
  final String id;
  final double amountTnd;
  final PayoutChannel channel;
  final String destination;
  final String dateLabel;
  final WithdrawalStatus status;
  final String reference;

  const WithdrawalRecord({
    required this.id,
    required this.amountTnd,
    required this.channel,
    required this.destination,
    required this.dateLabel,
    required this.status,
    required this.reference,
  });

  factory WithdrawalRecord.fromJson(Map<String, dynamic> json) {
    return WithdrawalRecord(
      id: (json['id'] ?? '').toString(),
      amountTnd: (json['amountTnd'] as num?)?.toDouble() ?? 0.0,
      channel: SignaliValidators.parseChannel((json['channel'] ?? 'D17').toString()),
      destination: (json['destination'] ?? '').toString(),
      dateLabel: (json['dateLabel'] ?? '').toString(),
      status: SignaliValidators.parseWithdrawalStatus((json['status'] ?? 'en_cours').toString()),
      reference: (json['reference'] ?? '').toString(),
    );
  }
}

class SignaliStats {
  final int totalUsers;
  final int totalReports;
  final int pendingReports;
  final int validatedReports;
  final int rejectedReports;
  final int totalWithdrawals;
  final double totalCitizenPaidTnd;
  final double totalStateCollectedTnd;
  final String? lastResetAt;

  const SignaliStats({
    this.totalUsers = 0,
    this.totalReports = 0,
    this.pendingReports = 0,
    this.validatedReports = 0,
    this.rejectedReports = 0,
    this.totalWithdrawals = 0,
    this.totalCitizenPaidTnd = 0.0,
    this.totalStateCollectedTnd = 0.0,
    this.lastResetAt,
  });

  factory SignaliStats.fromJson(Map<String, dynamic> json) {
    return SignaliStats(
      totalUsers: (json['totalUsers'] as num?)?.toInt() ?? 0,
      totalReports: (json['totalReports'] as num?)?.toInt() ?? 0,
      pendingReports: (json['pendingReports'] as num?)?.toInt() ?? 0,
      validatedReports: (json['validatedReports'] as num?)?.toInt() ?? 0,
      rejectedReports: (json['rejectedReports'] as num?)?.toInt() ?? 0,
      totalWithdrawals: (json['totalWithdrawals'] as num?)?.toInt() ?? 0,
      totalCitizenPaidTnd: (json['totalCitizenPaidTnd'] as num?)?.toDouble() ?? 0.0,
      totalStateCollectedTnd: (json['totalStateCollectedTnd'] as num?)?.toDouble() ?? 0.0,
      lastResetAt: json['lastResetAt']?.toString(),
    );
  }
}

class SignaliValidators {
  static String normalizePhone(String phone) {
    return phone
        .replaceAll(RegExp(r'^\+?216'), '')
        .replaceAll(RegExp(r'[\s-]'), '')
        .trim();
  }

  static String formatInternationalPhone(String raw, {String defaultCountryCode = '+216'}) {
    final compact = raw.replaceAll(RegExp(r'[\s()-]'), '').trim();
    if (compact.isEmpty) return '';
    if (compact.startsWith('00')) {
      return '+${compact.substring(2)}';
    }
    if (compact.startsWith('+')) {
      return compact;
    }
    final prefix = defaultCountryCode.startsWith('+') ? defaultCountryCode : '+$defaultCountryCode';
    return '$prefix$compact';
  }

  static bool isValidInternationalPhone(String phone) {
    final compact = phone.replaceAll(RegExp(r'[\s()-]'), '').trim();
    return RegExp(r'^\+[1-9]\d{6,14}$').hasMatch(compact);
  }

  static bool isValidCin(String cin) => RegExp(r'^\d{8}$').hasMatch(cin.trim());

  static bool isValidTunisianPhone(String phone) =>
      RegExp(r'^[24579]\d{7}$').hasMatch(normalizePhone(phone));

  static bool isValidOtp(String otp) => RegExp(r'^\d{6}$').hasMatch(otp.trim());

  static String normalizePlate(String plate) =>
      plate.trim().toUpperCase().replaceAll(RegExp(r'\s+'), ' ');

  static bool isValidPlate(String plate) {
    final normalized = normalizePlate(plate);
    return RegExp(r'^\d{1,3}\s?(TUN|RS|NT)\s?\d{1,4}$').hasMatch(normalized);
  }

  static bool isValidGps(String raw) {
    final trimmed = raw.trim();
    final decimalMatch = RegExp(r'^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$').firstMatch(trimmed);
    if (decimalMatch != null) {
      final lat = double.tryParse(decimalMatch.group(1)!);
      final lng = double.tryParse(decimalMatch.group(2)!);
      return lat != null && lng != null && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    }
    final dmsMatch = RegExp(
      r'^(\d+(?:\.\d+)?)°\s*([NS]),\s*(\d+(?:\.\d+)?)°\s*([EW])$',
      caseSensitive: false,
    ).firstMatch(trimmed);
    if (dmsMatch != null) {
      final latMag = double.tryParse(dmsMatch.group(1)!);
      final lngMag = double.tryParse(dmsMatch.group(3)!);
      if (latMag == null || lngMag == null) return false;
      final lat = dmsMatch.group(2)!.toUpperCase() == 'S' ? -latMag : latMag;
      final lng = dmsMatch.group(4)!.toUpperCase() == 'W' ? -lngMag : lngMag;
      return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
    }
    return false;
  }

  static bool isValidPayoutDestination(PayoutChannel channel, String dest) {
    final clean = dest.replaceAll(RegExp(r'\s+'), '');
    if (channel == PayoutChannel.rib) {
      return RegExp(r'^\d{20}$').hasMatch(clean);
    }
    return isValidTunisianPhone(clean);
  }

  static String channelLabel(PayoutChannel channel) {
    switch (channel) {
      case PayoutChannel.d17:
        return 'D17';
      case PayoutChannel.flouci:
        return 'Flouci';
      case PayoutChannel.rib:
        return 'RIB';
    }
  }

  static PayoutChannel parseChannel(String raw) {
    switch (raw.trim().toUpperCase()) {
      case 'FLOUCI':
        return PayoutChannel.flouci;
      case 'RIB':
        return PayoutChannel.rib;
      default:
        return PayoutChannel.d17;
    }
  }

  static InfractionCategory parseCategory(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'proprete':
        return InfractionCategory.proprete;
      case 'urbanisme':
        return InfractionCategory.urbanisme;
      default:
        return InfractionCategory.circulation;
    }
  }

  static ReportStatus parseReportStatus(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'valide':
        return ReportStatus.valide;
      case 'rejete':
        return ReportStatus.rejete;
      default:
        return ReportStatus.enAttente;
    }
  }

  static WithdrawalStatus parseWithdrawalStatus(String raw) {
    switch (raw.trim().toLowerCase()) {
      case 'complete':
        return WithdrawalStatus.complete;
      case 'echoue':
        return WithdrawalStatus.echoue;
      default:
        return WithdrawalStatus.enCours;
    }
  }
}
