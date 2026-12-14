export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 500, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export const signaliApi = {
  async extractCinOcr(
    rectoBlob: Blob,
    versoBlob: Blob
  ): Promise<{
    extracted: {
      cin: string;
      lastName: string;
      firstName: string;
      birthDate: string;
      birthPlace: string;
      address: string;
    };
    source: string;
  }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const form = new FormData();
    form.append('recto', rectoBlob, 'cin-recto.jpg');
    form.append('verso', versoBlob, 'cin-verso.jpg');

    try {
      const res = await fetch('/api/auth/cin-ocr', {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
      const text = await res.text();
      const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      if (!res.ok) {
        throw new ApiError(
          typeof data.error === 'string'
            ? data.error
            : `Erreur OCR (${res.status}).`,
          res.status,
          typeof data.code === 'string' ? data.code : 'OCR_ERROR'
        );
      }
      return data as {
        extracted: {
          cin: string;
          lastName: string;
          firstName: string;
          birthDate: string;
          birthPlace: string;
          address: string;
        };
        source: string;
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(
        'Extraction OCR indisponible. Complétez vos champs manuellement.',
        503,
        'OCR_UNAVAILABLE'
      );
    } finally {
      clearTimeout(timeout);
    }
  },
};
