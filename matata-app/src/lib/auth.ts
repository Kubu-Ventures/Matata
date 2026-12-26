import type { Role } from './types';

const TOKEN_KEY = 'matata_token';
const REFRESH_KEY = 'matata_refresh';
const ROLE_KEY = 'matata_role';
const ENDED_KEY = 'matata_signin_ended';

/** Fired on this tab whenever the stored session changes. */
export const AUTH_EVENT = 'matata_auth';

export function saveAuth(token: string, role: Role, refresh?: string) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(ROLE_KEY, role);
  if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  // An anonymous session never has a refresh token; don't leave an old one behind.
  else localStorage.removeItem(REFRESH_KEY);
  if (role !== 'anonymous_reporter') localStorage.removeItem(ENDED_KEY);
  announce();
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(ROLE_KEY);
  localStorage.removeItem(ENDED_KEY);
  announce();
}

/**
 * Remember that a sign-in ended without the person choosing to sign out, so
 * the app can say so. Cleared by the next sign-in or sign-out.
 */
export function markSignInEnded() {
  localStorage.setItem(ENDED_KEY, '1');
  announce();
}

export function signInEnded(): boolean {
  if (typeof window === 'undefined') return false;
  return localStorage.getItem(ENDED_KEY) === '1';
}

/** Tell mounted components (see `useAuth`) that the session changed. */
function announce() {
  window.dispatchEvent(new Event(AUTH_EVENT));
}

/** The role inside one of our own access tokens, or null if it can't be read. */
export function roleFromToken(token: string): Role | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(payload)) as { role?: Role }).role ?? null;
  } catch {
    return null;
  }
}

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getRole(): Role | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ROLE_KEY) as Role | null;
}

export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(REFRESH_KEY);
}

export function isAnalyst(): boolean {
  const role = getRole();
  return role === 'analyst' || role === 'responder' || role === 'admin';
}

export function isAdmin(): boolean {
  return getRole() === 'admin';
}
