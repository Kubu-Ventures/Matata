'use client';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { t } from '@/lib/i18n';

/** Shows a photo picked on this phone, before it is sent, with a way to
 *  remove it. Works offline: nothing leaves the phone. */
export function PhotoPreview({ file, onRemove }: { file: File; onRemove: () => void }) {
  const { locale } = useLanguage();
  const [src, setSrc] = useState<string | null>(null);
  // Some phones save formats the browser cannot draw (e.g. HEIC).
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the URL must be created and revoked together
    setSrc(url);
    setFailed(false);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="mb-3 border border-[#EDEFF0] rounded-lg p-3 bg-[#F7F8FA]">
      {failed ? (
        <p className="text-sm text-[#55606E] break-all">
          {t(locale, 'photo.no_preview')} ({file.name})
        </p>
      ) : (
        src && (
          // eslint-disable-next-line @next/next/no-img-element -- local blob URL
          <img
            src={src}
            alt={t(locale, 'photo.your_photo')}
            onError={() => setFailed(true)}
            className="w-full max-h-80 object-contain rounded"
          />
        )
      )}
      <button
        type="button"
        onClick={onRemove}
        className="mt-3 w-full py-2.5 rounded border border-[#EE402D] bg-white text-sm font-medium text-[#EE402D] hover:bg-red-50 transition-colors"
      >
        {t(locale, 'photo.remove')}
      </button>
    </div>
  );
}
