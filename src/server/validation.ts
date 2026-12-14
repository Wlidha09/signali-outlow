import path from 'node:path';

export type InfractionCategory = 'circulation' | 'proprete' | 'urbanisme';
export type PayoutChannel = 'D17' | 'Flouci' | 'RIB';

export const ALLOWED_CATEGORIES: readonly InfractionCategory[] = [
  'circulation',
  'proprete',
  'urbanisme',
];

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 Mo max par preuve caméra

export function isValidCin(cin: string): boolean {
  return /^\d{8}$/.test(cin.replace(/\s+/g, ''));
}

export function isValidTunisianPhone(phone: string): boolean {
  const cleaned = phone.replace(/^\+216/, '').replace(/[\s-]/g, '');
  return /^[24579]\d{7}$/.test(cleaned);
}

export function normalizePhone(phone: string): string {
  return phone.replace(/^\+216/, '').replace(/[\s-]/g, '');
}

export function isValidOtp(otp: string): boolean {
  return /^\d{6}$/.test(otp.trim());
}

export function isValidCitizenPassword(password: string): boolean {
  return typeof password === 'string' && password.length >= 8 && password.length <= 128;
}

export function parseCitizenIdentifier(raw: string): {
  valid: boolean;
  cleaned: string;
  cinCandidate?: string;
  phoneCandidate?: string;
  error?: string;
} {
  const compact = raw.replace(/[\s()-]/g, '').trim();
  if (!compact) {
    return {
      valid: false,
      cleaned: '',
      error: 'Saisissez votre numéro CIN (8 chiffres) ou numéro de téléphone (+216...).',
    };
  }

  if (compact.startsWith('00') || compact.startsWith('+')) {
    const intl = compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
    if (!/^\+[1-9]\d{6,14}$/.test(intl)) {
      return {
        valid: false,
        cleaned: compact,
        error: 'Format téléphonique international invalide (ex. +216 22458910).',
      };
    }
    if (intl.startsWith('+216')) {
      const local = normalizePhone(intl);
      if (!isValidTunisianPhone(local)) {
        return {
          valid: false,
          cleaned: intl,
          error: 'Numéro tunisien (+216) à 8 chiffres invalide.',
        };
      }
      return { valid: true, cleaned: intl, phoneCandidate: local };
    }
    return { valid: true, cleaned: intl, phoneCandidate: intl };
  }

  if (/^\d{8}$/.test(compact)) {
    return {
      valid: true,
      cleaned: compact,
      cinCandidate: compact,
      phoneCandidate: isValidTunisianPhone(compact) ? compact : undefined,
    };
  }

  return {
    valid: false,
    cleaned: compact,
    error: 'Identifiant invalide : entrez un N° CIN (8 chiffres) ou téléphone (+216...).',
  };
}

export function normalizePlate(plate: string): string {
  return plate.trim().toUpperCase().replace(/\s+/g, ' ');
}

export function isValidPlate(plate: string): boolean {
  const normalized = normalizePlate(plate);
  const latinPattern = /^\d{1,3}\s?(TUN|RS|NT)\s?\d{1,4}$/i;
  const arabicPattern = /^\d{1,4}\s?تونس\s?\d{1,4}$/;
  return latinPattern.test(normalized) || arabicPattern.test(normalized);
}

export function isValidPayoutDestination(channel: PayoutChannel, destination: string): boolean {
  const clean = destination.replace(/\s+/g, '');
  if (channel === 'RIB') {
    return /^\d{20}$/.test(clean);
  }
  return isValidTunisianPhone(clean);
}

export function parseAndValidateGps(raw: string): {
  valid: boolean;
  lat?: number;
  lng?: number;
  formatted?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80) {
    return { valid: false };
  }

  // Format 1: "36.7992° N, 10.1802° E" (ou S / W)
  const cardinalMatch = trimmed.match(
    /^(-?\d{1,2}(?:\.\d{1,7})?)\s*°?\s*([NS])?\s*,\s*(-?\d{1,3}(?:\.\d{1,7})?)\s*°?\s*([EW])?$/i
  );
  if (!cardinalMatch) {
    return { valid: false };
  }

  let lat = Number.parseFloat(cardinalMatch[1]);
  let lng = Number.parseFloat(cardinalMatch[3]);
  const latDir = cardinalMatch[2]?.toUpperCase();
  const lngDir = cardinalMatch[4]?.toUpperCase();

  if (latDir === 'S' && lat > 0) lat = -lat;
  if (lngDir === 'W' && lng > 0) lng = -lng;

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { valid: false };
  }

  const latLabel = `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}`;
  const lngLabel = `${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'}`;
  return {
    valid: true,
    lat,
    lng,
    formatted: `${latLabel}, ${lngLabel}`,
  };
}

export function detectImageFormat(buffer: Buffer): {
  valid: boolean;
  mime?: 'image/jpeg' | 'image/png' | 'image/webp';
  ext?: '.jpg' | '.png' | '.webp';
} {
  if (!buffer || buffer.length < 12) {
    return { valid: false };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { valid: true, mime: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { valid: true, mime: 'image/png', ext: '.png' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { valid: true, mime: 'image/webp', ext: '.webp' };
  }
  return { valid: false };
}

export function resolveConfinedPath(baseDir: string, unsafeFileName: string): string | null {
  const safeBase = path.resolve(baseDir);
  const cleaned = path.basename(unsafeFileName);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return null;
  }
  const resolved = path.resolve(safeBase, cleaned);
  if (!resolved.startsWith(safeBase + path.sep)) {
    return null;
  }
  return resolved;
}

export function computeFineSplit(totalFineTnd: number): {
  totalFineTnd: number;
  citizenShareTnd: number;
  stateShareTnd: number;
  platformShareTnd: number;
} {
  const safeTotal = Math.max(0, Math.round(totalFineTnd * 100) / 100);
  const citizenShareTnd = Math.round(safeTotal * 0.7 * 100) / 100;
  const stateShareTnd = Math.round(safeTotal * 0.25 * 100) / 100;
  const platformShareTnd = Math.round((safeTotal - citizenShareTnd - stateShareTnd) * 100) / 100;
  return {
    totalFineTnd: safeTotal,
    citizenShareTnd,
    stateShareTnd,
    platformShareTnd,
  };
}

export interface KycIdentityFieldsInput {
  lastName: string;
  firstName: string;
  birthDate: string;
  birthPlace: string;
  address: string;
}

export function validateKycProfileFields(raw: Partial<KycIdentityFieldsInput>): {
  valid: boolean;
  error?: string;
  sanitized?: KycIdentityFieldsInput;
} {
  const clean = (v: unknown, max: number) =>
    typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';

  const lastName = clean(raw.lastName, 60);
  const firstName = clean(raw.firstName, 60);
  const birthDate = clean(raw.birthDate, 32);
  const birthPlace = clean(raw.birthPlace, 80);
  const address = clean(raw.address, 180);

  if (lastName.length < 2) {
    return { valid: false, error: 'Le nom de famille (min. 2 caractères) est obligatoire.' };
  }
  if (firstName.length < 2) {
    return { valid: false, error: 'Le prénom (min. 2 caractères) est obligatoire.' };
  }
  if (birthDate.length < 4 || !/\d/.test(birthDate)) {
    return { valid: false, error: 'La date de naissance est obligatoire (ex. 14/05/1995).' };
  }
  if (birthPlace.length < 2) {
    return { valid: false, error: 'Le lieu de naissance est obligatoire.' };
  }
  if (address.length < 4) {
    return { valid: false, error: 'L’adresse complète (min. 4 caractères) est obligatoire.' };
  }

  return {
    valid: true,
    sanitized: { lastName, firstName, birthDate, birthPlace, address },
  };
}

