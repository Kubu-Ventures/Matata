'use client';

import { useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';
import { signOut } from '@/lib/signOut';
import { useAccountLink } from '@/components/layout/AccountMenu';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { ReporterHeader } from '@/components/layout/ReporterHeader';

const LoginForm = dynamic(
  () => import('@/components/LoginForm').then((m) => m.LoginForm),
  { ssr: false, loading: () => <div className="h-40" /> }
);

/** Shown instead of the email form, so nobody signs in twice. */
function AlreadySignedIn() {
  const { t } = useLanguage();
  const account = useAccountLink();
  return (
    <div className="flex flex-col gap-3 text-center">
      <p className="text-sm text-[#232E3D] mb-1">{t('login.already_signed_in')}</p>
      <Link
        href="/report"
        className="inline-flex items-center justify-center px-4 py-3 bg-[#006EB5] text-white text-sm font-semibold rounded hover:bg-[#005a94] transition-colors"
      >
        {t('myreports.submit')}
      </Link>
      <Link
        href={account.href}
        className="inline-flex items-center justify-center px-4 py-3 border border-[#EDEFF0] text-sm font-medium text-[#232E3D] rounded hover:border-[#B5D5F5] transition-colors"
      >
        {account.label}
      </Link>
      <button type="button" onClick={signOut} className="min-h-11 text-sm text-[#55606E] hover:text-[#232E3D]">
        {t('nav.sign_out')}
      </button>
    </div>
  );
}

export default function LoginPage() {
  const { t } = useLanguage();
  const { ready, isSignedIn } = useAuth();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');

  return (
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col">
      <ReporterHeader showAccount={false} />
      <div className="max-w-xl mx-auto w-full px-4 pt-2">
        <Breadcrumbs parents={[{ label: t('myreports.submit'), href: '/report' }]} current={t('login.title')} />
      </div>

      <div className="w-full max-w-sm mx-auto px-4 py-8">
        <div className="text-center mb-8">
          <h1 className="text-2xl font-bold text-[#232E3D]">{t('login.title')}</h1>
          {ready && !isSignedIn && (
            <p className="text-sm text-[#55606E] mt-1">
              {step === 'email'
                ? t('login.email_step_desc')
                : t('login.otp_step_desc', { email })}
            </p>
          )}
        </div>

        <div className="bg-white rounded-lg border border-[#EDEFF0] p-6 shadow-sm">
          {!ready ? (
            <div className="h-40" />
          ) : isSignedIn ? (
            <AlreadySignedIn />
          ) : (
            <LoginForm
              variant="reporter"
              onStepChange={(s, e) => {
                setStep(s);
                setEmail(e);
              }}
            />
          )}
        </div>

        {ready && !isSignedIn && (
          <p className="text-center text-xs text-[#55606E] mt-6">
            {t('login.anonymous_cta')}{' '}
            <Link href="/report" className="text-[#006EB5] hover:underline">
              {t('login.anonymous_link')}
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}
