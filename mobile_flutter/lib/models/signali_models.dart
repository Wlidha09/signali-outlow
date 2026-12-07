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
  final String fullName;
  final String cin;
  final String phone;
  final int trustScore;
  final PayoutChannel payoutChannel;
  final String payoutDestination;
  final bool verified;

  const CitizenUser({
    required this.fullName,
    required this.cin,
    required this.phone,
    required this.trustScore,
    required this.payoutChannel,
    required this.payoutDestination,
    required this.verified,
  });

  CitizenUser copyWith({
    String? fullName,
    String? cin,
    String? phone,
    int? trustScore,
    PayoutChannel? payoutChannel,
    String? payoutDestination,
    bool? verified,
  }) {
    return CitizenUser(
      fullName: fullName ?? this.fullName,
      cin: cin ?? this.cin,
      phone: phone ?? this.phone,
      trustScore: trustScore ?? this.trustScore,
      payoutChannel: payoutChannel ?? this.payoutChannel,
      payoutDestination: payoutDestination ?? this.payoutDestination,
      verified: verified ?? this.verified,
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
    this.rejectionReason,
  });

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
}

class SignaliValidators {
  static bool isValidCin(String cin) => RegExp(r'^\d{8}$').hasMatch(cin.trim());

  static bool isValidTunisianPhone(String phone) =>
      RegExp(r'^[24579]\d{7}$').hasMatch(phone.replaceAll(RegExp(r'[\s-]'), ''));

  static bool isValidOtp(String otp) => RegExp(r'^\d{6}$').hasMatch(otp.trim());

  static bool isValidPlate(String plate) {
    final normalized = plate.trim().toUpperCase().replaceAll(RegExp(r'\s+'), ' ');
    return RegExp(r'^\d{1,3}\s?(TUN|RS|NT)\s?\d{1,4}$').hasMatch(normalized);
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
}
