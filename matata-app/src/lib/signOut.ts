import { clearPrivySession } from '@/components/PrivyClientProvider';
import { authApi } from './api';
import { clearAuth } from './auth';

/** Sign out by choice, then go to the home page. */
export async function signOut() {
  try {
    await authApi.logout();
  } catch {
    // Token may already be expired/revoked — clear local state regardless.
  }
  // End the Privy browser session too, so the next visit to /login starts
  // clean instead of resuming a stale session.
  clearPrivySession();
  clearAuth();
  window.location.href = '/';
}
