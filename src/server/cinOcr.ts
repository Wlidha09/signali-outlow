import { GoogleGenAI, Type } from '@google/genai';

export interface CinImageInput {
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface CinOcrExtractedData {
  cin: string;
  lastName: string;
  firstName: string;
  birthDate: string;
  birthPlace: string;
  address: string;
}

export type CinOcrExtractor = (images: {
  recto: CinImageInput;
  verso: CinImageInput;
}) => Promise<CinOcrExtractedData>;

export class CinOcrError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'CinOcrError';
    this.code = code;
    this.status = status;
  }
}

const ARABIC_INDIC_MAP: Record<string, string> = {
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

export function normalizeCinDigits(raw: string): string {
  const mapped = String(raw ?? '')
    .split('')
    .map((ch) => ARABIC_INDIC_MAP[ch] ?? ch)
    .join('');
  const digits = mapped.replace(/\D/g, '');
  return /^\d{8}$/.test(digits) ? digits : '';
}

export function sanitizeCinOcrPayload(raw: Partial<CinOcrExtractedData>): CinOcrExtractedData {
  const cleanField = (val: unknown, maxLen: number) =>
    typeof val === 'string' ? val.replace(/\s+/g, ' ').trim().slice(0, maxLen) : '';

  return {
    cin: normalizeCinDigits(cleanField(raw.cin, 32)),
    lastName: cleanField(raw.lastName, 60),
    firstName: cleanField(raw.firstName, 60),
    birthDate: cleanField(raw.birthDate, 32),
    birthPlace: cleanField(raw.birthPlace, 80),
    address: cleanField(raw.address, 180),
  };
}

export async function extractTunisianCinWithGemini(images: {
  recto: CinImageInput;
  verso: CinImageInput;
}): Promise<CinOcrExtractedData> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new CinOcrError(
      'OCR_UNAVAILABLE',
      503,
      'Service OCR automatique indisponible. Saisissez ou corrigez vos informations manuellement.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const rectoPart = {
    inlineData: {
      mimeType: images.recto.mimeType,
      data: images.recto.buffer.toString('base64'),
    },
  };
  const versoPart = {
    inlineData: {
      mimeType: images.verso.mimeType,
      data: images.verso.buffer.toString('base64'),
    },
  };
  const promptPart = {
    text:
      'Tu es un moteur OCR spécialisé pour la Carte d’Identité Nationale tunisienne (CIN : Recto en image 1, Verso en image 2). ' +
      'Extrais uniquement les champs réellement lisibles sur la carte : ' +
      'cin (8 chiffres exacts en chiffres latins 0-9), lastName (Nom / اللقب), firstName (Prénom / الاسم), ' +
      'birthDate (Date de naissance au format JJ/MM/AAAA si lisible), birthPlace (Lieu de naissance / مكان الولادة), ' +
      'address (Adresse de résidence figurant au verso / العنوان). ' +
      'Si un champ est absent, flou ou illisible, renvoie une chaîne vide "". Ne devine jamais aucune valeur.',
  };

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts: [rectoPart, versoPart, promptPart] },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            cin: { type: Type.STRING, description: 'Numéro CIN tunisien à 8 chiffres' },
            lastName: { type: Type.STRING, description: 'Nom de famille (اللقب)' },
            firstName: { type: Type.STRING, description: 'Prénom (الاسم)' },
            birthDate: { type: Type.STRING, description: 'Date de naissance JJ/MM/AAAA' },
            birthPlace: { type: Type.STRING, description: 'Lieu de naissance' },
            address: { type: Type.STRING, description: 'Adresse au verso de la CIN' },
          },
        },
      },
    });

    const text = (response.text ?? '{}').trim();
    const parsed = JSON.parse(text) as Partial<CinOcrExtractedData>;
    return sanitizeCinOcrPayload(parsed);
  } catch (err) {
    if (err instanceof CinOcrError) {
      throw err;
    }
    throw new CinOcrError(
      'OCR_FAILED',
      502,
      'Lecture OCR automatique impossible sur ces photos. Saisissez ou corrigez vos informations manuellement.'
    );
  }
}
