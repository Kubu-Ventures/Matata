'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { reportsApi } from '@/lib/api';
import { getToken } from '@/lib/auth';
import { signOut } from '@/lib/signOut';
import { crisisLabel, infraLabel, severityLabel, statusLabel } from '@/lib/reportLabels';
import { formatDate, statusColors, severityColors } from '@/lib/utils';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { ReporterHeader } from '@/components/layout/ReporterHeader';
import type { Report, PaginatedOwnReports } from '@/lib/types';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { t } from '@/lib/i18n';

const LIMIT = 20;

export default function MyReportsPage() {
  const [data, setData] = useState<PaginatedOwnReports | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const { ready, isSignedIn } = useAuth();
  const { locale } = useLanguage();

  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadFailed(false);
    reportsApi
      .list(page, LIMIT)
      .then(setData)
      .catch(() => setLoadFailed(true))
      .finally(() => setLoading(false));
  }, [page]);

  const totalPages = data ? Math.ceil(data.total / LIMIT) : 0;

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <ReporterHeader />

      <div className="max-w-xl mx-auto w-full px-4 pt-2 pb-8 space-y-6">
        <Breadcrumbs current={t(locale, 'nav.my_reports')} />
        <div>
          <h1 className="text-2xl font-bold text-[#232E3D] mb-1">{t(locale, 'nav.my_reports')}</h1>
          <p className="text-sm text-[#55606E]">{t(locale, 'myreports.subtitle')}</p>
        </div>

        <Link
          href="/report"
          className="flex items-center justify-center px-4 py-3 bg-[#006EB5] text-white text-sm font-semibold rounded hover:bg-[#005a94] transition-colors"
        >
          {t(locale, 'myreports.submit')}
        </Link>

        {ready && !isSignedIn && (
          <div className="bg-[#FBC412]/10 border border-[#FBC412]/30 rounded-lg p-4 text-sm text-[#232E3D]">
            {t(locale, 'myreports.anon_notice')}{' '}
            <Link href="/login?next=/my-reports" className="text-[#006EB5] hover:underline font-medium">
              {t(locale, 'myreports.anon_link')}
            </Link>{' '}
            {t(locale, 'myreports.anon_after')}
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-12">
            <div className="animate-spin w-6 h-6 border-2 border-[#006EB5] border-t-transparent rounded-full" />
          </div>
        ) : loadFailed ? (
          <p className="text-sm text-[#EE402D]">{t(locale, 'myreports.load_error')}</p>
        ) : !data?.items.length ? (
          <p className="text-center py-12 text-sm text-[#55606E]">{t(locale, 'myreports.empty')}</p>
        ) : (
          <>
            <div className="space-y-3">
              {data.items.map((report: Report) => (
                <Link
                  key={report.id}
                  href={`/report/${report.id}`}
                  className="block border border-[#EDEFF0] rounded-lg p-4 hover:border-[#B5D5F5] transition-colors"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-mono text-xs text-[#55606E]">
                      {report.id.slice(0, 8).toUpperCase()}
                    </span>
                    <div className="flex items-center gap-2">
                      {report.info_requested_at && !report.info_responded_at && (
                        <span className="inline-flex items-center rounded px-2 py-0.5 text-xs font-semibold bg-[#FBC412]/20 text-[#232E3D] border border-[#FBC412]/60">
                          {t(locale, 'info.needed_badge')}
                        </span>
                      )}
                      <span
                        className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${statusColors[report.status]}`}
                      >
                        {statusLabel(locale, report.status)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-[#232E3D] capitalize">
                      {crisisLabel(locale, report.crisis_type)} · {infraLabel(locale, report.infrastructure_type)}
                    </span>
                    <span
                      className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium capitalize ${severityColors[report.damage_severity]}`}
                    >
                      {severityLabel(locale, report.damage_severity)}
                    </span>
                  </div>
                  <p className="text-xs text-[#55606E] mt-2">{formatDate(report.created_at)}</p>
                </Link>
              ))}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage(p => p - 1)}
                  className="text-sm text-[#006EB5] disabled:text-[#55606E] disabled:opacity-50"
                >
                  {t(locale, 'myreports.previous')}
                </button>
                <span className="text-xs text-[#55606E]">
                  {t(locale, 'myreports.page_of', { page, total: totalPages })}
                </span>
                <button
                  type="button"
                  disabled={page === totalPages}
                  onClick={() => setPage(p => p + 1)}
                  className="text-sm text-[#006EB5] disabled:text-[#55606E] disabled:opacity-50"
                >
                  {t(locale, 'myreports.next')}
                </button>
              </div>
            )}
          </>
        )}

        {isSignedIn && (
          <div className="border-t border-[#EDEFF0] pt-2">
            <button
              type="button"
              onClick={signOut}
              className="min-h-11 text-sm font-medium text-[#55606E] hover:text-[#232E3D] transition-colors"
            >
              {t(locale, 'nav.sign_out')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
