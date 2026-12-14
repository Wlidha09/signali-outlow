import fs from 'node:fs';
import path from 'node:path';
import type { InfractionCategory, PayoutChannel } from './validation.ts';
import { resolveConfinedPath } from './validation.ts';

export interface AdminAccount {
  id: string;
  email: string;
  role: 'super_admin';
  passwordHash: string;
  createdAt: string;
}

export interface StoredCinPhotos {
  rectoFile: string;
  versoFile: string;
  capturedAt: string;
}

export interface StoredCitizen {
  id: string;
  firebaseUid?: string;
  passwordHash?: string;
  fullName: string;
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  birthPlace?: string;
  address?: string;
  cin: string;
  phone: string;
  trustScore: number;
  payoutChannel: PayoutChannel;
  payoutDestination: string;
  verified: boolean;
  cinPhotos?: StoredCinPhotos;
  balanceTnd: number;
  createdAt: string;
}

export interface StoredReport {
  id: string;
  citizenId: string;
  category: InfractionCategory;
  subCategory: string;
  title: string;
  location: string;
  gpsCoords: string;
  timestamp: string;
  licensePlate?: string;
  status: 'en_attente' | 'valide' | 'rejete';
  totalFineTnd: number;
  citizenRewardTnd: number;
  evidenceImage: string;
  rejectionReason?: string;
  createdAt: string;
}

export interface StoredWithdrawal {
  id: string;
  citizenId: string;
  amountTnd: number;
  channel: PayoutChannel;
  destination: string;
  dateLabel: string;
  status: 'complete' | 'en_cours' | 'echoue';
  reference: string;
  createdAt: string;
}

export interface OtpChallenge {
  id: string;
  cin: string;
  phone: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
}

export interface TempAuditLog {
  id: string;
  action: string;
  actorRole: 'citizen' | 'admin' | 'system';
  createdAt: string;
}

export interface SignaliDatabase {
  schemaVersion: number;
  adminAccounts: AdminAccount[];
  users: StoredCitizen[];
  reports: StoredReport[];
  withdrawals: StoredWithdrawal[];
  otpChallenges: OtpChallenge[];
  tempLogs: TempAuditLog[];
  lastResetAt: string | null;
}

export interface ResetResult {
  clearedUsers: number;
  clearedReports: number;
  clearedWithdrawals: number;
  clearedOtpChallenges: number;
  clearedTempLogs: number;
  clearedMediaFiles: number;
  preservedAdmins: number;
  resetAt: string;
}

const DEFAULT_DB_PATH = path.resolve(process.cwd(), 'data', 'signali-db.json');
const DEFAULT_UPLOAD_DIR = path.resolve(process.cwd(), 'uploads', 'evidence');
const DEFAULT_KYC_DIR = path.resolve(process.cwd(), 'uploads', 'kyc-private');

function createEmptyDatabase(): SignaliDatabase {
  return {
    schemaVersion: 1,
    adminAccounts: [],
    users: [],
    reports: [],
    withdrawals: [],
    otpChallenges: [],
    tempLogs: [],
    lastResetAt: null,
  };
}

export class SignaliStoreEngine {
  readonly dbPath: string;
  readonly uploadDir: string;
  readonly kycDir: string;

  constructor(options?: { dbPath?: string; uploadDir?: string; kycDir?: string }) {
    this.dbPath = options?.dbPath ? path.resolve(options.dbPath) : DEFAULT_DB_PATH;
    this.uploadDir = options?.uploadDir ? path.resolve(options.uploadDir) : DEFAULT_UPLOAD_DIR;
    this.kycDir = options?.kycDir
      ? path.resolve(options.kycDir)
      : options?.uploadDir
      ? path.resolve(path.dirname(options.uploadDir), 'kyc-private')
      : DEFAULT_KYC_DIR;
    this.ensureDirectories();
  }

  private ensureDirectories(): void {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.uploadDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.kycDir, { recursive: true, mode: 0o700 });
  }

  readDb(): SignaliDatabase {
    this.ensureDirectories();
    if (!fs.existsSync(this.dbPath)) {
      const initial = createEmptyDatabase();
      this.writeDb(initial);
      return initial;
    }
    try {
      const raw = fs.readFileSync(this.dbPath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<SignaliDatabase>;
      return {
        schemaVersion: parsed.schemaVersion ?? 1,
        adminAccounts: Array.isArray(parsed.adminAccounts) ? parsed.adminAccounts : [],
        users: Array.isArray(parsed.users) ? parsed.users : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        withdrawals: Array.isArray(parsed.withdrawals) ? parsed.withdrawals : [],
        otpChallenges: Array.isArray(parsed.otpChallenges) ? parsed.otpChallenges : [],
        tempLogs: Array.isArray(parsed.tempLogs) ? parsed.tempLogs : [],
        lastResetAt: parsed.lastResetAt ?? null,
      };
    } catch {
      const reset = createEmptyDatabase();
      this.writeDb(reset);
      return reset;
    }
  }

  writeDb(db: SignaliDatabase): void {
    this.ensureDirectories();
    const tmpPath = `${this.dbPath}.${process.pid}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, this.dbPath);
  }

  saveEvidenceFile(fileName: string, buffer: Buffer): string {
    this.ensureDirectories();
    const target = resolveConfinedPath(this.uploadDir, fileName);
    if (!target) {
      throw new Error('Chemin de fichier média invalide');
    }
    fs.writeFileSync(target, buffer, { mode: 0o600 });
    return `/api/media/${path.basename(target)}`;
  }

  readEvidenceFile(fileName: string): string | null {
    const target = resolveConfinedPath(this.uploadDir, fileName);
    if (!target || !fs.existsSync(target)) {
      return null;
    }
    return target;
  }

  saveKycCinPhoto(fileName: string, buffer: Buffer): string {
    this.ensureDirectories();
    const target = resolveConfinedPath(this.kycDir, fileName);
    if (!target) {
      throw new Error('Chemin de fichier CIN invalide');
    }
    fs.writeFileSync(target, buffer, { mode: 0o600 });
    return path.basename(target);
  }

  readKycCinPhoto(fileName: string): string | null {
    const target = resolveConfinedPath(this.kycDir, fileName);
    if (!target || !fs.existsSync(target)) {
      return null;
    }
    return target;
  }

  /**
   * Purge toutes les données de test (utilisateurs citoyens, signalements, retraits,
   * défis OTP, journaux temporaires et médias téléversés) tout en préservant
   * la structure du schéma et les comptes administrateurs principaux.
   */
  resetTestData(): ResetResult {
    const current = this.readDb();
    let clearedMediaFiles = 0;

    for (const dir of [this.uploadDir, this.kycDir]) {
      if (fs.existsSync(dir)) {
        const entries = fs.readdirSync(dir);
        for (const entry of entries) {
          const resolved = resolveConfinedPath(dir, entry);
          if (resolved && fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            fs.unlinkSync(resolved);
            clearedMediaFiles += 1;
          }
        }
      }
    }

    const resetAt = new Date().toISOString();
    const result: ResetResult = {
      clearedUsers: current.users.length,
      clearedReports: current.reports.length,
      clearedWithdrawals: current.withdrawals.length,
      clearedOtpChallenges: current.otpChallenges.length,
      clearedTempLogs: current.tempLogs.length,
      clearedMediaFiles,
      preservedAdmins: current.adminAccounts.length,
      resetAt,
    };

    const nextDb: SignaliDatabase = {
      schemaVersion: current.schemaVersion,
      adminAccounts: current.adminAccounts,
      users: [],
      reports: [],
      withdrawals: [],
      otpChallenges: [],
      tempLogs: [],
      lastResetAt: resetAt,
    };

    this.writeDb(nextDb);
    return result;
  }

  getAggregatedStats() {
    const db = this.readDb();
    const pendingCount = db.reports.filter((r) => r.status === 'en_attente').length;
    const validatedReports = db.reports.filter((r) => r.status === 'valide');
    const rejectedCount = db.reports.filter((r) => r.status === 'rejete').length;
    const totalCitizenPaidTnd =
      Math.round(validatedReports.reduce((acc, r) => acc + r.citizenRewardTnd, 0) * 100) / 100;
    const totalStateCollectedTnd =
      Math.round(
        validatedReports.reduce(
          (acc, r) => acc + Math.round(r.totalFineTnd * 0.25 * 100) / 100,
          0
        ) * 100
      ) / 100;

    return {
      totalUsers: db.users.length,
      totalReports: db.reports.length,
      pendingReports: pendingCount,
      validatedReports: validatedReports.length,
      rejectedReports: rejectedCount,
      totalWithdrawals: db.withdrawals.length,
      totalCitizenPaidTnd,
      totalStateCollectedTnd,
      lastResetAt: db.lastResetAt,
    };
  }
}

export const defaultStore = new SignaliStoreEngine();
