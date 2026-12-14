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

enum EvidenceMediaType {
  image,
  video,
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
  final String? firstName;
  final String? lastName;
  final String? birthDate;
  final String? birthPlace;
  final String? address;
  final String cin;
  final String phone;
  final int trustScore;
  final PayoutChannel payoutChannel;
  final String payoutDestination;
  final bool verified;
  final bool cinPhotosVerified;
  final String? cinRectoPath;
  final String? cinVersoPath;
  final String? cinRectoUrl;
  final String? cinVersoUrl;
  final String? cinPhotosCapturedAt;
  final double balanceTnd;

  const CitizenUser({
    this.id = '',
    this.firebaseUid,
    required this.fullName,
    this.firstName,
    this.lastName,
    this.birthDate,
    this.birthPlace,
    this.address,
    required this.cin,
    required this.phone,
    required this.trustScore,
    required this.payoutChannel,
    required this.payoutDestination,
    required this.verified,
    this.cinPhotosVerified = false,
    this.cinRectoPath,
    this.cinVersoPath,
    this.cinRectoUrl,
    this.cinVersoUrl,
    this.cinPhotosCapturedAt,
    this.balanceTnd = 0.0,
  });

  factory CitizenUser.fromJson(Map<String, dynamic> json) {
    final uid = (json['uid'] ?? json['id'] ?? '').toString();
    return CitizenUser(
      id: uid,
      firebaseUid: (json['firebaseUid'] ?? uid).toString(),
      fullName: (json['fullName'] ?? 'Citoyen Vérifié').toString(),
      firstName: json['firstName']?.toString(),
      lastName: json['lastName']?.toString(),
      birthDate: json['birthDate']?.toString(),
      birthPlace: json['birthPlace']?.toString(),
      address: json['address']?.toString(),
      cin: (json['cin'] ?? '').toString(),
      phone: (json['phone'] ?? '').toString(),
      trustScore: (json['trustScore'] as num?)?.toInt() ?? 85,
      payoutChannel: SignaliValidators.parseChannel((json['payoutChannel'] ?? 'D17').toString()),
      payoutDestination: (json['payoutDestination'] ?? '').toString(),
      verified: json['verified'] == true,
      cinPhotosVerified: json['cinPhotosVerified'] == true,
      cinRectoPath: json['cinRectoPath']?.toString(),
      cinVersoPath: json['cinVersoPath']?.toString(),
      cinRectoUrl: json['cinRectoUrl']?.toString(),
      cinVersoUrl: json['cinVersoUrl']?.toString(),
      cinPhotosCapturedAt: json['cinPhotosCapturedAt']?.toString(),
      balanceTnd: (json['balanceTnd'] as num?)?.toDouble() ?? 0.0,
    );
  }

  CitizenUser copyWith({
    String? id,
    String? firebaseUid,
    String? fullName,
    String? firstName,
    String? lastName,
    String? birthDate,
    String? birthPlace,
    String? address,
    String? cin,
    String? phone,
    int? trustScore,
    PayoutChannel? payoutChannel,
    String? payoutDestination,
    bool? verified,
    bool? cinPhotosVerified,
    String? cinRectoPath,
    String? cinVersoPath,
    String? cinRectoUrl,
    String? cinVersoUrl,
    String? cinPhotosCapturedAt,
    double? balanceTnd,
  }) {
    return CitizenUser(
      id: id ?? this.id,
      firebaseUid: firebaseUid ?? this.firebaseUid,
      fullName: fullName ?? this.fullName,
      firstName: firstName ?? this.firstName,
      lastName: lastName ?? this.lastName,
      birthDate: birthDate ?? this.birthDate,
      birthPlace: birthPlace ?? this.birthPlace,
      address: address ?? this.address,
      cin: cin ?? this.cin,
      phone: phone ?? this.phone,
      trustScore: trustScore ?? this.trustScore,
      payoutChannel: payoutChannel ?? this.payoutChannel,
      payoutDestination: payoutDestination ?? this.payoutDestination,
      verified: verified ?? this.verified,
      cinPhotosVerified: cinPhotosVerified ?? this.cinPhotosVerified,
      cinRectoPath: cinRectoPath ?? this.cinRectoPath,
      cinVersoPath: cinVersoPath ?? this.cinVersoPath,
      cinRectoUrl: cinRectoUrl ?? this.cinRectoUrl,
      cinVersoUrl: cinVersoUrl ?? this.cinVersoUrl,
      cinPhotosCapturedAt: cinPhotosCapturedAt ?? this.cinPhotosCapturedAt,
      balanceTnd: balanceTnd ?? this.balanceTnd,
    );
  }
}

class CitizenAuthoritySummary {
  final String id;
  final String cinLast4;
  final int trustScore;
  final String? fullName;
  final String? cinRectoUrl;
  final String? cinVersoUrl;

  const CitizenAuthoritySummary({
    required this.id,
    required this.cinLast4,
    required this.trustScore,
    this.fullName,
    this.cinRectoUrl,
    this.cinVersoUrl,
  });
}

class CinOcrExtractedData {
  final String cin;
  final String lastName;
  final String firstName;
  final String birthDate;
  final String birthPlace;
  final String address;

  const CinOcrExtractedData({
    this.cin = '',
    this.lastName = '',
    this.firstName = '',
    this.birthDate = '',
    this.birthPlace = '',
    this.address = '',
  });

  factory CinOcrExtractedData.fromJson(Map<String, dynamic> json) {
    return CinOcrExtractedData(
      cin: (json['cin'] ?? '').toString().trim(),
      lastName: (json['lastName'] ?? '').toString().trim(),
      firstName: (json['firstName'] ?? '').toString().trim(),
      birthDate: (json['birthDate'] ?? '').toString().trim(),
      birthPlace: (json['birthPlace'] ?? '').toString().trim(),
      address: (json['address'] ?? '').toString().trim(),
    );
  }

  int get nonEmptyFieldCount {
    var count = 0;
    if (cin.isNotEmpty) count++;
    if (lastName.isNotEmpty) count++;
    if (firstName.isNotEmpty) count++;
    if (birthDate.isNotEmpty) count++;
    if (birthPlace.isNotEmpty) count++;
    if (address.isNotEmpty) count++;
    return count;
  }
}

class CinOcrParser {
  static String _normalizeArabicDigits(String input) {
    const map = <String, String>{
      '٠': '0',
      '١': '1',
      '٢': '2',
      '٣': '3',
      '٤': '4',
      '٥': '5',
      '٦': '6',
      '٧': '7',
      '٨': '8',
      '٩': '9',
    };
    final sb = StringBuffer();
    for (final rune in input.runes) {
      final ch = String.fromCharCode(rune);
      sb.write(map[ch] ?? ch);
    }
    return sb.toString();
  }

  static CinOcrExtractedData parseFromRawText({
    required String rectoText,
    required String versoText,
  }) {
    final normalizedRecto = _normalizeArabicDigits(rectoText);
    final normalizedVerso = _normalizeArabicDigits(versoText);
    final combined = '$normalizedRecto\n$normalizedVerso';

    final cinMatch = RegExp(r'\b(\d{8})\b').firstMatch(normalizedRecto) ??
        RegExp(r'\b(\d{8})\b').firstMatch(combined);
    final dateMatch = RegExp(r'\b(\d{2}[\/\-]\d{2}[\/\-]\d{4})\b').firstMatch(combined);

    String extractLabeled(RegExp pattern, String source) {
      final m = pattern.firstMatch(source);
      if (m == null || m.groupCount < 1) return '';
      return (m.group(1) ?? '').replaceAll(RegExp(r'\s+'), ' ').trim();
    }

    final lastName = extractLabeled(
      RegExp(r'(?:Nom|اللقب)\s*[:\-]?\s*([^\n]+)', caseSensitive: false),
      normalizedRecto,
    );
    final firstName = extractLabeled(
      RegExp(r'(?:Pr[eé]nom|الاسم)\s*[:\-]?\s*([^\n]+)', caseSensitive: false),
      normalizedRecto,
    );
    final birthPlace = extractLabeled(
      RegExp(r'(?:Lieu de naissance|N[eé] [àa]|مكان الولادة)\s*[:\-]?\s*([^\n]+)', caseSensitive: false),
      combined,
    );
    final address = extractLabeled(
      RegExp(r'(?:Adresse|العنوان)\s*[:\-]?\s*([^\n]+)', caseSensitive: false),
      normalizedVerso,
    );

    return CinOcrExtractedData(
      cin: cinMatch?.group(1) ?? '',
      lastName: lastName,
      firstName: firstName,
      birthDate: (dateMatch?.group(1) ?? '').replaceAll('-', '/'),
      birthPlace: birthPlace,
      address: address,
    );
  }
}

class ReportComment {
  final String id;
  final String reportId;
  final String authorUid;
  final String authorRole; // 'citizen' | 'authority'
  final String authorLabel;
  final String body;
  final String createdAtLabel;

  const ReportComment({
    required this.id,
    required this.reportId,
    required this.authorUid,
    required this.authorRole,
    required this.authorLabel,
    required this.body,
    required this.createdAtLabel,
  });
}

class CitizenReport {
  final String id;
  final String? citizenId;
  final InfractionCategory category;
  final String subCategory;
  final String location;
  final String gpsCoords;
  final String timestamp;
  final String? licensePlate;
  final String? note;
  final ReportStatus status;
  final double totalFineTnd;
  final double citizenRewardTnd;
  final String? localEvidencePath;
  final String? evidenceStoragePath;
  final String? evidenceUrl;
  final EvidenceMediaType evidenceMediaType;
  final String? rejectionReason;

  const CitizenReport({
    required this.id,
    this.citizenId,
    required this.category,
    required this.subCategory,
    required this.location,
    required this.gpsCoords,
    required this.timestamp,
    this.licensePlate,
    this.note,
    required this.status,
    required this.totalFineTnd,
    required this.citizenRewardTnd,
    this.localEvidencePath,
    this.evidenceStoragePath,
    this.evidenceUrl,
    this.evidenceMediaType = EvidenceMediaType.image,
    this.rejectionReason,
  });

  factory CitizenReport.fromJson(Map<String, dynamic> json) {
    final mediaRaw = (json['evidenceMediaType'] ?? 'image').toString().toLowerCase();
    return CitizenReport(
      id: (json['id'] ?? '').toString(),
      citizenId: json['citizenId']?.toString(),
      category: SignaliValidators.parseCategory((json['category'] ?? 'circulation').toString()),
      subCategory: (json['subCategory'] ?? json['title'] ?? '').toString(),
      location: (json['location'] ?? 'Position GPS certifiée').toString(),
      gpsCoords: (json['gpsCoords'] ?? '').toString(),
      timestamp: (json['timestamp'] ?? '').toString(),
      licensePlate: json['licensePlate']?.toString(),
      note: json['note']?.toString(),
      status: SignaliValidators.parseReportStatus((json['status'] ?? 'en_attente').toString()),
      totalFineTnd: (json['totalFineTnd'] as num?)?.toDouble() ?? 0.0,
      citizenRewardTnd: (json['citizenRewardTnd'] as num?)?.toDouble() ?? 0.0,
      evidenceStoragePath: json['evidenceStoragePath']?.toString(),
      evidenceUrl: json['evidenceImage']?.toString(),
      evidenceMediaType:
          mediaRaw == 'video' ? EvidenceMediaType.video : EvidenceMediaType.image,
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
      citizenId: citizenId,
      category: category,
      subCategory: subCategory,
      location: location,
      gpsCoords: gpsCoords,
      timestamp: timestamp,
      licensePlate: licensePlate,
      note: note,
      status: status ?? this.status,
      totalFineTnd: totalFineTnd ?? this.totalFineTnd,
      citizenRewardTnd: citizenRewardTnd ?? this.citizenRewardTnd,
      localEvidencePath: localEvidencePath,
      evidenceStoragePath: evidenceStoragePath,
      evidenceUrl: evidenceUrl,
      evidenceMediaType: evidenceMediaType,
      rejectionReason: rejectionReason,
    );
  }
}

class WithdrawalRecord {
  final String id;
  final String? citizenId;
  final double amountTnd;
  final PayoutChannel channel;
  final String destination;
  final String dateLabel;
  final WithdrawalStatus status;
  final String reference;

  const WithdrawalRecord({
    required this.id,
    this.citizenId,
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
      citizenId: json['citizenId']?.toString(),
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

  static bool isValidCitizenIdentifier(String raw) {
    final compact = raw.replaceAll(RegExp(r'[\s()-]'), '').trim();
    if (compact.isEmpty) return false;
    if (compact.startsWith('00') || compact.startsWith('+')) {
      final intl = compact.startsWith('00') ? '+${compact.substring(2)}' : compact;
      if (intl.startsWith('+216')) {
        return isValidTunisianPhone(intl);
      }
      return isValidInternationalPhone(intl);
    }
    return isValidCin(compact) || isValidTunisianPhone(compact);
  }

  static bool isValidPassword(String password) =>
      password.length >= 8 && password.length <= 128;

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

  static String? validateKycIdentityFields({
    required String cin,
    required String lastName,
    required String firstName,
    required String birthDate,
    required String birthPlace,
    required String address,
  }) {
    if (!isValidCin(cin)) {
      return 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.';
    }
    if (lastName.trim().length < 2) {
      return 'Le nom de famille (min. 2 caractères) est obligatoire.';
    }
    if (firstName.trim().length < 2) {
      return 'Le prénom (min. 2 caractères) est obligatoire.';
    }
    if (birthDate.trim().length < 4 || !RegExp(r'\d').hasMatch(birthDate)) {
      return 'La date de naissance est obligatoire (ex. 14/05/1995).';
    }
    if (birthPlace.trim().length < 2) {
      return 'Le lieu de naissance est obligatoire.';
    }
    if (address.trim().length < 4) {
      return 'L’adresse complète (min. 4 caractères) est obligatoire.';
    }
    return null;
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
