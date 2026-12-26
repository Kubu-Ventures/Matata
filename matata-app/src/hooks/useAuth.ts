'use client';

import { useSyncExternalStore } from 'react';
import { AUTH_EVENT, getRole, signInEnded } from '@/lib/auth';

function subscribe(onChange: () => void) {
  window.addEventListener(AUTH_EVENT, onChange);
  window.addEventListener('storage', onChange); // other tabs
  return () => {
    window.removeEventListener(AUTH_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

/**
 * The current session, kept up to date when it changes on any tab. `ready` is
 * false on the server and the first paint, before localStorage can be read;
 * don't show a "Sign in" link until then.
 */
export function useAuth() {
  const role = useSyncExternalStore(subscribe, getRole, () => null);
  const ended = useSyncExternalStore(subscribe, signInEnded, () => false);
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  return {
    ready,
    role,
    isSignedIn: role !== null && role !== 'anonymous_reporter',
    isStaff: role === 'analyst' || role === 'responder' || role === 'admin',
    /** Signed out by the server rather than by choice. */
    signInEnded: ended,
  };
}
