import 'package:flutter_test/flutter_test.dart';
import 'package:signali_mobile/models/signali_models.dart';
import 'package:signali_mobile/services/signali_api_service.dart';
import 'package:signali_mobile/utils/signali_crypto.dart';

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
      'cinRectoPath': 'cin_documents/fb-uid-123/recto.jpg',
      'cinVersoPath': 'cin_documents/fb-uid-123/verso.jpg',
      'verified': true,
    });
    expect(user.firebaseUid, 'fb-uid-123');
    expect(user.cinRectoPath, 'cin_documents/fb-uid-123/recto.jpg');
    expect(SignaliValidators.isValidCitizenIdentifier('09481234'), isTrue);
    expect(SignaliValidators.isValidCitizenIdentifier('+216 22458910'), isTrue);
    expect(SignaliValidators.isValidCitizenIdentifier('22458910'), isTrue);
    expect(SignaliValidators.isValidCitizenIdentifier('1234'), isFalse);
    expect(SignaliValidators.isValidPassword('Signali2026!'), isTrue);
    expect(SignaliValidators.isValidPassword('1234567'), isFalse);
  });

  test('Hachage PBKDF2-SHA256 et SHA-256 compatibles avec Firestore', () {
    final hash = SignaliCrypto.sha256Hex('+21622458910');
    expect(hash.length, 64);

    final verifier = SignaliCrypto.hashPasswordPbkdf2('Signali2026!', iterations: 1000);
    expect(verifier.contains(':'), isTrue);

    final verifierDefault = SignaliCrypto.hashPasswordPbkdf2('Signali2026!');
    expect(SignaliCrypto.verifyPasswordPbkdf2('Signali2026!', verifierDefault), isTrue);
    expect(SignaliCrypto.verifyPasswordPbkdf2('MauvaisMotDePasse', verifierDefault), isFalse);
  });

  test('Parsing preuve vidéo et photo dans CitizenReport.fromJson', () {
    final videoReport = CitizenReport.fromJson({
      'id': 'SIG-1',
      'category': 'circulation',
      'subCategory': 'Double file',
      'location': 'Tunis',
      'gpsCoords': '36.8, 10.18',
      'timestamp': '2026-12-14 10:00',
      'status': 'en_attente',
      'evidenceMediaType': 'video',
      'evidenceStoragePath': 'reports/SIG-1/evidence.mp4',
      'evidenceImage': 'https://storage.example/evidence.mp4',
    });
    expect(videoReport.evidenceMediaType, EvidenceMediaType.video);
    expect(videoReport.evidenceStoragePath, 'reports/SIG-1/evidence.mp4');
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

  test('OCR CIN parser et validation champs identité KYC', () {
    final parsed = CinOcrParser.parseFromRawText(
      rectoText: 'CIN: ٠٩٤٨١٢٣٤\nNom: Ben Salem\nPrénom: Amira\n14/05/1995\nLieu de naissance: Tunis',
      versoText: 'Adresse: 14 Avenue de la Liberté, 1002 Tunis',
    );
    expect(parsed.cin, '09481234');
    expect(parsed.lastName, 'Ben Salem');
    expect(parsed.firstName, 'Amira');
    expect(parsed.birthDate, '14/05/1995');
    expect(parsed.birthPlace, 'Tunis');
    expect(parsed.address, '14 Avenue de la Liberté, 1002 Tunis');

    expect(
      SignaliValidators.validateKycIdentityFields(
        cin: parsed.cin,
        lastName: parsed.lastName,
        firstName: parsed.firstName,
        birthDate: parsed.birthDate,
        birthPlace: parsed.birthPlace,
        address: parsed.address,
      ),
      isNull,
    );
    expect(
      SignaliValidators.validateKycIdentityFields(
        cin: '09481234',
        lastName: 'B',
        firstName: 'Amira',
        birthDate: '14/05/1995',
        birthPlace: 'Tunis',
        address: '14 Avenue de la Liberté',
      ),
      isNotNull,
    );
  });
}
