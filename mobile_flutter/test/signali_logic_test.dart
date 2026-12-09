import 'package:flutter_test/flutter_test.dart';
import 'package:signali_mobile/models/signali_models.dart';
import 'package:signali_mobile/services/signali_api_service.dart';

void main() {
  test('Répartition exacte 70% Citoyen / 25% État / 5% Signali', () {
    final split = FineDistribution.compute(100.0);
    expect(split.citizenShareTnd, 70.0);
    expect(split.stateShareTnd, 25.0);
    expect(split.platformShareTnd, 5.0);
  });

  test('Validation CIN, téléphone tunisien/international E.164, OTP et GPS', () {
    expect(SignaliValidators.isValidCin('09481234'), isTrue);
    expect(SignaliValidators.isValidCin('1234'), isFalse);
    expect(SignaliValidators.isValidTunisianPhone('22458910'), isTrue);
    expect(SignaliValidators.formatInternationalPhone('22 45 89 10'), '+21622458910');
    expect(SignaliValidators.isValidInternationalPhone('+21622458910'), isTrue);
    expect(SignaliValidators.isValidInternationalPhone('+33612345678'), isTrue);
    expect(SignaliValidators.isValidInternationalPhone('22458910'), isFalse);
    expect(SignaliValidators.isValidOtp('482910'), isTrue);
    expect(SignaliValidators.isValidGps('36.7992° N, 10.1802° E'), isTrue);
    expect(SignaliValidators.isValidGps('95.0, 10.0'), isFalse);
    final user = CitizenUser.fromJson({
      'id': 'USR-1',
      'firebaseUid': 'fb-uid-123',
      'cin': '09481234',
      'phone': '22458910',
      'payoutChannel': 'D17',
      'payoutDestination': '22458910',
      'verified': true,
    });
    expect(user.firebaseUid, 'fb-uid-123');
  });

  test('Matricule requis uniquement pour Circulation & Stationnement', () {
    expect(kSignaliCategories[InfractionCategory.circulation]!.requiresPlate, isTrue);
    expect(kSignaliCategories[InfractionCategory.proprete]!.requiresPlate, isFalse);
    expect(kSignaliCategories[InfractionCategory.urbanisme]!.requiresPlate, isFalse);
    expect(SignaliValidators.isValidPlate('123 TUN 4567'), isTrue);
  });

  test('État initial vierge sans aucune donnée fictive en production', () {
    final store = SignaliStore();
    expect(store.user, isNull);
    expect(store.balanceTnd, 0.0);
    expect(store.reports, isEmpty);
    expect(store.withdrawals, isEmpty);
  });
}
