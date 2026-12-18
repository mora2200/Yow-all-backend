/** Split legacy bilingual labels stored as "English | العربية". */
export function splitBilingualLabel(value: string): { en: string; ar: string } {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return { en: '', ar: '' };
  }
  const sep = trimmed.indexOf('|');
  if (sep < 0) {
    return { en: trimmed, ar: '' };
  }
  return {
    en: trimmed.slice(0, sep).trim(),
    ar: trimmed.slice(sep + 1).trim(),
  };
}

export function resolveLocalizedPair(input: {
  en?: string | null;
  ar?: string | null;
  legacy?: string | null;
}): { en: string; ar: string; primary: string } {
  const en = (input.en ?? '').trim();
  const ar = (input.ar ?? '').trim();
  if (en || ar) {
    return { en, ar, primary: en || ar };
  }
  const split = splitBilingualLabel(input.legacy ?? '');
  return {
    en: split.en,
    ar: split.ar,
    primary: split.en || split.ar,
  };
}
