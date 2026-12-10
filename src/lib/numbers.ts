export const parseNum = (v: unknown): number | null => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

export const formatNum = (v: number | null, locale: string, digits = 0): string =>
  v == null
    ? '–'
    : v.toLocaleString(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
