import type {
  NearbyReport,
  Report,
  AnalystReportDetail,
  PaginatedReports,
  PaginatedOwnReports,
  ReportSubmitMetadata,
  ReportListParams,
  ConfirmMergeResponse,
  RejectMergeResponse,
  MergeResponse,
  AIAccuracyResponse,
  StatsSummaryResponse,
  HeatmapFeatureCollection,
  DamagedBuildingCollection,
  BuildingMatchResponse,
  ExportFormat,
  ExportJobResponse,
  ExportJobStatusResponse,
  AdminAccount,
  FieldReporterSummaryItem,
  HealthFacility,
} from './types';
import { getRefreshToken, getRole, getToken, markSignInEnded, roleFromToken, saveAuth } from './auth';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://157.173.121.74:8000/api/v1';

function getLocale(): string {
  if (typeof window === 'undefined') return 'en';
  return localStorage.getItem('matata_lang') || 'en';
}

// ---------------------------------------------------------------------------
// Low-level fetch helpers
// ---------------------------------------------------------------------------

/** Build headers and issue one fetch, no retry/recovery logic here. */
function rawFetch(path: string, options: RequestInit = {}): Promise<globalThis.Response> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
    'Accept-Language': getLocale(),
    ...(options.headers as Record<string, string> || {}),
  };
  return fetch(`${BASE_URL}${path}`, { ...options, headers });
}

/**
 * One recovery at a time. Refresh tokens are single-use, so if two requests
 * hit a 401 together and both tried to refresh, the second would be refused
 * and the person would be signed out. Requests in this tab share one promise;
 * other tabs wait on a Web Lock where the browser has it.
 */
const RECOVERY_TIMEOUT_MS = 30_000;
let recovering: Promise<boolean> | null = null;

function recoverSession(rejectedToken: string | null): Promise<boolean> {
  recovering ??= withSessionLock(() => doRecoverSession(rejectedToken)).finally(() => {
    recovering = null;
  });
  return recovering;
}

/** Everything waits on recovery, so a stalled connection must not hang it. */
function recoveryTimeout(): AbortSignal | undefined {
  return AbortSignal.timeout?.(RECOVERY_TIMEOUT_MS);
}

async function withSessionLock(run: () => Promise<boolean>): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.locks) return run();
  return await navigator.locks.request('matata_session', run);
}

/**
 * Recover from an expired session. A signed-in person gets a refresh-token
 * rotation; an anonymous reporter gets a new anonymous session. Returns true
 * if there is a new token and the caller should retry its request once.
 *
 * Only the server refusing the refresh token (401) ends a sign-in. A dropped
 * connection or a server error keeps it, so the next request can try again.
 */
async function doRecoverSession(rejectedToken: string | null): Promise<boolean> {
  // Another request or tab already replaced the token while we waited.
  if (getToken() && getToken() !== rejectedToken) return true;

  const refresh = getRefreshToken();
  if (refresh) {
    let res: globalThis.Response;
    try {
      res = await rawFetch('/auth/refresh', {
        method: 'POST',
        body: JSON.stringify({ refresh_token: refresh }),
        signal: recoveryTimeout(),
      });
      if (res.ok) {
        const data = (await res.json()) as { token: string; refresh_token: string };
        // Signed out (or in as someone else) meanwhile: don't bring this session back.
        if (getRefreshToken() !== refresh) return Boolean(getToken());
        const role = roleFromToken(data.token) ?? getRole() ?? 'reporter';
        saveAuth(data.token, role, data.refresh_token);
        return true;
      }
    } catch {
      return false;
    }
    if (getRefreshToken() !== refresh) return Boolean(getToken());
    if (res.status !== 401) return false;
  }

  // Anonymous, or the sign-in is really over. Carry on anonymously so a
  // report can still be sent, and let the app say the sign-in ended.
  try {
    const res = await rawFetch('/auth/anonymous', { method: 'POST', signal: recoveryTimeout() });
    if (!res.ok) return false;
    const data = (await res.json()) as { session_token: string };
    saveAuth(data.session_token, 'anonymous_reporter');
    if (refresh) markSignInEnded();
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetch with automatic session recovery on 401. Used by every API call,
 * including raw-blob downloads that don't go through request()/JSON parsing.
 * Auth endpoints themselves are excluded to avoid recursion.
 */
export async function fetchWithAuthRetry(path: string, options: RequestInit = {}): Promise<globalThis.Response> {
  const token = getToken();
  let res = await rawFetch(path, options);

  const isAuthEndpoint = path.startsWith('/auth/');
  if (res.status === 401 && !isAuthEndpoint) {
    const recovered = await recoverSession(token);
    if (recovered) {
      res = await rawFetch(path, options);
    }
  }

  return res;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetchWithAuthRetry(path, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw { status: res.status, message: err.error || res.statusText };
  }
  return res.json();
}

/** For replies that aren't JSON (photo bytes, 204). Throws like request(). */
async function fetchOk(path: string, options?: RequestInit): Promise<globalThis.Response> {
  const res = await fetchWithAuthRetry(path, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw { status: res.status, message: err.error || res.statusText };
  }
  return res;
}

export const authApi = {
  anonymous: () => request<{ session_token: string }>('/auth/anonymous', { method: 'POST' }),
  /**
   * Exchange the tokens from a completed Privy email OTP login for our own
   * session. `identity_token` carries the verified email (Privy access tokens
   * don't) and is what lets a provisioned analyst resolve to their role — send
   * it whenever Privy gives us one.
   */
  verifyPrivy: (privy_token: string, identity_token?: string | null) =>
    request<{ token: string; refresh_token: string; role: string }>('/auth/privy/verify', {
      method: 'POST',
      body: JSON.stringify({ privy_token, identity_token: identity_token ?? undefined }),
    }),
  refresh: (refresh_token: string) => request<{ token: string; refresh_token: string }>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refresh_token }) }),
  logout: () => request<{ message: string }>('/auth/logout', { method: 'DELETE' }),
};

export const reportsApi = {
  nearby: (lat: number, lng: number, radius_m = 30) =>
    request<NearbyReport[]>(`/reports/nearby?lat=${lat}&lng=${lng}&radius_m=${radius_m}`),
  submit: (metadata: ReportSubmitMetadata, photo?: File | Blob | null) => {
    const fd = new FormData();
    fd.append('metadata', JSON.stringify(metadata));
    if (photo) fd.append('photo', photo, photo instanceof File ? photo.name : 'photo.jpg');
    return request<{ id: string; status: string; building_id: string | null }>('/reports', { method: 'POST', body: fd });
  },
  get: (id: string) => request<Report>(`/reports/${id}`),
  uploadPhoto: (id: string, formData: FormData) =>
    request<{ id: string; photo_url: string; status: string }>(`/reports/${id}/photo`, { method: 'PATCH', body: formData }),
  /** The reporter's own photo; 404 until faces and ID documents are hidden. */
  getPhotoBlob: async (id: string): Promise<Blob> => (await fetchOk(`/reports/${id}/photo`)).blob(),
  /** 409 once an analyst has reviewed the report. */
  removePhoto: async (id: string): Promise<void> => {
    await fetchOk(`/reports/${id}/photo`, { method: 'DELETE' });
  },
  /** Answer an analyst's request for more information. 409 if nothing is open. */
  addInfo: (id: string, text: string) =>
    request<Report>(`/reports/${id}/additional-info`, { method: 'POST', body: JSON.stringify({ text }) }),
  /** List the caller's own submitted reports, newest first. */
  list: (page = 1, limit = 20) =>
    request<PaginatedOwnReports>(`/reports?page=${page}&limit=${limit}`),
};

/** Serialise query parameters into a query string, dropping empty values. */
function toQueryString<T extends object>(
  params: { [Key in keyof T]: string | number | boolean | null | undefined },
): string {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === '' || value === null) return;
    qs.set(key, String(value));
  });
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const analystApi = {
  listReports: (params: ReportListParams = {}) =>
    request<PaginatedReports>(`/analyst/reports${toQueryString(params)}`),
  /** The backend returns notes as `analyst_notes`; expose them as `notes`. */
  getReport: (id: string) =>
    request<AnalystReportDetail & { analyst_notes?: AnalystReportDetail['notes'] }>(`/analyst/reports/${id}`).then(
      r => ({ ...r, notes: r.notes ?? r.analyst_notes ?? [] }),
    ),
  /** Footprints of every building with a live report, coloured by worst severity. */
  damagedBuildings: () => request<DamagedBuildingCollection>('/analyst/damaged-buildings'),
  /**
   * `photo_url` on the report detail is an object storage key, not a
   * fetchable URL, and this endpoint requires the same Authorization header
   * as every other call — so it can't be used directly as an <img src>.
   * Fetch the bytes here and hand the caller a Blob to wrap in
   * URL.createObjectURL() instead.
   */
  getReportPhotoBlob: async (id: string): Promise<Blob> =>
    (await fetchOk(`/analyst/reports/${id}/photo`)).blob(),
  updateStatus: (id: string, status: string, reason?: string, notes?: string) =>
    request<Report>(`/analyst/reports/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, reason_code: reason, notes }),
    }),
  addNote: (id: string, content: string) =>
    request<{ id: string; body: string; created_at: string }>(`/analyst/reports/${id}/notes`, { method: 'POST', body: JSON.stringify({ body: content }) }),
  overrideSeverity: (id: string, severity: string) =>
    request<Report>(`/analyst/reports/${id}/severity-override`, { method: 'POST', body: JSON.stringify({ analyst_severity_override: severity }) }),
  mergeReports: (primary_id: string, duplicate_id: string) =>
    request<MergeResponse>(`/analyst/reports/merge`, { method: 'POST', body: JSON.stringify({ primary_id, duplicate_ids: [duplicate_id] }) }),

  // Feature 2, pending duplicate-merge review
  confirmMerge: (id: string) =>
    request<ConfirmMergeResponse>(`/analyst/reports/${id}/confirm-merge`, { method: 'POST' }),
  rejectMerge: (id: string) =>
    request<RejectMergeResponse>(`/analyst/reports/${id}/reject-merge`, { method: 'POST' }),

  /** Ask the reporter for more detail; shown to them in My reports. */
  requestInfo: (id: string, message: string) =>
    request<{ id: string; info_request_message: string; info_requested_at: string }>(
      `/analyst/reports/${id}/request-info`,
      { method: 'POST', body: JSON.stringify({ message }) },
    ),
  /** Report counts per field reporter code, for paying pilot reporters. */
  fieldReporterSummary: (params: { date_from?: string; date_to?: string } = {}) =>
    request<{ date_from: string | null; date_to: string | null; items: FieldReporterSummaryItem[] }>(
      `/analyst/field-reporters/summary${toQueryString(params)}`,
    ),
  /** Same summary as a CSV file. */
  fieldReporterSummaryCsv: async (params: { date_from?: string; date_to?: string } = {}): Promise<Blob> => {
    const res = await fetchWithAuthRetry(
      `/analyst/field-reporters/summary${toQueryString({ ...params, format: 'csv' })}`,
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw { status: res.status, message: err.error || res.statusText };
    }
    return res.blob();
  },

  // Feature 3, AI accuracy / active-learning calibration
  getAIAccuracy: () => request<AIAccuracyResponse>('/analyst/ai-accuracy'),
};

export const gisApi = {
  /** Best footprint match for a GPS fix, plus up to three nearby candidates. */
  matchBuilding: (lat: number, lng: number, accuracy_m?: number | null) =>
    request<BuildingMatchResponse>(`/gis/building/match${toQueryString({ lat, lng, accuracy_m })}`),
  /** Every health facility as compact rows, saved on the phone for offline use. */
  allHealthFacilities: () =>
    request<{ fields: string[]; items: [string | null, string, number, number, string | null][]; attribution: string }>(
      '/gis/health-facilities/all',
    ),
  /** Building footprints in a small box (at most ~1.1 km a side), saved for offline use. */
  buildingsInBox: (min_lat: number, min_lng: number, max_lat: number, max_lng: number) =>
    request<{ fields: string[]; items: [string, string, string][]; truncated: boolean }>(
      `/gis/buildings${toQueryString({ min_lat, min_lng, max_lat, max_lng })}`,
    ),
  /** Areas to save in advance: all active areas, plus the caller's home areas. */
  offlineAreas: () =>
    request<{
      areas: { id: string; name: string; kind: 'home' | 'risk'; bbox: [number, number, number, number] }[];
      home_area_ids: string[];
    }>('/gis/offline-areas'),
  /** Nearest hospitals, clinics and health centres (OpenStreetMap), nearest first. */
  nearbyHealthFacilities: (lat: number, lng: number, limit = 3) =>
    request<{ items: HealthFacility[]; attribution: string }>(
      `/gis/health-facilities/nearby${toQueryString({ lat, lng, limit })}`,
    ),
};

export const statsApi = {
  summary: () => request<StatsSummaryResponse>('/stats/summary'),
  heatmap: () => request<HeatmapFeatureCollection>('/stats/heatmap'),
};

export const exportApi = {
  geojson: (params: Record<string, string> = {}) =>
    request<unknown | ExportJobResponse>(`/export/geojson${toQueryString(params)}`),
  csv: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(params).toString();
    return `${BASE_URL}/export/csv${qs ? '?' + qs : ''}`;
  },
  jobStatus: (jobId: string) =>
    request<ExportJobStatusResponse>(`/export/jobs/${jobId}`),

  /**
   * Trigger an export for the given format + filters and resolve to a Blob
   * once ready, transparently follows the async job path (poll every 2s,
   * up to about 2 minutes) when the dataset exceeds the server's sync threshold.
   */
  async download(
    format: ExportFormat,
    params: Record<string, string> = {},
    onStatus?: (status: 'requesting' | 'processing' | 'downloading') => void,
  ): Promise<Blob> {
    onStatus?.('requesting');
    const res = await fetchWithAuthRetry(`/export/${format}${toQueryString(params)}`);
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw { status: res.status, message: err.error || res.statusText };
    }

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      // Async path, { job_id, status: "processing" }
      const { job_id } = (await res.json()) as ExportJobResponse;
      onStatus?.('processing');
      const startedAt = Date.now();
      const TIMEOUT_MS = 2 * 60 * 1000;
      const POLL_MS = 2000;

      while (Date.now() - startedAt < TIMEOUT_MS) {
        await new Promise(r => setTimeout(r, POLL_MS));
        const job = await exportApi.jobStatus(job_id);
        if (job.status === 'complete' && job.download_url) {
          onStatus?.('downloading');
          const fileRes = await fetch(job.download_url);
          if (!fileRes.ok) throw { status: fileRes.status, message: 'Download link expired or unavailable.' };
          return fileRes.blob();
        }
        if (job.status === 'failed') {
          throw { status: 500, message: 'Export job failed. Please try again with a narrower filter.' };
        }
      }
      throw { status: 408, message: 'Export is taking longer than expected, check back shortly.' };
    }

    // Synchronous path, file bytes returned directly.
    onStatus?.('downloading');
    return res.blob();
  },
};

export const adminApi = {
  provisionUser: (email: string, role: string, region_geojson?: string, label?: string) =>
    request<{ message: string; account: AdminAccount }>('/auth/analyst/register', {
      method: 'POST',
      body: JSON.stringify({
        email,
        role,
        region_geojson: region_geojson || undefined,
        label: label || undefined,
      }),
    }),
  listAccounts: () => request<AdminAccount[]>('/auth/analyst/accounts'),
  /**
   * Set or clear an account's operator-facing label. Never the email —
   * that's never stored — just a display name so admins can recognise
   * which hashed account is which.
   */
  updateAccountLabel: (id: string, label: string | null) =>
    request<AdminAccount>(`/auth/analyst/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ label }),
    }),
  /**
   * Limit an analyst or responder to an area (GeoJSON), or pass null to let
   * an analyst cover all areas. Takes effect the next time they sign in.
   */
  updateAccountArea: (id: string, region_geojson: string | null) =>
    request<AdminAccount>(`/auth/analyst/accounts/${id}/area`, {
      method: 'PUT',
      body: JSON.stringify({ region_geojson }),
    }),
  deactivateAccount: (id: string) =>
    request<{ message: string }>(`/auth/analyst/accounts/${id}`, { method: 'DELETE' }),
};
