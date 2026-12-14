import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CATEGORY_CATALOG,
  applyWithdrawalTransaction,
  calculateFineDistribution,
  createSubmittedReport,
  rejectReportByAuthority,
  requiresLicensePlate,
  validateCitizenIdentifier,
  validateCitizenPassword,
  validateGpsCoords,
  validateOtpCode,
  validatePayoutDestination,
  validateReportByAuthority,
  validateTunisianCin,
  validateTunisianPhone,
  validateTunisianPlate,
  validateWithdrawalRequest,
} from './signaliLogic';

test('Validation GPS DMS et décimale', () => {
  assert.equal(validateGpsCoords('36.7992° N, 10.1802° E').valid, true);
  assert.equal(validateGpsCoords('36.7992, 10.1802').valid, true);
  assert.equal(validateGpsCoords('95.0, 10.0').valid, false);
  assert.equal(validateGpsCoords('GPS indisponible').valid, false);
});

test('CIN tunisien valide exactement 8 chiffres', () => {
  assert.equal(validateTunisianCin('09481234').valid, true);
  assert.equal(validateTunisianCin('0948 1234').valid, true);
  assert.equal(validateTunisianCin('1234567').valid, false);
  assert.equal(validateTunisianCin('0948123A').valid, false);
});

test('Numéro de téléphone tunisien valide les préfixes mobiles et fixes', () => {
  assert.equal(validateTunisianPhone('22458910').valid, true);
  assert.equal(validateTunisianPhone('98112233').valid, true);
  assert.equal(validateTunisianPhone('55102030').valid, true);
  assert.equal(validateTunisianPhone('12345678').valid, false);
  assert.equal(validateTunisianPhone('224589').valid, false);
});

test('Code OTP exige 6 chiffres', () => {
  assert.equal(validateOtpCode('123456').valid, true);
  assert.equal(validateOtpCode('12345').valid, false);
  assert.equal(validateOtpCode('12345A').valid, false);
});

test('Identifiant unique de connexion accepte CIN (8 chiffres) ou téléphone (+216...)', () => {
  assert.equal(validateCitizenIdentifier('09481234').valid, true);
  assert.equal(validateCitizenIdentifier('+216 22 458 910').valid, true);
  assert.equal(validateCitizenIdentifier('0021622458910').valid, true);
  assert.equal(validateCitizenIdentifier('22458910').valid, true);
  assert.equal(validateCitizenIdentifier('1234').valid, false);
  assert.equal(validateCitizenIdentifier('+216 12345678').valid, false);
  assert.equal(validateCitizenPassword('Signali2026!').valid, true);
  assert.equal(validateCitizenPassword('short').valid, false);
});

test('Le matricule est requis uniquement pour Circulation & Stationnement', () => {
  assert.equal(requiresLicensePlate('circulation'), true);
  assert.equal(requiresLicensePlate('proprete'), false);
  assert.equal(requiresLicensePlate('urbanisme'), false);
  assert.ok(CATEGORY_CATALOG.circulation.subCategories.length >= 3);
  assert.ok(CATEGORY_CATALOG.urbanisme.subCategories.length >= 3);
});

test('Validation du matricule tunisien', () => {
  assert.equal(validateTunisianPlate('123 TUN 4567').valid, true);
  assert.equal(validateTunisianPlate('214 RS 890').valid, true);
  assert.equal(validateTunisianPlate('123 تونس 4567').valid, true);
  assert.equal(validateTunisianPlate('').valid, false);
  assert.equal(validateTunisianPlate('INVALID').valid, false);
});

test('Répartition exacte 70% Citoyen / 25% État / 5% Plateforme', () => {
  const split60 = calculateFineDistribution(60);
  assert.equal(split60.citizenShareTnd, 42);
  assert.equal(split60.stateShareTnd, 15);
  assert.equal(split60.platformShareTnd, 3);
  assert.equal(
    split60.citizenShareTnd + split60.stateShareTnd + split60.platformShareTnd,
    60
  );

  const split100 = calculateFineDistribution(100);
  assert.equal(split100.citizenShareTnd, 70);
  assert.equal(split100.stateShareTnd, 25);
  assert.equal(split100.platformShareTnd, 5);
});

test('Validation des canaux et demandes de retrait', () => {
  assert.equal(validatePayoutDestination('D17', '22458910').valid, true);
  assert.equal(validatePayoutDestination('RIB', '12345678901234567890').valid, true);
  assert.equal(validatePayoutDestination('RIB', '12345').valid, false);

  assert.equal(validateWithdrawalRequest(20, 42, 'D17', '22458910').valid, true);
  assert.equal(validateWithdrawalRequest(5, 42, 'D17', '22458910').valid, false);
  assert.equal(validateWithdrawalRequest(50, 42, 'D17', '22458910').valid, false);
});

test('Soumission de signalement et retrait mettent à jour les enregistrements', () => {
  const trafficReport = createSubmittedReport({
    category: 'circulation',
    subCategory: 'Stationnement en double file',
    location: 'Av. Habib Bourguiba, Tunis',
    gpsCoords: '36.7992° N, 10.1802° E',
    timestamp: 'Aujourd’hui · 14:22',
    licensePlate: '123 tun 4567',
    evidenceImage: '/src/assets/images/tunis_traffic_infraction_1796631914774.jpg',
  });
  assert.equal(trafficReport.status, 'en_attente');
  assert.equal(trafficReport.subCategory, 'Stationnement en double file');
  assert.equal(trafficReport.licensePlate, '123 TUN 4567');
  assert.equal(trafficReport.citizenRewardTnd, 42);

  const wasteReport = createSubmittedReport({
    category: 'proprete',
    location: 'Lafayette, Tunis',
    gpsCoords: '36.8065° N, 10.1815° E',
    timestamp: 'Aujourd’hui · 14:25',
    licensePlate: 'SHOULD_BE_IGNORED',
    evidenceImage: '/src/assets/images/tunis_waste_infraction_1796631914739.jpg',
  });
  assert.equal(wasteReport.licensePlate, undefined);

  const withdrawal = applyWithdrawalTransaction(42, 20, 'Flouci', '22458910', 'Aujourd’hui');
  assert.equal(withdrawal.newBalanceTnd, 22);
  assert.equal(withdrawal.record.status, 'en_cours');
  assert.equal(withdrawal.record.amountTnd, 20);
});

test('Validation et rejet motivé par l’autorité mettent à jour statut et répartition', () => {
  const pending = createSubmittedReport({
    category: 'proprete',
    location: 'Lafayette, Tunis',
    gpsCoords: '36.8065° N, 10.1815° E',
    timestamp: 'Hier · 16:15',
    evidenceImage: '/src/assets/images/tunis_waste_infraction_1796631914739.jpg',
  });

  const validated = validateReportByAuthority(pending, 100);
  assert.equal(validated.updatedReport.status, 'valide');
  assert.equal(validated.citizenCreditTnd, 70);
  assert.equal(validated.distribution.stateShareTnd, 25);
  assert.equal(validated.distribution.platformShareTnd, 5);

  const emptyReject = rejectReportByAuthority(pending, '  ');
  assert.equal(emptyReject.valid, false);

  const validReject = rejectReportByAuthority(pending, 'Zone non couverte par arrêté.');
  assert.equal(validReject.valid, true);
  assert.equal(validReject.updatedReport?.status, 'rejete');
  assert.equal(validReject.updatedReport?.citizenRewardTnd, 0);
});
