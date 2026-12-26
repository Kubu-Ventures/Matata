import { fetchWithAuthRetry } from './api';

const QUEUE_KEY = 'matata_offline_queue';

export interface OfflineReport {
  localId: string;
  submittedAt: string;
  synced: boolean;
  serverId?: string;
  /** Set when the server has actively rejected this report (4xx/5xx with a
   *  parsed body), as opposed to a network failure that just means "not
   *  online yet". Surfaced so a permanently-invalid queued report doesn't
   *  retry forever in total silence. */
  lastError?: string;
  fields: {
    crisis_type: string;
    infrastructure_type: string;
    damage_severity: string;
    landmark_description?: string;
    lat?: number;
    lng?: number;
    gps_accuracy_m?: number;
    confirmed_building_id?: string;
    building_not_on_map?: boolean;
    electricity_status?: string;
    health_services_status?: string;
    medical_help_needed?: string;
    most_pressing_needs?: string;
    debris_clearing_needed?: boolean;
    offline_queued_at: string;
  };
  photoDataUrl?: string;
}

function loadQueue(): OfflineReport[] {
  if (typeof window === 'undefined') return [];
  try {
    return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
}

function saveQueue(queue: OfflineReport[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export function addToQueue(report: Omit<OfflineReport, 'localId' | 'submittedAt' | 'synced'>): string {
  const queue = loadQueue();
  const localId = `offline_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  queue.push({ ...report, localId, submittedAt: new Date().toISOString(), synced: false });
  saveQueue(queue);
  return localId;
}

export function getPendingCount(): number {
  return loadQueue().filter(r => !r.synced).length;
}

export function getPendingReports(): OfflineReport[] {
  return loadQueue().filter(r => !r.synced);
}

/** Pending reports the server has actively rejected at least once. */
export function getFailedReports(): OfflineReport[] {
  return loadQueue().filter(r => !r.synced && r.lastError);
}

/**
 * Drops a sent report from the queue. Nothing reads a synced entry, and
 * keeping it would leave the reporter's location and photo on the phone
 * after the privacy policy says they are gone. The caller still holds the
 * report in memory for the photo upload that follows.
 */
export function markSynced(localId: string) {
  saveQueue(loadQueue().filter(r => r.localId !== localId));
}

export function markSyncFailed(localId: string, message: string) {
  const queue = loadQueue().map(r => r.localId === localId ? { ...r, lastError: message } : r);
  saveQueue(queue);
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, data] = dataUrl.split(',');
  const mime = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bytes = atob(data);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

let isSyncing = false;

/** Returns how many queued reports were successfully synced this run. */
export async function syncQueue(): Promise<number> {
  if (isSyncing) return 0;
  const pending = getPendingReports();
  if (pending.length === 0) return 0;

  isSyncing = true;
  try {
    return await syncPendingReports(pending);
  } finally {
    isSyncing = false;
  }
}

async function syncPendingReports(pending: OfflineReport[]): Promise<number> {
  let syncedCount = 0;
  for (const report of pending) {
    try {
      const fd = new FormData();
      fd.append('metadata', JSON.stringify(report.fields));

      // fetchWithAuthRetry (shared with every online API call) mints a
      // fresh session on a 401 before retrying once. A raw fetch() here
      // would silently and permanently fail once the stored access token
      // expires (60 min) -- easily outlived by an offline stretch -- since
      // there'd be nothing to refresh it and every retry would 401 forever.
      const res = await fetchWithAuthRetry('/reports', { method: 'POST', body: fd });
      // The session couldn't be renewed just now (e.g. the signal dropped
      // mid-way). Nothing is wrong with the report; try again next time.
      if (res.status === 401) continue;
      if (!res.ok) {
        // The server actively rejected this (bad data, moderation, rate
        // limit, ...) rather than the request failing to reach it at all --
        // record why so a permanently-invalid report doesn't just retry in
        // silence forever with no way for anyone to tell what's wrong.
        const body = await res.json().catch(() => null);
        markSyncFailed(report.localId, (body && body.error) || `HTTP ${res.status}`);
        continue;
      }

      const data = await res.json();
      const serverId: string = data.id;
      markSynced(report.localId);
      syncedCount++;

      if (report.photoDataUrl && serverId) {
        try {
          const blob = dataUrlToBlob(report.photoDataUrl);
          const photoFd = new FormData();
          photoFd.append('photo', blob, 'photo.jpg');
          await fetchWithAuthRetry(`/reports/${serverId}/photo`, { method: 'PATCH', body: photoFd });
        } catch {
          // Photo upload failure is non-critical
        }
      }
    } catch {
      // Network failure — will retry next time
    }
  }
  return syncedCount;
}
