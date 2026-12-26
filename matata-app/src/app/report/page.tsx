'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { authApi, gisApi, reportsApi } from '@/lib/api';
import { saveAuth, getToken } from '@/lib/auth';
import { addToQueue } from '@/lib/offline';
import { compressPhoto } from '@/lib/image';
import { PhotoPreview } from '@/components/PhotoPreview';
import {
  bearingArrow,
  nearestSavedFacilities,
  prefetchBuildingsAround,
  savedBuildingCandidates,
} from '@/lib/offlineData';
import { useLanguage } from '@/contexts/LanguageContext';
import { t } from '@/lib/i18n';
import { ReporterHeader } from '@/components/layout/ReporterHeader';
import QueuedConfirmation from '@/components/report/QueuedConfirmation';
import type { BuildingCandidate, CrisisType, InfrastructureType, DamageSeverity, ElectricityStatus, HealthFacility, MedicalHelpNeeded } from '@/lib/types';

// Leaflet touches `window` at import time; load the map in the browser only.
const BuildingPickerMap = dynamic(() => import('@/components/report/BuildingPickerMap'), {
  ssr: false,
  loading: () => <div className="w-full h-56 rounded-lg bg-[#F7F8FA] border border-[#EDEFF0]" />,
});

/** `building_choice` sentinels: "not sure", and "my building isn't on the map". */
const BUILDING_NONE = 'none';
const BUILDING_MISSING = 'missing';

const CRISIS_TYPES: CrisisType[] = ['flood', 'fire', 'earthquake', 'conflict', 'wildfire', 'other'];

type FormData = {
  lat: number | null;
  lng: number | null;
  gps_accuracy_m: number | null;
  /** Building id picked from the candidates, BUILDING_NONE, BUILDING_MISSING, or null (not answered). */
  building_choice: string | null;
  landmark_description: string;
  crisis_type: CrisisType | '';
  infrastructure_type: InfrastructureType | '';
  damage_severity: DamageSeverity | '';
  electricity_status: ElectricityStatus | '';
  medical_help_needed: MedicalHelpNeeded | '';
  most_pressing_needs: string;
  debris_clearing_needed: boolean | null;
};

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const DRAFT_KEY = 'matata_report_draft';

// Bump the version when the privacy policy changes in a way reporters must
// agree to again; an older stored value then no longer counts as consent.
const CONSENT_KEY = 'matata_consent';
const CONSENT_VERSION = '2026-10-16';

function loadConsent(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(CONSENT_KEY) === CONSENT_VERSION;
  } catch {
    return false;
  }
}

function saveConsent(agreed: boolean) {
  try {
    if (agreed) localStorage.setItem(CONSENT_KEY, CONSENT_VERSION);
    else localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* storage unavailable — consent then lasts for this visit only */
  }
}

function loadDraft(): { step: number; form: FormData } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveDraft(step: number, form: FormData) {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ step, form }));
  } catch {
    /* storage unavailable (private mode, quota) — draft resume is best-effort */
  }
}

function clearDraft() {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

const DEFAULT_FORM: FormData = {
  lat: null,
  lng: null,
  gps_accuracy_m: null,
  building_choice: null,
  landmark_description: '',
  crisis_type: '',
  infrastructure_type: '',
  damage_severity: '',
  electricity_status: '',
  medical_help_needed: '',
  most_pressing_needs: '',
  debris_clearing_needed: null,
};

/** The three health facilities nearest the report location, with the
 *  emergency numbers. Shown when someone needs medical help. */
function NearbyFacilities({
  locale,
  lat,
  lng,
  online,
}: {
  locale: Parameters<typeof t>[0];
  lat: number | null;
  lng: number | null;
  online: boolean;
}) {
  // Results are keyed by location, so a stale answer is never shown and no
  // state has to be reset when the location changes. Offline, or if the
  // request fails, the list saved on the phone is used instead.
  const key = lat !== null && lng !== null ? `${lat},${lng},${online}` : null;
  const [result, setResult] = useState<{
    key: string;
    items: (HealthFacility & { bearing_deg?: number })[] | null;
    attribution: string;
    saved: boolean;
  } | null>(null);

  useEffect(() => {
    if (key === null || lat === null || lng === null) return;
    let cancelled = false;
    const fromSaved = () =>
      nearestSavedFacilities(lat, lng, 3).then(saved => {
        if (cancelled) return;
        setResult(
          saved
            ? { key, items: saved.items, attribution: saved.attribution, saved: true }
            : { key, items: null, attribution: '', saved: true },
        );
      });
    if (!online) {
      fromSaved();
    } else {
      gisApi
        .nearbyHealthFacilities(lat, lng, 3)
        .then(res => {
          if (!cancelled) setResult({ key, items: res.items, attribution: res.attribution, saved: false });
        })
        .catch(() => fromSaved());
    }
    return () => {
      cancelled = true;
    };
  }, [key, lat, lng, online]);

  const current = result && result.key === key ? result : null;
  const loading = key !== null && current === null;
  const items = current?.items ?? null;
  const attribution = current?.attribution ?? '';
  const fromSavedList = current?.saved ?? false;

  const formatDistance = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

  return (
    <div className="mt-3 rounded-lg border border-[#EDEFF0] p-3 space-y-2">
      {lat !== null && (
        <>
          <p className="text-sm font-medium text-[#232E3D]">{t(locale, 'report.facilities_title')}</p>
          {loading ? (
            <p className="text-xs text-[#55606E]">{t(locale, 'report.facilities_loading')}</p>
          ) : items && items.length > 0 ? (
            <ul className="space-y-2">
              {items.map(f => (
                <li key={`${f.lat},${f.lng}`} className="flex items-start justify-between gap-3 text-sm">
                  <div>
                    <div className="font-medium text-[#232E3D]">
                      {f.name || t(locale, 'facility.unnamed')}
                    </div>
                    <div className="text-xs text-[#55606E]">
                      {t(locale, `facility.${f.facility_type}` as Parameters<typeof t>[1])} · {formatDistance(f.distance_m)}
                      {f.phone && (
                        <>
                          {' · '}
                          <a href={`tel:${f.phone.replace(/\s+/g, '')}`} className="text-[#006EB5] hover:underline">
                            {f.phone}
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                  {online ? (
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${f.lat},${f.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 text-xs font-medium text-[#006EB5] hover:underline"
                    >
                      {t(locale, 'report.facilities_directions')}
                    </a>
                  ) : f.bearing_deg !== undefined ? (
                    <span className="shrink-0 text-lg leading-none text-[#006EB5]" aria-hidden="true">
                      {bearingArrow(f.bearing_deg)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : items ? (
            <p className="text-xs text-[#55606E]">{t(locale, 'report.facilities_none')}</p>
          ) : null}
          {fromSavedList && items && items.length > 0 && (
            <p className="text-xs text-[#55606E]">{t(locale, 'report.facilities_offline')}</p>
          )}
          {attribution && items && items.length > 0 && (
            <p className="text-[10px] text-[#55606E]">{attribution}</p>
          )}
        </>
      )}
      <p className="text-xs text-[#232E3D]">{t(locale, 'report.facilities_safety')}</p>
    </div>
  );
}

export default function ReportPage() {
  const router = useRouter();
  const { locale } = useLanguage();
  // Android/Chrome can silently reload a backgrounded PWA to reclaim memory
  // (e.g. while the native camera app is in the foreground for photo
  // capture), wiping all component state. Seed from a sessionStorage draft
  // so the user resumes near where they left off instead of at step one.
  const [step, setStep] = useState(() => loadDraft()?.step ?? 0);
  const [isOnline, setIsOnline] = useState(true);
  const [form, setForm] = useState<FormData>(() => ({ ...DEFAULT_FORM, ...loadDraft()?.form }));
  const [photo, setPhoto] = useState<File | null>(null);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  // Seeded like the draft above: the checkbox only renders on the last step.
  const [consented, setConsented] = useState(loadConsent);
  const [showCamera, setShowCamera] = useState(false);
  // Nearby building footprints for the picker; refetched whenever the fix
  // changes, so they're not kept in the draft.
  const [candidateResult, setCandidateResult] = useState<{
    fixKey: string;
    candidates: BuildingCandidate[];
    failed: boolean;
    /** 'saved' = matched on the phone from saved outlines (offline);
     *  'none' = offline and nothing saved for this spot. */
    source: 'server' | 'saved' | 'none';
  } | null>(null);
  // Rendered inline instead of via router.push once a report is queued
  // offline: a route change needs a network fetch for the destination
  // page's data, which is exactly what isn't available yet -- that's how
  // reporters ended up stuck on the PWA's static offline fallback page
  // (with no way back except a manual refresh) right after submitting.
  const [queuedRef, setQueuedRef] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureButtonRef = useRef<HTMLButtonElement>(null);

  const STEPS = [
    t(locale, 'report.step_location'),
    t(locale, 'report.step_crisis'),
    t(locale, 'report.step_details'),
    t(locale, 'report.step_review'),
  ];

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!getToken()) {
      authApi.anonymous().then(d => saveAuth(d.session_token, 'anonymous_reporter')).catch(() => {});
    }
  }, []);

  // The home page links here as /report?type=fire; start with that picked.
  useEffect(() => {
    const type = new URLSearchParams(window.location.search).get('type');
    if (type && CRISIS_TYPES.includes(type as CrisisType)) {
      // The URL can only be read once the page has mounted.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm(prev => ({ ...prev, crisis_type: type as CrisisType }));
    }
  }, []);

  useEffect(() => {
    saveDraft(step, form);
  }, [step, form]);

  // Fetch the buildings near the GPS fix so the reporter can confirm which
  // one is damaged. Phone GPS is often off by more than the gap between
  // buildings, so the nearest footprint alone is frequently the wrong one.
  // The result is tagged with the fix it belongs to, so "loading" is simply
  // "no result for the current fix yet" rather than state set in the effect.
  const { lat, lng, gps_accuracy_m } = form;
  const fixKey = lat !== null && lng !== null ? `${lat},${lng},${gps_accuracy_m}` : null;
  useEffect(() => {
    if (lat === null || lng === null) return;
    const key = `${lat},${lng},${gps_accuracy_m}`;
    let cancelled = false;

    // Offline, or the network failed: match against the outlines saved on
    // the phone, using the same rules as the server.
    const fromSaved = (failedOnline: boolean) =>
      savedBuildingCandidates(lat, lng, gps_accuracy_m).then(saved => {
        if (cancelled) return;
        if (saved) setCandidateResult({ fixKey: key, candidates: saved, failed: false, source: 'saved' });
        else setCandidateResult({ fixKey: key, candidates: [], failed: failedOnline, source: 'none' });
      });

    if (!isOnline) {
      fromSaved(false);
    } else {
      gisApi
        .matchBuilding(lat, lng, gps_accuracy_m)
        .then(res => {
          if (!cancelled)
            setCandidateResult({ fixKey: key, candidates: res.candidates ?? [], failed: false, source: 'server' });
        })
        .catch(() => fromSaved(true));
      // Save the outlines around this spot for next time the network drops.
      prefetchBuildingsAround(lat, lng).catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [lat, lng, gps_accuracy_m, isOnline]);
  const currentResult = candidateResult && candidateResult.fixKey === fixKey ? candidateResult : null;
  const candidates = currentResult?.candidates ?? [];
  const candidatesState: 'loading' | 'ready' | 'error' | 'unavailable' = !currentResult
    ? 'loading'
    : currentResult.source === 'none' && !currentResult.failed
      ? 'unavailable'
      : currentResult.failed
        ? 'error'
        : 'ready';
  const candidatesFromSaved = currentResult?.source === 'saved';

  // Stop the camera stream on unmount so the light/hardware indicator
  // doesn't stay on if the reporter navigates away mid-capture.
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach(t => t.stop());
    };
  }, []);

  useEffect(() => {
    if (showCamera && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
    // Move focus into the dialog so keyboard/D-pad-only devices (no touch
    // screen) land straight on the shutter button instead of leaving focus
    // stuck on the now-hidden "Take Photo" trigger behind the overlay.
    if (showCamera) captureButtonRef.current?.focus();
  }, [showCamera]);

  function setField<K extends keyof FormData>(key: K, val: FormData[K]) {
    setForm(prev => ({ ...prev, [key]: val }));
  }

  async function handlePhotoSelected(file: File | null) {
    if (!file) {
      setPhoto(null);
      return;
    }
    setCompressingPhoto(true);
    try {
      setPhoto(await compressPhoto(file));
    } finally {
      setCompressingPhoto(false);
    }
  }

  function handlePhotoInput(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Cleared so the same photo can be picked again after removing it.
    e.target.value = '';
    // No file means the picker was cancelled: keep the current photo.
    if (file) handlePhotoSelected(file);
  }

  async function openCamera() {
    // Launching the OS camera app via <input capture> backgrounds this
    // installed PWA; on some Android/Chrome versions the callback that's
    // supposed to deliver the captured photo back to the page silently
    // never fires when the app is reclaimed in the background (no error,
    // the change event just never arrives). An in-page getUserMedia
    // preview never leaves the page, so there's no handoff to lose.
    // Fall back to the OS picker if the camera stream can't be opened
    // (unsupported browser, permission denied, no camera) -- feature
    // phones and older browsers generally don't implement getUserMedia at
    // all, so check for it up front rather than relying on a throw.
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1600 }, height: { ideal: 1600 } },
        audio: false,
      });
      streamRef.current = stream;
      setShowCamera(true);
    } catch {
      cameraRef.current?.click();
    }
  }

  function closeCamera() {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    setShowCamera(false);
  }

  async function capturePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) {
      closeCamera();
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    const blob = ctx
      ? await new Promise<Blob | null>(resolve => {
          ctx.drawImage(video, 0, 0);
          canvas.toBlob(resolve, 'image/jpeg', 0.85);
        })
      : null;
    closeCamera();
    if (blob) await handlePhotoSelected(new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' }));
  }

  function locationErrorKey(code: number): Parameters<typeof t>[1] {
    // GeolocationPositionError codes: 1 PERMISSION_DENIED, 2
    // POSITION_UNAVAILABLE, 3 TIMEOUT. Each has a different real cause and
    // fix, so a single generic message left people stuck with no idea
    // whether to check a permission prompt, a device setting, or just wait
    // longer -- collapsing them was effectively an accessibility bug.
    if (code === 1) return 'report.location_error_denied';
    if (code === 2) return 'report.location_error_unavailable';
    return 'report.location_error_timeout';
  }

  function getLocation() {
    setLocating(true);
    setLocError('');

    // Without connectivity there's no assisted-GPS data (ephemeris) to
    // speed up a fix, so a cold GPS lock can genuinely take up to a
    // minute, especially indoors or under cloud cover -- not a bug, just
    // physics. watchPosition (vs. one blocking getCurrentPosition call)
    // resolves as soon as ANY fix arrives rather than forcing a wait for
    // a fixed timeout, and we hold the window open long enough for a
    // real cold start instead of giving up after 10-20s.
    let watchId: number | undefined;
    let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;

    const finish = (cb: () => void) => {
      if (settled) return;
      settled = true;
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
      if (giveUpTimer !== undefined) clearTimeout(giveUpTimer);
      cb();
    };

    watchId = navigator.geolocation.watchPosition(
      pos => finish(() => {
        setForm(prev => ({
          ...prev,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          gps_accuracy_m: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
          // A new fix means a new set of candidates; drop the old pick.
          building_choice: null,
        }));
        setLocating(false);
      }),
      err => finish(() => {
        setLocError(t(locale, locationErrorKey(err.code)));
        setLocating(false);
      }),
      { enableHighAccuracy: true, maximumAge: 60000, timeout: 45000 }
    );

    giveUpTimer = setTimeout(() => finish(() => {
      setLocError(t(locale, 'report.location_error_timeout'));
      setLocating(false);
    }), 45000);
  }

  function canProceed() {
    if (step === 0) return form.lat !== null || form.landmark_description.trim().length > 0;
    if (step === 1) return form.crisis_type !== '' && form.infrastructure_type !== '';
    if (step === 2) return form.damage_severity !== '';
    return true;
  }

  async function handleSubmit() {
    if (!consented) return;
    setSubmitting(true);
    setSubmitError('');

    const fields = {
      crisis_type: form.crisis_type as CrisisType,
      infrastructure_type: form.infrastructure_type as InfrastructureType,
      damage_severity: form.damage_severity as DamageSeverity,
      offline_queued_at: new Date().toISOString(),
      ...(form.lat !== null ? { lat: form.lat, lng: form.lng! } : {}),
      ...(form.lat !== null && form.gps_accuracy_m !== null ? { gps_accuracy_m: form.gps_accuracy_m } : {}),
      ...(form.lat !== null &&
      form.building_choice &&
      form.building_choice !== BUILDING_NONE &&
      form.building_choice !== BUILDING_MISSING
        ? { confirmed_building_id: form.building_choice }
        : {}),
      // Tells the backend not to snap the report to a neighbouring building;
      // these reports become a "possible mapping gap" layer for OSM mappers.
      ...(form.lat !== null && form.building_choice === BUILDING_MISSING ? { building_not_on_map: true } : {}),
      ...(form.landmark_description ? { landmark_description: form.landmark_description } : {}),
      ...(form.electricity_status ? { electricity_status: form.electricity_status } : {}),
      ...(form.medical_help_needed ? { medical_help_needed: form.medical_help_needed } : {}),
      ...(form.most_pressing_needs ? { most_pressing_needs: form.most_pressing_needs } : {}),
      ...(form.debris_clearing_needed !== null ? { debris_clearing_needed: form.debris_clearing_needed } : {}),
    };

    if (!isOnline) {
      let photoDataUrl: string | undefined;
      if (photo && photo.size < 5 * 1024 * 1024) {
        try { photoDataUrl = await readFileAsDataUrl(photo); } catch { /* skip */ }
      }
      const localId = addToQueue({ fields, ...(photoDataUrl ? { photoDataUrl } : {}) });
      clearDraft();
      setSubmitting(false);
      setQueuedRef(localId);
      return;
    }

    try {
      const result = await reportsApi.submit(fields, photo);
      clearDraft();
      router.push(`/report/${result.id}?submitted=1`);
    } catch (err: unknown) {
      const apiErr = err as { status?: number };
      if (apiErr.status === 429) {
        setSubmitError(t(locale, 'report.error_rate_limit'));
      } else if (apiErr.status === 422) {
        setSubmitError(t(locale, 'report.error_photo'));
      } else {
        setSubmitError(t(locale, 'report.error_generic'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function extraBuildingChoice(value: string, labelKey: Parameters<typeof t>[1]) {
    const selected = form.building_choice === value;
    return (
      <button
        key={value}
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => setField('building_choice', value)}
        className={`w-full py-3 px-4 rounded-lg border-2 text-left text-sm font-medium transition-colors ${
          selected
            ? 'border-[#006EB5] bg-[#B5D5F5]/20 text-[#232E3D]'
            : 'border-[#EDEFF0] text-[#55606E] hover:border-[#B5D5F5]'
        }`}
      >
        {t(locale, labelKey)}
      </button>
    );
  }

  const crisisIcons: Record<CrisisType, string> = {
    flood: '🌊', fire: '🔥', earthquake: '🏚️', conflict: '⚠️', wildfire: '🌲', other: '❓',
  };

  if (queuedRef) {
    return (
      <QueuedConfirmation
        refId={queuedRef}
        onSubmitAnother={() => {
          setQueuedRef(null);
          setForm(DEFAULT_FORM);
          setPhoto(null);
          setStep(0);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <ReporterHeader />

      {/* Progress bar */}
      <div className="h-1 bg-[#EDEFF0]">
        <div
          className="h-full bg-[#006EB5] transition-all duration-300"
          style={{ width: `${((step + 1) / STEPS.length) * 100}%` }}
        />
      </div>

      <div className="flex-1 max-w-xl mx-auto w-full px-4 py-8">
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <p className="text-xs font-semibold text-[#006EB5] uppercase tracking-widest">{STEPS[step]}</p>
          <p className="text-xs text-[#55606E] whitespace-nowrap">
            {t(locale, 'report.step_of', { current: step + 1, total: STEPS.length })}
          </p>
        </div>

        {/* STEP 0: Location */}
        {step === 0 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[#232E3D] mb-1">{t(locale, 'report.location_title')}</h2>
              <p className="text-sm text-[#55606E]">{t(locale, 'report.location_desc')}</p>
            </div>

            <button
              type="button"
              disabled={locating}
              onClick={getLocation}
              className={`w-full py-4 px-6 rounded-lg border-2 text-sm font-semibold transition-colors ${
                form.lat !== null
                  ? 'border-green-500 bg-green-50 text-green-800'
                  : 'border-[#006EB5] bg-[#006EB5] text-white hover:bg-[#005a94]'
              } disabled:opacity-60`}
            >
              {locating ? t(locale, 'report.location_locating') : form.lat !== null
                ? `${t(locale, 'report.location_captured')} (${form.lat.toFixed(4)}, ${form.lng?.toFixed(4)})`
                : t(locale, 'report.use_location')}
            </button>

            {locating && <p className="text-xs text-[#55606E]">{t(locale, 'report.location_locating_hint')}</p>}
            {locError && <p className="text-sm text-[#EE402D]">{locError}</p>}

            {form.lat !== null && form.lng !== null && (
              <div className="space-y-3">
                <div>
                  <h3 className="text-base font-semibold text-[#232E3D]">{t(locale, 'report.building_title')}</h3>
                  {candidatesState === 'ready' && candidates.length > 0 && (
                    <p className="text-sm text-[#55606E]">{t(locale, 'report.building_desc')}</p>
                  )}
                </div>

                {candidatesState === 'unavailable' && (
                  <p className="text-sm text-[#55606E]">{t(locale, 'report.building_offline')}</p>
                )}
                {candidatesFromSaved && (
                  <p className="text-xs text-[#55606E]">{t(locale, 'report.building_offline_saved')}</p>
                )}
                {candidatesState === 'loading' && (
                  <p className="text-sm text-[#55606E]">{t(locale, 'report.building_loading')}</p>
                )}
                {candidatesState === 'error' && (
                  <p className="text-sm text-[#55606E]">{t(locale, 'report.building_error')}</p>
                )}
                {candidatesState === 'ready' && candidates.length === 0 && (
                  <>
                    <p className="text-sm text-[#55606E]">{t(locale, 'report.building_empty')}</p>
                    <div role="radiogroup" aria-label={t(locale, 'report.building_title')}>
                      {extraBuildingChoice(BUILDING_MISSING, 'report.building_missing')}
                    </div>
                  </>
                )}

                {candidatesState === 'ready' && candidates.length > 0 && (
                  <>
                    <BuildingPickerMap
                      lat={form.lat}
                      lng={form.lng}
                      accuracyM={form.gps_accuracy_m}
                      candidates={candidates}
                      selectedId={form.building_choice}
                      onSelect={id => setField('building_choice', id)}
                      ariaLabel={t(locale, 'report.building_map_label')}
                    />
                    <div className="space-y-2" role="radiogroup" aria-label={t(locale, 'report.building_title')}>
                      {candidates.map((c, i) => (
                        <button
                          key={c.building_id}
                          type="button"
                          role="radio"
                          aria-checked={form.building_choice === c.building_id}
                          onClick={() => setField('building_choice', c.building_id)}
                          className={`w-full py-3 px-4 rounded-lg border-2 text-left text-sm font-medium transition-colors ${
                            form.building_choice === c.building_id
                              ? 'border-[#006EB5] bg-[#B5D5F5]/20 text-[#232E3D]'
                              : 'border-[#EDEFF0] text-[#232E3D] hover:border-[#B5D5F5]'
                          }`}
                        >
                          {t(locale, 'report.building_option', { n: i + 1, distance: Math.round(c.distance_m) })}
                        </button>
                      ))}
                      {extraBuildingChoice(BUILDING_MISSING, 'report.building_missing')}
                      {extraBuildingChoice(BUILDING_NONE, 'report.building_none')}
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="relative flex items-center gap-3">
              <div className="flex-1 h-px bg-[#EDEFF0]" />
              <span className="text-xs text-[#55606E]">{t(locale, 'report.or')}</span>
              <div className="flex-1 h-px bg-[#EDEFF0]" />
            </div>

            <div className="space-y-1">
              <label className="block text-sm font-medium text-[#232E3D]">
                {t(locale, 'report.landmark_label')}
              </label>
              <input
                type="text"
                className="block w-full rounded border border-[#EDEFF0] px-3 py-2.5 text-sm text-[#232E3D] placeholder:text-[#55606E] focus:border-[#006EB5] focus:outline-none focus:ring-1 focus:ring-[#006EB5]"
                placeholder={t(locale, 'report.landmark_placeholder')}
                value={form.landmark_description}
                onChange={e => setField('landmark_description', e.target.value)}
              />
              <p className="text-xs text-[#55606E]">{t(locale, 'report.landmark_helper')}</p>
            </div>
          </div>
        )}

        {/* STEP 1: Crisis Type */}
        {step === 1 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[#232E3D] mb-1">{t(locale, 'report.crisis_title')}</h2>
              <p className="text-sm text-[#55606E]">{t(locale, 'report.crisis_desc')}</p>
            </div>

            <div>
              <p className="text-sm font-medium text-[#232E3D] mb-3">{t(locale, 'report.crisis_type_label')}</p>
              <div className="grid grid-cols-2 gap-3">
                {CRISIS_TYPES.map(type => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setField('crisis_type', type)}
                    className={`p-4 rounded-lg border-2 text-left transition-colors ${
                      form.crisis_type === type
                        ? 'border-[#006EB5] bg-[#B5D5F5]/20'
                        : 'border-[#EDEFF0] hover:border-[#B5D5F5]'
                    }`}
                  >
                    <div className="text-xl mb-1">{crisisIcons[type]}</div>
                    <div className="text-sm font-medium text-[#232E3D]">
                      {t(locale, `crisis.${type}` as Parameters<typeof t>[1])}
                    </div>
                  </button>
                ))}
              </div>
              {form.crisis_type === 'fire' && (
                <div role="alert" className="mt-3 rounded-lg border border-[#EE402D]/40 bg-[#EE402D]/10 p-3 text-sm font-medium text-[#232E3D]">
                  {t(locale, 'report.fire_warning')}
                </div>
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-sm font-medium text-[#232E3D]">
                {t(locale, 'report.infra_label')}
              </label>
              <select
                className="block w-full rounded border border-[#EDEFF0] px-3 py-2.5 text-sm text-[#232E3D] focus:border-[#006EB5] focus:outline-none focus:ring-1 focus:ring-[#006EB5] bg-white"
                value={form.infrastructure_type}
                onChange={e => setField('infrastructure_type', e.target.value as InfrastructureType)}
              >
                <option value="">{t(locale, 'report.infra_placeholder')}</option>
                {(['residential', 'commercial', 'government', 'utilities', 'transport', 'community'] as InfrastructureType[]).map(type => (
                  <option key={type} value={type}>
                    {t(locale, `infra.${type}` as Parameters<typeof t>[1])}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* STEP 2: Details */}
        {step === 2 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[#232E3D] mb-1">{t(locale, 'report.details_title')}</h2>
              <p className="text-sm text-[#55606E]">{t(locale, 'report.details_desc')}</p>
            </div>

            <div>
              <p className="text-sm font-medium text-[#232E3D] mb-3">
                {t(locale, 'report.severity_label')} <span className="text-[#EE402D]">*</span>
              </p>
              <div className="grid grid-cols-3 gap-3">
                {(
                  [
                    { val: 'minimal' as const, labelKey: 'report.severity_minimal_label' as const, descKey: 'report.severity_minimal_desc' as const, color: 'border-yellow-300 bg-yellow-50' },
                    { val: 'partial' as const, labelKey: 'report.severity_partial_label' as const, descKey: 'report.severity_partial_desc' as const, color: 'border-orange-300 bg-orange-50' },
                    { val: 'destroyed' as const, labelKey: 'report.severity_destroyed_label' as const, descKey: 'report.severity_destroyed_desc' as const, color: 'border-red-300 bg-red-50' },
                  ]
                ).map(({ val, labelKey, descKey, color }) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setField('damage_severity', val)}
                    className={`p-3 rounded-lg border-2 text-left transition-colors ${
                      form.damage_severity === val ? color : 'border-[#EDEFF0] hover:border-[#B5D5F5]'
                    }`}
                  >
                    <div className="text-sm font-semibold text-[#232E3D]">{t(locale, labelKey)}</div>
                    <div className="text-xs text-[#55606E] mt-0.5">{t(locale, descKey)}</div>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-sm font-medium text-[#232E3D]">{t(locale, 'report.electricity_label')}</label>
              <select
                className="block w-full rounded border border-[#EDEFF0] px-3 py-2.5 text-sm text-[#232E3D] focus:border-[#006EB5] focus:outline-none focus:ring-1 focus:ring-[#006EB5] bg-white"
                value={form.electricity_status}
                onChange={e => setField('electricity_status', e.target.value as ElectricityStatus)}
              >
                <option value="">{t(locale, 'report.select')}</option>
                {(['functional', 'non_functional', 'unknown'] as ElectricityStatus[]).map(s => (
                  <option key={s} value={s}>{t(locale, `electricity.${s}` as Parameters<typeof t>[1])}</option>
                ))}
              </select>
            </div>

            <div>
              <p className="text-sm font-medium text-[#232E3D] mb-2">{t(locale, 'report.medical_label')}</p>
              <div className="flex flex-wrap gap-2">
                {(['urgent', 'not_urgent', 'none'] as MedicalHelpNeeded[]).map(val => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setField('medical_help_needed', val)}
                    className={`px-4 py-2 rounded border text-sm font-medium transition-colors ${
                      form.medical_help_needed === val
                        ? val === 'urgent'
                          ? 'border-[#EE402D] bg-[#EE402D] text-white'
                          : 'border-[#006EB5] bg-[#006EB5] text-white'
                        : 'border-[#EDEFF0] text-[#232E3D] hover:border-[#B5D5F5]'
                    }`}
                  >
                    {t(locale, `medical.${val}` as Parameters<typeof t>[1])}
                  </button>
                ))}
              </div>
              {form.medical_help_needed === 'urgent' && (
                <p role="alert" className="mt-3 text-sm font-semibold text-[#EE402D]">
                  {t(locale, 'report.medical_emergency')}
                </p>
              )}
              {(form.medical_help_needed === 'urgent' || form.medical_help_needed === 'not_urgent') && (
                <NearbyFacilities locale={locale} lat={form.lat} lng={form.lng} online={isOnline} />
              )}
            </div>

            <div className="space-y-1">
              <label className="block text-sm font-medium text-[#232E3D]">{t(locale, 'report.needs_label')}</label>
              <textarea
                rows={3}
                className="block w-full rounded border border-[#EDEFF0] px-3 py-2 text-sm text-[#232E3D] placeholder:text-[#55606E] focus:border-[#006EB5] focus:outline-none focus:ring-1 focus:ring-[#006EB5]"
                placeholder={t(locale, 'report.needs_placeholder')}
                value={form.most_pressing_needs}
                onChange={e => setField('most_pressing_needs', e.target.value)}
                maxLength={1000}
              />
            </div>

            <div>
              <p className="text-sm font-medium text-[#232E3D] mb-2">{t(locale, 'report.debris_label')}</p>
              <div className="flex gap-3">
                {[
                  { val: true, labelKey: 'report.yes' as const },
                  { val: false, labelKey: 'report.no' as const },
                ].map(({ val, labelKey }) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setField('debris_clearing_needed', val)}
                    className={`px-4 py-2 rounded border text-sm font-medium transition-colors ${
                      form.debris_clearing_needed === val
                        ? 'border-[#006EB5] bg-[#006EB5] text-white'
                        : 'border-[#EDEFF0] text-[#232E3D] hover:border-[#B5D5F5]'
                    }`}
                  >
                    {t(locale, labelKey)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Review & Submit */}
        {step === 3 && (
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-[#232E3D] mb-1">{t(locale, 'report.review_title')}</h2>
              <p className="text-sm text-[#55606E]">{t(locale, 'report.review_desc')}</p>
            </div>

            <div className="bg-[#F7F8FA] rounded-lg p-4 space-y-2 border border-[#EDEFF0]">
              <div className="flex justify-between text-sm">
                <span className="text-[#55606E]">{t(locale, 'report.summary_location')}</span>
                <span className="text-[#232E3D] font-medium text-right max-w-xs">
                  {form.lat !== null
                    ? `${form.lat.toFixed(4)}, ${form.lng?.toFixed(4)}`
                    : form.landmark_description || '—'}
                </span>
              </div>
              {form.lat !== null && form.building_choice && (
                <div className="flex justify-between text-sm">
                  <span className="text-[#55606E]">{t(locale, 'report.summary_building')}</span>
                  <span className="text-[#232E3D] font-medium">
                    {form.building_choice === BUILDING_NONE
                      ? t(locale, 'report.building_not_sure')
                      : form.building_choice === BUILDING_MISSING
                        ? t(locale, 'report.building_missing_summary')
                        : t(locale, 'report.building_confirmed')}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-[#55606E]">{t(locale, 'report.summary_crisis')}</span>
                <span className="text-[#232E3D] font-medium">
                  {form.crisis_type ? t(locale, `crisis.${form.crisis_type}` as Parameters<typeof t>[1]) : '—'}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-[#55606E]">{t(locale, 'report.summary_infra')}</span>
                <span className="text-[#232E3D] font-medium">
                  {form.infrastructure_type ? t(locale, `infra.${form.infrastructure_type}` as Parameters<typeof t>[1]) : '—'}
                </span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-[#55606E]">{t(locale, 'report.summary_severity')}</span>
                <span
                  className={`font-medium capitalize px-2 py-0.5 rounded text-xs ${
                    form.damage_severity === 'destroyed'
                      ? 'bg-red-100 text-red-800'
                      : form.damage_severity === 'partial'
                      ? 'bg-orange-100 text-orange-800'
                      : 'bg-yellow-100 text-yellow-800'
                  }`}
                >
                  {form.damage_severity ? t(locale, `report.severity_${form.damage_severity}_label` as Parameters<typeof t>[1]) : '—'}
                </span>
              </div>
            </div>

            <div>
              <p className="text-sm font-medium text-[#232E3D] mb-2">{t(locale, 'report.photo_label')}</p>

              {compressingPhoto && (
                <div className="mb-3 flex items-center gap-3 border border-[#EDEFF0] rounded-lg p-3 bg-[#F7F8FA]">
                  <p className="text-sm text-[#55606E]">{t(locale, 'report.photo_processing')}</p>
                </div>
              )}

              {!compressingPhoto && photo && (
                <>
                  <PhotoPreview file={photo} onRemove={() => setPhoto(null)} />
                  <p className="text-sm font-medium text-[#232E3D] mb-2">{t(locale, 'photo.change')}</p>
                </>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={openCamera}
                  className="border-2 border-dashed border-[#EDEFF0] rounded-lg p-4 text-center cursor-pointer hover:border-[#B5D5F5] transition-colors"
                >
                  <div className="text-2xl mb-1">📸</div>
                  <p className="text-sm text-[#55606E]">{t(locale, 'report.photo_take')}</p>
                </button>
                <button
                  type="button"
                  onClick={() => galleryRef.current?.click()}
                  className="border-2 border-dashed border-[#EDEFF0] rounded-lg p-4 text-center cursor-pointer hover:border-[#B5D5F5] transition-colors"
                >
                  <div className="text-2xl mb-1">🖼️</div>
                  <p className="text-sm text-[#55606E]">{t(locale, 'report.photo_choose')}</p>
                </button>
              </div>
              <p className="text-xs text-[#55606E] mt-2 text-center">{t(locale, 'report.photo_hint')}</p>
              <p className="text-xs text-[#232E3D] mt-2 text-center">{t(locale, 'report.photo_safety')}</p>

              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={handlePhotoInput}
              />
              <input
                ref={galleryRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handlePhotoInput}
              />
            </div>

            <div className="rounded-lg border border-[#EDEFF0] p-4 space-y-3">
              <p className="text-sm font-semibold text-[#232E3D]">{t(locale, 'consent.title')}</p>
              <p className="text-sm text-[#55606E]">{t(locale, 'consent.body')}</p>
              <label className="flex items-start gap-3 text-sm text-[#232E3D] cursor-pointer">
                <input
                  type="checkbox"
                  checked={consented}
                  onChange={e => {
                    setConsented(e.target.checked);
                    saveConsent(e.target.checked);
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#006EB5]"
                />
                <span>{t(locale, 'consent.checkbox')}</span>
              </label>
              <Link href="/privacy" target="_blank" className="inline-block text-sm text-[#006EB5] underline">
                {t(locale, 'consent.policy_link')}
              </Link>
            </div>

            {submitError && (
              <div className="bg-red-50 border border-red-200 rounded p-3">
                <p className="text-sm text-[#EE402D]">{submitError}</p>
              </div>
            )}
          </div>
        )}

        {/* Navigation */}
        <div className="flex gap-3 mt-8">
          {step > 0 && (
            <button
              type="button"
              onClick={() => setStep(s => s - 1)}
              className="flex-1 py-3.5 px-6 rounded-lg border-2 border-[#EDEFF0] text-sm font-semibold text-[#232E3D] hover:border-[#B5D5F5] transition-colors"
            >
              {t(locale, 'report.back')}
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep(s => s + 1)}
              disabled={!canProceed()}
              className="flex-1 py-3.5 px-6 rounded-lg bg-[#006EB5] text-white text-sm font-semibold hover:bg-[#005a94] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {t(locale, 'report.continue')}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || !consented}
              onClick={handleSubmit}
              className="flex-1 py-3.5 px-6 rounded-lg bg-[#006EB5] text-white text-sm font-semibold hover:bg-[#005a94] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {submitting ? '…' : t(locale, 'report.submit')}
            </button>
          )}
        </div>
      </div>

      {showCamera && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t(locale, 'report.camera_capture')}
          onKeyDown={e => { if (e.key === 'Escape') closeCamera(); }}
          className="fixed inset-0 z-[60] bg-black flex flex-col"
        >
          <video ref={videoRef} autoPlay playsInline muted className="flex-1 w-full h-full object-cover" />
          <div className="absolute top-0 inset-x-0 flex justify-end p-4">
            <button
              type="button"
              onClick={closeCamera}
              aria-label={t(locale, 'report.camera_cancel')}
              className="w-10 h-10 rounded-full bg-black/50 text-white text-xl flex items-center justify-center"
            >
              ✕
            </button>
          </div>
          <div className="absolute bottom-0 inset-x-0 flex justify-center pb-10 pt-6 bg-gradient-to-t from-black/60 to-transparent">
            <button
              ref={captureButtonRef}
              type="button"
              onClick={capturePhoto}
              aria-label={t(locale, 'report.camera_capture')}
              className="w-16 h-16 rounded-full bg-white border-4 border-white/40"
            />
          </div>
        </div>
      )}
    </div>
  );
}