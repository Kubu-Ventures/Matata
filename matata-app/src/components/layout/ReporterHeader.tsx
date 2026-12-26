'use client';

import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { AccountMenu } from './AccountMenu';
import { LanguageSwitcher } from './LanguageSwitcher';
import { MatataIcon } from './MatataIcon';

/** Top bar shared by every reporter page except the landing page. */
export function ReporterHeader({ showAccount = true }: { showAccount?: boolean }) {
  const { signInEnded } = useAuth();
  const { t } = useLanguage();
  return (
    <>
      <header className="border-b border-[#EDEFF0] bg-white">
        <div className="max-w-xl mx-auto px-4 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <MatataIcon className="h-8 w-auto" />
            <span className="font-semibold text-[#232E3D]">Matata</span>
          </Link>
          <div className="flex items-center gap-1">
            {showAccount && <AccountMenu />}
            <LanguageSwitcher />
          </div>
        </div>
      </header>
      {showAccount && signInEnded && (
        <div role="status" className="bg-[#FBC412]/10 border-b border-[#FBC412]/30">
          <p className="max-w-xl mx-auto px-4 py-3 text-sm text-[#232E3D]">
            {t('session.ended')}{' '}
            <Link href="/login" className="font-medium text-[#006EB5] underline">
              {t('nav.sign_in')}
            </Link>
          </p>
        </div>
      )}
    </>
  );
}
