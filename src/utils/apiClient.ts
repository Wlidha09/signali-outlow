import type {
  CitizenReport,
  CitizenUser,
  InfractionCategory,
  PayoutChannel,
  WithdrawalRecord,
} from '../types/signali';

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

export interface ServerStats {
  totalUsers: number;
  totalReports: number;
  pendingReports: number;
  validatedReports: number;
  rejectedReports: number;
  totalWithdrawals: number;
  totalCitizenPaidTnd: number;
  totalStateCollectedTnd: number;
  lastResetAt: string | null;
}

export interface BootstrapResponse {
  authenticated: boolean;
  environment: 'production' | 'development';
  user: CitizenUser | null;
  balanceTnd: number;
  reports: CitizenReport[];
  withdrawals: WithdrawalRecord[];
  stats: ServerStats;
}

export interface AdminStatusResponse {
  envPasscodeConfigured: boolean;
  needsInitialClaim: boolean;
  stats: ServerStats;
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  try {
    const res = await fetch(url, {
      ...options,
      headers,
      signal: controller.signal,
    });
    const text = await res.text();
    const data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!res.ok) {
      throw new ApiError(
        typeof data.error === 'string'
          ? data.error
          : `Erreur serveur (${res.status}).`,
        res.status,
        typeof data.code === 'string' ? data.code : 'HTTP_ERROR'
      );
    }
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Délai réseau dépassé. Vérifiez votre connexion.', 408, 'TIMEOUT');
    }
    throw new ApiError(
      'Connexion au serveur Signali impossible. Vérifiez votre réseau.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export const signaliApi = {
  bootstrap(citizenToken: string | null): Promise<BootstrapResponse> {
    return requestJson<BootstrapResponse>('/api/bootstrap', { method: 'GET' }, citizenToken);
  },

  requestOtp(cin: string, phone: string): Promise<{
    sent: boolean;
    expiresInSeconds: number;
    sandboxOtpPreview?: string;
  }> {
    return requestJson('/api/auth/request-otp', {
      method: 'POST',
      body: JSON.stringify({ cin, phone }),
    });
  },

  verifyKyc(params: {
    cin: string;
    phone: string;
    otp: string;
    payoutChannel: PayoutChannel;
    payoutDestination: string;
    fullName?: string;
    password?: string;
  }): Promise<{
    token: string;
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }> {
    return requestJson('/api/auth/verify-kyc', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  checkSignupAvailability(params: {
    cin: string;
    phone: string;
    password: string;
  }): Promise<{ available: boolean }> {
    return requestJson('/api/auth/signup/check', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  extractCinOcr(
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
    const form = new FormData();
    form.append('recto', rectoBlob, 'cin-recto.jpg');
    form.append('verso', versoBlob, 'cin-verso.jpg');
    return requestJson('/api/auth/cin-ocr', {
      method: 'POST',
      body: form,
    });
  },

  verifyFirebaseKyc(params: {
    idToken: string;
    cin: string;
    payoutChannel: PayoutChannel;
    payoutDestination: string;
    fullName?: string;
    firstName?: string;
    lastName?: string;
    birthDate?: string;
    birthPlace?: string;
    address?: string;
    cinRectoBlob?: Blob;
    cinVersoBlob?: Blob;
    password?: string;
    mode?: 'signup' | 'update';
  }): Promise<{
    token: string;
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }> {
    if (params.cinRectoBlob && params.cinVersoBlob) {
      const form = new FormData();
      form.append('idToken', params.idToken);
      form.append('cin', params.cin);
      form.append('payoutChannel', params.payoutChannel);
      form.append('payoutDestination', params.payoutDestination);
      if (params.fullName) form.append('fullName', params.fullName);
      if (params.firstName !== undefined) form.append('firstName', params.firstName);
      if (params.lastName !== undefined) form.append('lastName', params.lastName);
      if (params.birthDate !== undefined) form.append('birthDate', params.birthDate);
      if (params.birthPlace !== undefined) form.append('birthPlace', params.birthPlace);
      if (params.address !== undefined) form.append('address', params.address);
      if (params.password) form.append('password', params.password);
      if (params.mode) form.append('mode', params.mode);
      form.append('cinRecto', params.cinRectoBlob, 'cin-recto.jpg');
      form.append('cinVerso', params.cinVersoBlob, 'cin-verso.jpg');

      return requestJson('/api/auth/firebase-kyc', {
        method: 'POST',
        body: form,
      });
    }

    const { cinRectoBlob: _r, cinVersoBlob: _v, ...jsonPayload } = params;
    return requestJson('/api/auth/firebase-kyc', {
      method: 'POST',
      body: JSON.stringify(jsonPayload),
    });
  },

  loginCitizen(params: { identifier: string; password: string }): Promise<{
    token: string;
    user: CitizenUser;
    balanceTnd: number;
    reports: CitizenReport[];
    withdrawals: WithdrawalRecord[];
  }> {
    return requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  submitReportMultipart(
    citizenToken: string,
    params: {
      category: InfractionCategory;
      subCategory: string;
      location: string;
      gpsCoords: string;
      timestamp: string;
      licensePlate?: string;
      evidenceBlob: Blob;
    }
  ): Promise<{ report: CitizenReport }> {
    const form = new FormData();
    form.append('category', params.category);
    form.append('subCategory', params.subCategory);
    form.append('location', params.location);
    form.append('gpsCoords', params.gpsCoords);
    form.append('timestamp', params.timestamp);
    if (params.licensePlate) {
      form.append('licensePlate', params.licensePlate);
    }
    form.append('evidence', params.evidenceBlob, 'capture.jpg');

    return requestJson(
      '/api/reports',
      {
        method: 'POST',
        body: form,
      },
      citizenToken
    );
  },

  requestWithdrawal(
    citizenToken: string,
    params: { amountTnd: number; channel: PayoutChannel; destination: string }
  ): Promise<{ newBalanceTnd: number; record: WithdrawalRecord }> {
    return requestJson(
      '/api/wallet/withdraw',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
      citizenToken
    );
  },

  getAdminStatus(): Promise<AdminStatusResponse> {
    return requestJson('/api/admin/status', { method: 'GET' });
  },

  bootstrapClaimAdmin(email: string, password: string): Promise<{
    token: string;
    admin: { id: string; email: string; role: string };
  }> {
    return requestJson('/api/admin/bootstrap-claim', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  loginAdmin(email: string, password: string): Promise<{
    token: string;
    admin: { id: string; email: string; role: string };
  }> {
    return requestJson('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  getAuthorityReports(adminToken: string): Promise<{
    reports: Array<CitizenReport & { citizenId?: string }>;
    citizenSummaries: Record<string, { id: string; cinLast4: string; trustScore: number }>;
    stats: ServerStats;
  }> {
    return requestJson('/api/authority/reports', { method: 'GET' }, adminToken);
  },

  validateAuthorityReport(
    adminToken: string,
    reportId: string,
    approvedFineTnd: number
  ): Promise<{
    updatedReport: CitizenReport;
    citizenCreditTnd: number;
    stats: ServerStats;
  }> {
    return requestJson(
      `/api/authority/reports/${encodeURIComponent(reportId)}/validate`,
      {
        method: 'POST',
        body: JSON.stringify({ approvedFineTnd }),
      },
      adminToken
    );
  },

  rejectAuthorityReport(
    adminToken: string,
    reportId: string,
    reason: string
  ): Promise<{
    updatedReport: CitizenReport;
    stats: ServerStats;
  }> {
    return requestJson(
      `/api/authority/reports/${encodeURIComponent(reportId)}/reject`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
      adminToken
    );
  },

  resetTestData(adminToken: string): Promise<{
    ok: boolean;
    message: string;
    clearedReports: number;
    clearedUsers: number;
    clearedWithdrawals: number;
    clearedMediaFiles: number;
    stats: ServerStats;
  }> {
    return requestJson(
      '/api/admin/reset-test-data',
      { method: 'POST' },
      adminToken
    );
  },
};
