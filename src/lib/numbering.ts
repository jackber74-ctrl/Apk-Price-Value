// Numeración alfanumérica de cotizaciones y facturas: A0000, A0001 … A9999, B0000 … Z9999.
// Cada cuenta tiene dos rangos propios (uno para cotizaciones y otro para facturas) que empiezan en A0000.
// Internamente el número es un índice: 0 = A0000, 26 = A0026, 10000 = B0000, 259999 = Z9999.

export const PER_LETTER = 10_000;
export const RANGE_MAX = 26 * PER_LETTER; // índices válidos: 0 … 259999

/** Índice -> "A0026". */
export function formatRangeNumber(index: number) {
  const i = Math.min(Math.max(Math.floor(Number(index) || 0), 0), RANGE_MAX - 1);
  return `${String.fromCharCode(65 + Math.floor(i / PER_LETTER))}${String(i % PER_LETTER).padStart(4, '0')}`;
}

/**
 * "A0026", "a26", "A-26" o "26" -> 26. Sin letra se asume A. Devuelve null si no es un número del rango.
 * Así "A25" (la última factura en papel) equivale a A0025.
 */
export function parseRangeNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v < RANGE_MAX ? v : null;
  const m = /^\s*([A-Za-z])?\s*-?\s*(\d{1,4})\s*$/.exec(String(v ?? ''));
  if (!m) return null;
  const letter = (m[1] ?? 'A').toUpperCase().charCodeAt(0) - 65;
  return letter * PER_LETTER + parseInt(m[2], 10);
}

/** Letra y consecutivo dentro de la letra, para guardar en columnas prefix/seq. */
export function splitRangeNumber(index: number) {
  const s = formatRangeNumber(index);
  return { prefix: s[0], seq: index % PER_LETTER, number: s };
}

/** SQL que convierte un número guardado como texto tipo A0026 en su índice (o NULL si no es del rango). */
export const RANGE_INDEX_SQL = (col: string) =>
  `CASE WHEN ${col} ~ '^[A-Z][0-9]{4}$' THEN (ascii(substr(${col}, 1, 1)) - 65) * ${PER_LETTER} + substr(${col}, 2)::int END`;
