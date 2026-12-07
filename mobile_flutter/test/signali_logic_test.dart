import 'package:flutter_test/flutter_test.dart';
import 'package:signali_mobile/models/signali_models.dart';

void main() {
  test('Répartition exacte 70% Citoyen / 25% État / 5% Signali', () {
    final split = FineDistribution.compute(100.0);
    expect(split.citizenShareTnd, 70.0);
    expect(split.stateShareTnd, 25.0);
    expect(split.platformShareTnd, 5.0);
  });

  test('Validation CIN (8 chiffres), téléphone tunisien et OTP (6 chiffres)', () {
    expect(SignaliValidators.isValidCin('09841234'), isTrue);
    expect(SignaliValidators.isValidCin('1234'), isFalse);
    expect(SignaliValidators.isValidTunisianPhone('22458910'), isTrue);
    expect(SignaliValidators.isValidOtp('482910'), isTrue);
  });

  test('Matricule requis uniquement pour Circulation & Stationnement', () {
    expect(kSignaliCategories[InfractionCategory.circulation]!.requiresPlate, isTrue);
    expect(kSignaliCategories[InfractionCategory.proprete]!.requiresPlate, isFalse);
    expect(kSignaliCategories[InfractionCategory.urbanisme]!.requiresPlate, isFalse);
    expect(SignaliValidators.isValidPlate('123 TUN 4567'), isTrue);
  });
}
