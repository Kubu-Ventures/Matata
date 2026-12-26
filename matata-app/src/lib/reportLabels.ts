import { t, type Locale, type TranslationKey } from './i18n';

// Report values come from the API in English; show them in the reader's language.
const STATUS_KEYS = {
  pending: 'status.received',
  verified: 'status.verified',
  rejected: 'status.rejected',
  duplicate: 'status.duplicate',
  pending_merge_review: 'status.pending_merge_review',
} as const satisfies Record<string, TranslationKey>;

function translated(locale: Locale, key: string, value: string): string {
  const text = t(locale, key as TranslationKey);
  return text === key ? value.replace(/_/g, ' ') : text;
}

export function statusLabel(locale: Locale, status: string): string {
  return translated(locale, STATUS_KEYS[status as keyof typeof STATUS_KEYS] ?? status, status);
}

export function statusDescription(locale: Locale, status: string): string {
  return t(locale, `${STATUS_KEYS[status as keyof typeof STATUS_KEYS] ?? 'status.received'}_desc`);
}

export function severityLabel(locale: Locale, severity: string): string {
  return translated(locale, `report.severity_${severity}_label`, severity);
}

export function crisisLabel(locale: Locale, type: string): string {
  return translated(locale, `crisis.${type}`, type);
}

export function infraLabel(locale: Locale, type: string): string {
  return translated(locale, `infra.${type}`, type);
}
