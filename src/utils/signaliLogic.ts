import type {
  CitizenReport,
  InfractionCategory,
  PayoutChannel,
  WithdrawalRecord,
} from '../types/signali';

export const FINE_SPLIT_RATIOS = {
  citizen: 0.7,
  state: 0.25,
  platform: 0.05,
} as const;

export const MIN_WITHDRAWAL_TND = 10;

export interface CategoryMeta {
  id: InfractionCategory;
  label: string;
  shortLabel: string;
  description: string;
  subCategories: string[];
  requiresPlate: boolean;
  estimatedFineTnd: number;
  sampleLocation: string;
  sampleGps: string;
  samplePlate: string;
  sampleImage: string;
}

export const CATEGORY_CATALOG: Record<InfractionCategory, CategoryMeta> = {
  circulation: {
    id: 'circulation',
    label: 'Circulation & Stationnement',
    shortLabel: 'Circulation',
    description: 'Stationnement gênant, passage piéton, double file, feu rouge.',
    subCategories: [
      'Stationnement sur passage piéton',
      'Stationnement en double file',
      'Empiètement trottoir / accès PMR',
      'Franchissement feu rouge',
    ],
    requiresPlate: true,
    estimatedFineTnd: 60,
    sampleLocation: 'Av. Habib Bourguiba, Tunis',
    sampleGps: '36.7992° N, 10.1802° E',
    samplePlate: '123 TUN 4567',
    sampleImage: '/src/assets/images/tunis_traffic_infraction_1796631914774.jpg',
  },
  proprete: {
    id: 'proprete',
    label: 'Propreté & Environnement',
    shortLabel: 'Propreté',
    description: 'Dépôt sauvage de gravats, ordures hors bacs, déversement illicite.',
    subCategories: [
      'Dépôt sauvage de gravats',
      'Ordures ménagères hors conteneur',
      'Déversement liquide sur chaussée',
    ],
    requiresPlate: false,
    estimatedFineTnd: 100,
    sampleLocation: 'Rue de Marseille, Lafayette',
    sampleGps: '36.8065° N, 10.1815° E',
    samplePlate: '',
    sampleImage: '/src/assets/images/tunis_waste_infraction_1796631914739.jpg',
  },
  urbanisme: {
    id: 'urbanisme',
    label: 'Urbanisme & Bâtiments',
    shortLabel: 'Urbanisme',
    description: 'Construction sans permis, empiètement trottoir, chantier non sécurisé.',
    subCategories: [
      'Empiètement chantier sur trottoir',
      'Construction sans permis affiché',
      'Échafaudage ou façade dangereuse',
    ],
    requiresPlate: false,
    estimatedFineTnd: 200,
    sampleLocation: 'Rue El Jazira, Médina Tunis',
    sampleGps: '36.7948° N, 10.1729° E',
    samplePlate: '',
    sampleImage: '/src/assets/images/tunis_urban_infraction_1796631916138.jpg',
  },
};

export function requiresLicensePlate(category: InfractionCategory): boolean {
  return CATEGORY_CATALOG[category].requiresPlate;
}

export function validateTunisianCin(cin: string): { valid: boolean; error?: string } {
  const cleaned = cin.replace(/\s+/g, '');
  if (!/^\d{8}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Le numéro CIN tunisien doit contenir exactement 8 chiffres.',
    };
  }
  return { valid: true };
}

export function validateTunisianPhone(phone: string): { valid: boolean; error?: string } {
  const cleaned = phone.replace(/[\s-]/g, '');
  if (!/^[24579]\d{7}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Numéro tunisien à 8 chiffres requis (commençant par 2, 4, 5, 7 ou 9).',
    };
  }
  return { valid: true };
}

export function validateOtpCode(otp: string): { valid: boolean; error?: string } {
  const cleaned = otp.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) {
    return {
      valid: false,
      error: 'Entrez le code OTP à 6 chiffres reçu par SMS.',
    };
  }
  return { valid: true };
}

export function validateCitizenIdentifier(raw: string): {
  valid: boolean;
  kind?: 'cin' | 'phone';
  cleaned?: string;
  error?: string;
} {
  const compact = raw.replace(/[\s()-]/g, '').trim();
  if (!compact) {
    return {
      valid: false,
      error: 'Saisissez votre N° CIN (8 chiffres) ou téléphone (+216...).',
    };
  }

  if (compact.startsWith('00') || compact.startsWith('+')) {
    const intl = compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
    if (!/^\+[1-9]\d{6,14}$/.test(intl)) {
      return {
        valid: false,
        error: 'Numéro international invalide (ex. +216 22458910).',
      };
    }
    if (intl.startsWith('+216')) {
      const local = intl.slice(4);
      if (!/^[24579]\d{7}$/.test(local)) {
        return {
          valid: false,
          error: 'Numéro tunisien (+216) à 8 chiffres invalide.',
        };
      }
      return { valid: true, kind: 'phone', cleaned: local };
    }
    return { valid: true, kind: 'phone', cleaned: intl };
  }

  if (/^\d{8}$/.test(compact)) {
    return {
      valid: true,
      kind: /^[24579]\d{7}$/.test(compact) ? 'phone' : 'cin',
      cleaned: compact,
    };
  }

  return {
    valid: false,
    error: 'Identifiant invalide : saisissez 8 chiffres (CIN) ou un numéro (+216...).',
  };
}

export function validateCitizenPassword(password: string): {
  valid: boolean;
  error?: string;
} {
  if (!password || password.length < 8) {
    return {
      valid: false,
      error: 'Le mot de passe doit contenir au moins 8 caractères.',
    };
  }
  if (password.length > 128) {
    return {
      valid: false,
      error: 'Le mot de passe ne doit pas dépasser 128 caractères.',
    };
  }
  return { valid: true };
}

export function normalizeTunisianPlate(plate: string): string {
  return plate.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function validateTunisianPlate(plate: string): { valid: boolean; error?: string } {
  const normalized = normalizeTunisianPlate(plate);
  if (!normalized) {
    return {
      valid: false,
      error: 'Le matricule du véhicule est obligatoire pour la catégorie Circulation.',
    };
  }
  const latinPattern = /^\d{1,3}\s?(TUN|RS|NT)\s?\d{1,4}$/i;
  const arabicPattern = /^\d{1,4}\s?تونس\s?\d{1,4}$/;
  if (!latinPattern.test(normalized) && !arabicPattern.test(normalized)) {
    return {
      valid: false,
      error: 'Format attendu : ex. 123 TUN 4567 ou 214 RS 890.',
    };
  }
  return { valid: true };
}

export function calculateFineDistribution(totalFineTnd: number): {
  totalFineTnd: number;
  citizenShareTnd: number;
  stateShareTnd: number;
  platformShareTnd: number;
} {
  const safeTotal = Math.max(0, Math.round(totalFineTnd * 100) / 100);
  const citizenShareTnd = Math.round(safeTotal * FINE_SPLIT_RATIOS.citizen * 100) / 100;
  const stateShareTnd = Math.round(safeTotal * FINE_SPLIT_RATIOS.state * 100) / 100;
  const platformShareTnd =
    Math.round((safeTotal - citizenShareTnd - stateShareTnd) * 100) / 100;

  return {
    totalFineTnd: safeTotal,
    citizenShareTnd,
    stateShareTnd,
    platformShareTnd,
  };
}

export function validatePayoutDestination(
  channel: PayoutChannel,
  destination: string
): { valid: boolean; error?: string } {
  const cleaned = destination.replace(/\s+/g, '');
  if (channel === 'RIB') {
    if (!/^\d{20}$/.test(cleaned)) {
      return {
        valid: false,
        error: 'Un RIB bancaire tunisien valide comporte 20 chiffres.',
      };
    }
    return { valid: true };
  }
  if (!/^[24579]\d{7}$/.test(cleaned)) {
    return {
      valid: false,
      error: `Entrez le numéro mobile ${channel} à 8 chiffres.`,
    };
  }
  return { valid: true };
}

export function validateWithdrawalRequest(
  amountTnd: number,
  availableBalanceTnd: number,
  channel: PayoutChannel,
  destination: string
): { valid: boolean; error?: string } {
  if (!Number.isFinite(amountTnd) || amountTnd < MIN_WITHDRAWAL_TND) {
    return {
      valid: false,
      error: `Le montant minimum de retrait est de ${MIN_WITHDRAWAL_TND.toFixed(2)} TND.`,
    };
  }
  if (amountTnd > availableBalanceTnd) {
    return {
      valid: false,
      error: 'Montant supérieur à votre solde retirable disponible.',
    };
  }
  return validatePayoutDestination(channel, destination);
}

export function formatTnd(amount: number): string {
  return `${amount.toFixed(2)} TND`;
}

export function createSubmittedReport(params: {
  category: InfractionCategory;
  subCategory?: string;
  location: string;
  gpsCoords: string;
  timestamp: string;
  licensePlate?: string;
  evidenceImage: string;
}): CitizenReport {
  const meta = CATEGORY_CATALOG[params.category];
  const split = calculateFineDistribution(meta.estimatedFineTnd);
  const chosenSub = params.subCategory?.trim() || meta.subCategories[0];

  return {
    id: `SIG-${Math.floor(100000 + Math.random() * 900000)}`,
    category: params.category,
    subCategory: chosenSub,
    title: chosenSub,
    location: params.location,
    gpsCoords: params.gpsCoords,
    timestamp: params.timestamp,
    licensePlate:
      meta.requiresPlate && params.licensePlate
        ? normalizeTunisianPlate(params.licensePlate)
        : undefined,
    status: 'en_attente',
    totalFineTnd: split.totalFineTnd,
    citizenRewardTnd: split.citizenShareTnd,
    evidenceImage: params.evidenceImage,
  };
}

export function validateReportByAuthority(
  report: CitizenReport,
  approvedFineTnd: number
): {
  updatedReport: CitizenReport;
  distribution: ReturnType<typeof calculateFineDistribution>;
  citizenCreditTnd: number;
  trustScoreDelta: number;
} {
  const distribution = calculateFineDistribution(approvedFineTnd);
  const updatedReport: CitizenReport = {
    ...report,
    status: 'valide',
    totalFineTnd: distribution.totalFineTnd,
    citizenRewardTnd: distribution.citizenShareTnd,
    rejectionReason: undefined,
  };

  return {
    updatedReport,
    distribution,
    citizenCreditTnd: distribution.citizenShareTnd,
    trustScoreDelta: 2,
  };
}

export function rejectReportByAuthority(
  report: CitizenReport,
  reason: string
): { valid: boolean; error?: string; updatedReport?: CitizenReport } {
  const trimmed = reason.trim();
  if (trimmed.length < 5) {
    return {
      valid: false,
      error: 'Veuillez saisir un motif de rejet explicite (minimum 5 caractères).',
    };
  }
  return {
    valid: true,
    updatedReport: {
      ...report,
      status: 'rejete',
      citizenRewardTnd: 0,
      rejectionReason: trimmed,
    },
  };
}

export function applyWithdrawalTransaction(
  currentBalanceTnd: number,
  amountTnd: number,
  channel: PayoutChannel,
  destination: string,
  dateLabel: string
): { newBalanceTnd: number; record: WithdrawalRecord } {
  const roundedAmount = Math.round(amountTnd * 100) / 100;
  const newBalanceTnd = Math.max(0, Math.round((currentBalanceTnd - roundedAmount) * 100) / 100);
  const maskedDest =
    channel === 'RIB'
      ? `RIB •••• ${destination.slice(-4)}`
      : `${channel} · ${destination.slice(0, 2)} ••• ${destination.slice(-3)}`;

  const record: WithdrawalRecord = {
    id: `RET-${Math.floor(1000 + Math.random() * 9000)}`,
    amountTnd: roundedAmount,
    channel,
    destination: maskedDest,
    dateLabel,
    status: 'en_cours',
    reference: `TN-${channel.toUpperCase()}-${Math.floor(100000 + Math.random() * 900000)}`,
  };

  return { newBalanceTnd, record };
}

export function validateGpsCoords(raw: string): { valid: boolean; error?: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(
    /^(-?\d{1,2}(?:\.\d{1,7})?)\s*°?\s*([NS])?\s*,\s*(-?\d{1,3}(?:\.\d{1,7})?)\s*°?\s*([EW])?$/i
  );
  if (!match) {
    return { valid: false, error: 'Format de coordonnées GPS invalide.' };
  }
  let lat = Number.parseFloat(match[1]);
  let lng = Number.parseFloat(match[3]);
  if (match[2]?.toUpperCase() === 'S' && lat > 0) lat = -lat;
  if (match[4]?.toUpperCase() === 'W' && lng > 0) lng = -lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false, error: 'Coordonnées GPS hors limites.' };
  }
  return { valid: true };
}

