'use client';

import Link from 'next/link';
import { useAuth } from '@/hooks/useAuth';
import { useLanguage } from '@/contexts/LanguageContext';

/** Where the account link goes, and what it says, for the current session. */
export function useAccountLink() {
  const { ready, isSignedIn, isStaff } = useAuth();
  const { t } = useLanguage();
  if (isStaff) return { ready, isSignedIn, href: '/analyst/dashboard', label: t('login.analyst_title') };
  if (isSignedIn) return { ready, isSignedIn, href: '/my-reports', label: t('nav.my_reports') };
  return { ready, isSignedIn, href: '/login', label: t('nav.sign_in') };
}

/**
 * Header link for the public app: "Sign in" for anonymous visitors, "My
 * reports" once signed in. Signing out lives on /my-reports, not here: next
 * to "My reports" in a phone header it was too easy to tap by mistake.
 */
export function AccountMenu() {
  const { ready, href, label } = useAccountLink();
  if (!ready) return null;
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center text-sm font-medium text-[#006EB5] hover:underline whitespace-nowrap"
    >
      {label}
    </Link>
  );
}
