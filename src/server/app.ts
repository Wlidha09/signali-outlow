import express from 'express';
import type { Request, Response } from 'express';
import multer from 'multer';
import { RateLimiter } from './auth.ts';
import {
  CinOcrError,
  extractTunisianCinWithGemini,
  type CinOcrExtractor,
} from './cinOcr.ts';
import { MAX_IMAGE_BYTES, detectImageFormat } from './validation.ts';

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>([
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost',
    'https://localhost',
    'capacitor://localhost',
  ]);
  if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
    try {
      origins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // ignore malformed APP_URL
    }
  }
  const extra = process.env.SIGNALI_ALLOWED_ORIGINS ?? '';
  for (const item of extra.split(',')) {
    const trimmed = item.trim();
    if (trimmed) origins.add(trimmed);
  }
  return origins;
}

export function createSignaliApp(options?: {
  isProduction?: boolean;
  extractCinFromImages?: CinOcrExtractor;
}) {
  const isProduction = options?.isProduction ?? process.env.NODE_ENV === 'production';
  const extractCinFromImages = options?.extractCinFromImages ?? extractTunisianCinWithGemini;
  const app = express();
  const rateLimiter = new RateLimiter();
  const allowedOrigins = getAllowedOrigins();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self)');

    const origin = req.headers.origin;
    if (origin) {
      const hostOrigin = req.headers.host ? `https://${req.headers.host}` : '';
      const httpHostOrigin = req.headers.host ? `http://${req.headers.host}` : '';
      if (
        allowedOrigins.has(origin) ||
        origin === hostOrigin ||
        origin === httpHostOrigin
      ) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      } else if (req.path.startsWith('/api/')) {
        res.status(403).json({ error: 'Origine CORS non autorisée.', code: 'CORS_FORBIDDEN' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '512kb' }));

  const kycUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_IMAGE_BYTES,
      files: 2,
    },
  });

  // 1. Santé publique (sans état disque ni fuite de variables sensibles)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      environment: isProduction ? 'production' : 'development',
      storageBackend: 'firestore+firebase-storage',
      statelessServer: true,
    });
  });

  // 2. Proxy OCR Gemini sans stockage disque (RAM uniquement, magic bytes validés)
  app.post(
    '/api/auth/cin-ocr',
    kycUpload.fields([
      { name: 'recto', maxCount: 1 },
      { name: 'verso', maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      const clientIp = req.ip ?? 'unknown';
      if (!rateLimiter.check(`cin-ocr:${clientIp}`, 15, 10 * 60 * 1000)) {
        res.status(429).json({
          error: 'Trop de requêtes OCR. Complétez vos champs manuellement ou patientez quelques minutes.',
          code: 'RATE_LIMITED',
          allowManualFallback: true,
        });
        return;
      }

      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const rectoFile = files?.recto?.[0];
      const versoFile = files?.verso?.[0];

      if (!rectoFile?.buffer || !versoFile?.buffer) {
        res.status(400).json({
          error: 'Les captures caméra Recto et Verso de la CIN sont requises pour l’OCR.',
          code: 'MISSING_CIN_PHOTOS',
          allowManualFallback: true,
        });
        return;
      }

      const rectoFmt = detectImageFormat(rectoFile.buffer);
      const versoFmt = detectImageFormat(versoFile.buffer);
      if (!rectoFmt.valid || !rectoFmt.mime || !versoFmt.valid || !versoFmt.mime) {
        res.status(415).json({
          error: 'Format d’image CIN non supporté (JPEG, PNG ou WebP requis).',
          code: 'UNSUPPORTED_IMAGE_FORMAT',
          allowManualFallback: true,
        });
        return;
      }

      try {
        const extracted = await extractCinFromImages({
          recto: { buffer: rectoFile.buffer, mimeType: rectoFmt.mime },
          verso: { buffer: versoFile.buffer, mimeType: versoFmt.mime },
        });
        res.json({ extracted, source: 'gemini' });
      } catch (err) {
        if (err instanceof CinOcrError) {
          res.status(err.status).json({
            error: err.message,
            code: err.code,
            allowManualFallback: true,
          });
          return;
        }
        res.status(502).json({
          error: 'Lecture OCR automatique impossible. Saisissez ou corrigez vos champs manuellement.',
          code: 'OCR_FAILED',
          allowManualFallback: true,
        });
      }
    }
  );

  return app;
}
