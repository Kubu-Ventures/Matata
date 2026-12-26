'use client';

import { use, useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { reportsApi } from '@/lib/api';
import type { Report } from '@/lib/types';
import { formatDate, statusColors } from '@/lib/utils';
import { crisisLabel, infraLabel, severityLabel, statusDescription, statusLabel } from '@/lib/reportLabels';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { ReporterHeader } from '@/components/layout/ReporterHeader';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { t } from '@/lib/i18n';
import { compressPhoto } from '@/lib/image';
import { PhotoPreview } from '@/components/PhotoPreview';
import { OwnReportPhoto } from '@/components/OwnReportPhoto';

const STATUS_ICONS: Record<string, string> = {
  pending: '⏳',
  verified: '✅',
  rejected: 'ℹ️',
  duplicate: '🔁',
  pending_merge_review: '🔍',
};

/** The analyst's question and the reporter's answer. Shows a reply form
 *  while the question is open; the original report is never edited. */
function InfoRequestPanel({ report, onUpdated }: { report: Report; onUpdated: (r: Report) => void }) {
  const { locale } = useLanguage();
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const open = !report.info_responded_at;

  async function send() {
    if (!text.trim()) return;
    setSending(true);
    setError('');
    try {
      if (photo) {
        const fd = new FormData();
        const compressed = await compressPhoto(photo).catch(() => photo);
        fd.append('photo', compressed, 'photo.jpg');
        await reportsApi.uploadPhoto(report.id, fd);
      }
      const updated = await reportsApi.addInfo(report.id, text.trim());
      onUpdated(updated);
      setSent(true);
    } catch {
      setError(t(locale, 'info.error'));
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      className={`rounded-lg p-6 border ${
        open ? 'border-[#FBC412]/60 bg-[#FBC412]/10' : 'border-[#EDEFF0]'
      }`}
    >
      <div className="flex items-center gap-2 mb-2">
        <h3 className="font-semibold text-[#232E3D]">{t(locale, 'info.title')}</h3>
        <span className="inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold bg-white border border-[#EDEFF0] text-[#232E3D]">
          {open ? t(locale, 'info.needed_badge') : t(locale, 'info.answered_badge')}
        </span>
      </div>
      <p className="text-sm text-[#232E3D] whitespace-pre-line">{report.info_request_message}</p>

      {open ? (
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-medium text-[#232E3D]" htmlFor="info-reply">
            {t(locale, 'info.reply_label')}
          </label>
          <textarea
            id="info-reply"
            rows={3}
            maxLength={2000}
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder={t(locale, 'info.reply_placeholder')}
            className="block w-full rounded border border-[#EDEFF0] bg-white px-3 py-2 text-sm text-[#232E3D] placeholder:text-[#55606E] focus:border-[#006EB5] focus:outline-none focus:ring-1 focus:ring-[#006EB5]"
          />
          <label className="block text-sm text-[#006EB5] font-medium cursor-pointer">
            📷 {t(locale, 'info.add_photo')}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={e => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) setPhoto(file);
              }}
            />
          </label>
          {photo && <PhotoPreview file={photo} onRemove={() => setPhoto(null)} />}
          {error && <p className="text-sm text-[#EE402D]">{error}</p>}
          <button
            type="button"
            onClick={send}
            disabled={sending || !text.trim()}
            className="inline-flex items-center justify-center px-4 py-2.5 bg-[#006EB5] text-white text-sm font-medium rounded hover:bg-[#005a94] disabled:opacity-50 transition-colors"
          >
            {sending ? t(locale, 'info.sending') : t(locale, 'info.send')}
          </button>
        </div>
      ) : (
        <div className="mt-4">
          {sent && <p className="text-sm text-[#232E3D] mb-2">{t(locale, 'info.sent')}</p>}
          <p className="text-xs font-medium text-[#55606E]">{t(locale, 'info.your_answer')}</p>
          <p className="text-sm text-[#232E3D] whitespace-pre-line">{report.reporter_followup}</p>
        </div>
      )}
    </div>
  );
}

function ReportStatusContent({ id }: { id: string }) {
  const searchParams = useSearchParams();
  const justSubmitted = searchParams.get('submitted') === '1';
  const [report, setReport] = useState<Report | null>(null);
  const [errorKey, setErrorKey] = useState<'errors.report_not_found' | 'errors.internal' | null>(null);
  const [loading, setLoading] = useState(true);
  const { ready, isSignedIn } = useAuth();
  const { locale } = useLanguage();

  useEffect(() => {
    reportsApi
      .get(id)
      .then(setReport)
      .catch((err: { status?: number }) =>
        setErrorKey(err?.status === 404 || err?.status === 403 ? 'errors.report_not_found' : 'errors.internal'),
      )
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin w-6 h-6 border-2 border-[#006EB5] border-t-transparent rounded-full" />
      </div>
    );
  }

  const parents = [{ label: t(locale, 'nav.my_reports'), href: '/my-reports' }];

  if (errorKey || !report) {
    return (
      <div className="min-h-screen bg-white flex flex-col">
        <ReporterHeader />
        <div className="max-w-xl mx-auto w-full px-4 pt-2 pb-8">
          <Breadcrumbs parents={parents} current={id.slice(0, 8).toUpperCase()} />
          <p className="text-[#EE402D] text-center py-12">{t(locale, errorKey ?? 'errors.report_not_found')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <ReporterHeader />

      <div className="max-w-xl mx-auto w-full px-4 pt-2 pb-8 space-y-6">
        <Breadcrumbs parents={parents} current={report.id.slice(0, 8).toUpperCase()} />

        {justSubmitted && (
          <div className="bg-[#006EB5]/5 border border-[#B5D5F5] rounded-lg p-4 text-center">
            <div className="text-2xl mb-1">🎉</div>
            <p className="font-semibold text-[#232E3D]">{t(locale, 'status.submitted_success')}</p>
            <p className="text-sm text-[#55606E] mt-1">{t(locale, 'status.submitted_desc')}</p>
            {ready && !isSignedIn && (
              <p className="text-xs text-[#55606E] mt-3">
                {t(locale, 'offline.signin_nudge')}{' '}
                <Link href="/login" className="text-[#006EB5] hover:underline">
                  {t(locale, 'offline.signin_nudge_link')}
                </Link>
              </p>
            )}
          </div>
        )}

        <div className="border border-[#EDEFF0] rounded-lg p-6">
          <div className="flex items-start gap-4">
            <div className="text-3xl">{STATUS_ICONS[report.status] ?? STATUS_ICONS.pending}</div>
            <div>
              <h2 className={`inline-flex items-center rounded px-2 py-0.5 mb-1 text-sm font-semibold ${statusColors[report.status]}`}>
                {statusLabel(locale, report.status)}
              </h2>
              <p className="text-sm text-[#55606E]">{statusDescription(locale, report.status)}</p>
            </div>
          </div>
        </div>

        {report.info_requested_at && (
          <InfoRequestPanel report={report} onUpdated={setReport} />
        )}

        <div className="border border-[#EDEFF0] rounded-lg p-6">
          <h3 className="font-semibold text-[#232E3D] mb-4 text-sm uppercase tracking-wide">
            {t(locale, 'status.report_details')}
          </h3>
          <div className="space-y-3">
            {[
              { label: t(locale, 'status.reference'), value: report.id.slice(0, 8).toUpperCase() },
              { label: t(locale, 'status.crisis_type'), value: crisisLabel(locale, report.crisis_type) },
              { label: t(locale, 'status.infrastructure'), value: infraLabel(locale, report.infrastructure_type) },
              { label: t(locale, 'status.severity'), value: severityLabel(locale, report.damage_severity) },
              { label: t(locale, 'status.submitted'), value: formatDate(report.created_at) },
            ].map(({ label, value }) => (
              <div key={label} className="flex justify-between gap-4 text-sm">
                <span className="text-[#55606E]">{label}</span>
                <span className="text-[#232E3D] font-medium text-end">{value}</span>
              </div>
            ))}
          </div>
        </div>

        <OwnReportPhoto report={report} onUpdated={setReport} />

        <div className="flex flex-col gap-3">
          <Link
            href="/report"
            className="inline-flex items-center justify-center px-4 py-2.5 bg-[#006EB5] text-white text-sm font-medium rounded hover:bg-[#005a94] transition-colors text-center"
          >
            {t(locale, 'status.submit_another')}
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center px-4 py-2.5 bg-white text-[#232E3D] text-sm font-medium rounded border border-[#EDEFF0] hover:bg-[#EDEFF0] transition-colors text-center"
          >
            {t(locale, 'status.return_home')}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function ReportStatusPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin w-6 h-6 border-2 border-[#006EB5] border-t-transparent rounded-full" />
        </div>
      }
    >
      <ReportStatusContent id={id} />
    </Suspense>
  );
}
