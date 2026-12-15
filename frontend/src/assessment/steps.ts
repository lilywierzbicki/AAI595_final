/** Small parsing/validation helpers for the one-page questionnaire (CONTRACT §10). */

export function validateNumber(raw: string, min: number, max: number, label: string): string | null {
  if (raw.trim() === '') return null;
  const n = Number(raw.replace(',', '.'));
  if (!Number.isFinite(n)) return `${label}: please enter a number.`;
  if (n < min || n > max) return `${label} should be between ${min} and ${max}.`;
  return null;
}

export const parseNum = (raw: string | undefined) => {
  if (raw == null || raw.trim() === '') return null;
  const n = Number(raw.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
