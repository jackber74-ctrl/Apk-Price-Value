import { query } from './db';
import { DEFAULT_SETTINGS, type Settings } from './pricing';

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];

/** Configuración de precios de la fila guardada, con los valores por defecto donde falten. */
export function normalizeSettings(row: Record<string, unknown> | undefined): Settings {
  const out = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
  if (!row) return out as Settings;
  for (const k of KEYS) {
    const d = DEFAULT_SETTINGS[k];
    const v = row[k];
    if (v == null || v === '') continue;
    if (typeof d === 'number') {
      const x = Number(v);
      if (Number.isFinite(x)) out[k] = x;
    } else if (typeof d === 'boolean') out[k] = v === true || v === 'true';
    else out[k] = String(v).slice(0, 200);
  }
  return out as Settings;
}

export async function loadPricingSettings(uid: number) {
  const [row] = await query('SELECT * FROM settings WHERE user_id = $1', [uid]);
  return normalizeSettings(row);
}
