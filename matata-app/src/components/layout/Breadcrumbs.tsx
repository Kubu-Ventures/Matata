'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';

export interface Crumb {
  label: string;
  href: string;
}

/** Home › parents › current page. Links are tall enough to tap on a phone. */
export function Breadcrumbs({ parents = [], current }: { parents?: Crumb[]; current: string }) {
  const { t } = useLanguage();
  return (
    <nav aria-label={t('nav.breadcrumb')}>
      <ol className="flex flex-wrap items-center gap-x-1 text-sm">
        {[{ label: t('nav.home'), href: '/' }, ...parents].map(crumb => (
          <li key={crumb.href} className="flex items-center gap-x-1">
            <Link href={crumb.href} className="inline-flex min-h-11 items-center font-medium text-[#006EB5] hover:underline">
              {crumb.label}
            </Link>
            <ChevronRight className="size-4 text-[#55606E] rtl:rotate-180" aria-hidden="true" />
          </li>
        ))}
        <li aria-current="page" className="text-[#55606E]">
          {current}
        </li>
      </ol>
    </nav>
  );
}
