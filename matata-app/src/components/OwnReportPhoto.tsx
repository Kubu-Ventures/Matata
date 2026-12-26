'use client';

import { useEffect, useState } from 'react';
import { reportsApi } from '@/lib/api';
import type { Report } from '@/lib/types';
import { useLanguage } from '@/contexts/LanguageContext';
import { t } from '@/lib/i18n';

const CHECK_INTERVAL_MS = 10_000;

/** The photo on a report the reporter already sent. It is shown once the
 *  server has hidden faces and ID documents, and can be removed until an
 *  analyst has reviewed the report. */
export function OwnReportPhoto({ report, onUpdated }: { report: Report; onUpdated: (r: Report) => void }) {
  const { locale } = useLanguage();
  const [photo, setPhoto] = useState<{ key: string; src: string | null } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState(false);

  const { id, photo_url: key } = report;
  // A merge can copy another reporter's photo here; the server won't serve it.
  const isOwn = Boolean(key?.includes(`/${id}/`));
  const checking = report.photo_status === 'processing';
  const viewable = isOwn && !checking && report.photo_status !== 'ai_processing_failed';
  const removable = report.status === 'pending' || report.status === 'pending_merge_review';

  useEffect(() => {
    if (!isOwn || !checking) return;
    const timer = setInterval(() => {
      reportsApi.get(id).then(onUpdated).catch(() => {});
    }, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [id, isOwn, checking, onUpdated]);

  useEffect(() => {
    if (!viewable || !key) return;
    let cancelled = false;
    let url: string | null = null;
    reportsApi
      .getPhotoBlob(id)
      .then(blob => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPhoto({ key, src: url });
      })
      .catch(() => {
        if (!cancelled) setPhoto({ key, src: null });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, key, viewable]);

  if (!isOwn) return null;

  async function remove() {
    setRemoving(true);
    setError(false);
    try {
      await reportsApi.removePhoto(id);
      onUpdated({ ...report, photo_url: null, photo_status: 'pending' });
    } catch {
      setError(true);
    } finally {
      setRemoving(false);
      setConfirming(false);
    }
  }

  const loaded = photo?.key === key ? photo : null;

  return (
    <div className="border border-[#EDEFF0] rounded-lg p-6">
      <h3 className="font-semibold text-[#232E3D] mb-4 text-sm uppercase tracking-wide">
        {t(locale, 'photo.your_photo')}
      </h3>
      {checking ? (
        <p className="text-sm text-[#55606E]">{t(locale, 'photo.checking')}</p>
      ) : !viewable || (loaded && !loaded.src) ? (
        <p className="text-sm text-[#55606E]">{t(locale, 'photo.unavailable')}</p>
      ) : loaded?.src ? (
        // eslint-disable-next-line @next/next/no-img-element -- blob URL from an authenticated fetch
        <img src={loaded.src} alt={t(locale, 'photo.your_photo')} className="w-full max-h-96 object-contain rounded" />
      ) : (
        <p className="text-sm text-[#55606E]">…</p>
      )}

      {error && <p className="mt-3 text-sm text-[#EE402D]">{t(locale, 'photo.remove_error')}</p>}

      {!removable ? (
        <p className="mt-3 text-xs text-[#55606E]">{t(locale, 'photo.locked')}</p>
      ) : confirming ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-[#232E3D]">{t(locale, 'photo.remove_confirm')}</p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              disabled={removing}
              className="flex-1 py-2.5 rounded border border-[#EDEFF0] bg-white text-sm font-medium text-[#232E3D] disabled:opacity-50"
            >
              {t(locale, 'photo.keep')}
            </button>
            <button
              type="button"
              onClick={remove}
              disabled={removing}
              className="flex-1 py-2.5 rounded bg-[#EE402D] text-sm font-medium text-white disabled:opacity-50"
            >
              {removing ? '…' : t(locale, 'photo.remove')}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="mt-4 w-full py-2.5 rounded border border-[#EE402D] bg-white text-sm font-medium text-[#EE402D] hover:bg-red-50 transition-colors"
        >
          {t(locale, 'photo.remove')}
        </button>
      )}
    </div>
  );
}
