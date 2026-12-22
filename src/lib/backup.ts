// Copia de seguridad completa de una cuenta y su restauración.
// El archivo es JSON comprimido (gzip) y firmado con AUTH_SECRET: solo se restaura en la misma cuenta y sin cambios.
// Se restauran los mismos ids, así todos los vínculos (cotización → factura → comprobantes → banco) quedan iguales.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import type { PoolClient } from 'pg';
import { pool, query } from './db';

export const BACKUP_FORMAT = 'apk-price-value-respaldo';
export const BACKUP_VERSION = 1;

/** Tablas en orden de dependencias (para insertar); se borran al revés. acc_lines va por su comprobante. */
export const BACKUP_TABLES = [
  'suppliers', 'supplies', 'supply_quotes', 'fixed_costs', 'workers', 'equipment', 'products', 'recipe_items', 'process_steps', 'quotes',
  'customers', 'estimates', 'sales_invoices', 'invoices',
  'acc_accounts', 'acc_cost_centers', 'acc_thirds', 'acc_entries', 'acc_lines', 'acc_purchases', 'acc_rules', 'acc_bank_lines',
  'acc_recurring', 'acc_obligations', 'acc_schedules', 'acc_items', 'acc_stock_moves', 'employees', 'payroll_runs', 'support_docs', 'pos_closings',
] as const;
/** Datos de la cuenta que se guardan (nunca correo, contraseña, plan ni pagos). */
export const USER_COLUMNS = [
  'name', 'logo', 'brand_color', 'biz_nit', 'biz_phone', 'biz_email', 'biz_address', 'biz_pay_info', 'inv_prefix', 'inv_next', 'inv_regime', 'inv_iva_rate',
  'inv_resolution', 'inv_footer', 'acc_settings', 'acc_locked_until', 'acc_close_marks', 'payroll_settings', 'ds_config', 'inv_range_next', 'est_range_next',
];

export class BackupError extends Error {}

type Backup = { format: string; version: number; user_id: number; created_at: string; data: Record<string, Record<string, unknown>[]>; firma?: string };

function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new BackupError('Falta AUTH_SECRET en el servidor.');
  return s;
}
export const signBackup = (b: Omit<Backup, 'firma'>, key = secret()) =>
  createHmac('sha256', `respaldo:${key}`).update(JSON.stringify({ format: b.format, version: b.version, user_id: b.user_id, created_at: b.created_at, data: b.data })).digest('hex');

export async function createBackup(uid: number): Promise<{ bytes: Uint8Array; counts: Record<string, number> }> {
  const data: Record<string, Record<string, unknown>[]> = {};
  const [u] = await query(`SELECT ${USER_COLUMNS.join(', ')} FROM users WHERE id = $1`, [uid]);
  data.users = u ? [u] : [];
  data.settings = await query('SELECT * FROM settings WHERE user_id = $1', [uid]);
  for (const t of BACKUP_TABLES) {
    data[t] = t === 'acc_lines'
      ? await query('SELECT l.* FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id WHERE e.user_id = $1 ORDER BY l.id', [uid])
      : await query(`SELECT * FROM ${t} WHERE user_id = $1 ORDER BY id`, [uid]);
  }
  // Los valores se pasan por JSON antes de firmar, para que la firma sea la del archivo tal como queda.
  const body = JSON.parse(JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, user_id: uid, created_at: new Date().toISOString(), data })) as Backup;
  body.firma = signBackup(body);
  const counts = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v.length]));
  return { bytes: gzipSync(strToU8(JSON.stringify(body)), { level: 6 }), counts };
}

/** Lee y valida un archivo de copia. No toca la base de datos. */
export function readBackup(uid: number, bytes: Uint8Array): Backup {
  let b: Backup;
  try {
    const raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes;
    b = JSON.parse(strFromU8(raw));
  } catch {
    throw new BackupError('El archivo no es una copia de seguridad de Apk Price Value.');
  }
  if (b?.format !== BACKUP_FORMAT || typeof b.data !== 'object' || !b.data) throw new BackupError('El archivo no es una copia de seguridad de Apk Price Value.');
  if (b.version > BACKUP_VERSION) throw new BackupError('La copia es de una versión más nueva de la app.');
  if (b.user_id !== uid) throw new BackupError('Esta copia es de otra cuenta. Solo se puede restaurar en la cuenta que la descargó.');
  const expected = signBackup(b);
  const got = String(b.firma ?? '');
  if (got.length !== expected.length || !timingSafeEqual(Buffer.from(got), Buffer.from(expected))) throw new BackupError('La copia fue modificada o es de otro servidor; no se puede restaurar.');
  return b;
}

export function backupSummary(b: Backup) {
  return { created_at: b.created_at, counts: Object.fromEntries(Object.entries(b.data).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])) };
}

async function columnsOf(c: PoolClient, table: string) {
  const { rows } = await c.query<{ column_name: string; data_type: string }>(
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1`, [table]);
  return new Map(rows.map((r) => [r.column_name, r.data_type]));
}

async function insertRows(c: PoolClient, table: string, rows: Record<string, unknown>[], uid: number) {
  if (!rows.length) return 0;
  const types = await columnsOf(c, table);
  const cols = [...types.keys()].filter((k) => rows.some((r) => k in r) || (k === 'user_id' && types.has('user_id')));
  const value = (r: Record<string, unknown>, k: string) => {
    if (k === 'user_id') return uid;
    const v = r[k];
    if (v === undefined) return null;
    if (v !== null && typeof v === 'object' && /json/.test(types.get(k) ?? '')) return JSON.stringify(v);
    return v;
  };
  const per = Math.max(1, Math.floor(30000 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const params: unknown[] = [];
    const tuples = chunk.map((r) => `(${cols.map((k) => { params.push(value(r, k)); return `$${params.length}`; }).join(', ')})`);
    await c.query(`INSERT INTO ${table} (${cols.map((k) => `"${k}"`).join(', ')}) VALUES ${tuples.join(', ')}`, params);
  }
  return rows.length;
}

/**
 * Reemplaza todos los datos de la cuenta por los de la copia, en una sola transacción (si algo falla, no cambia nada).
 * No toca el correo, la contraseña, el plan, los pagos, las claves de facturación electrónica ni los tokens de la API.
 */
export async function restoreBackup(uid: number, b: Backup) {
  const c = await pool().connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [uid]);
    // Borrar en orden inverso (acc_lines se va con sus comprobantes).
    for (const t of [...BACKUP_TABLES].reverse()) {
      if (t === 'acc_lines') continue;
      await c.query(`DELETE FROM ${t} WHERE user_id = $1`, [uid]);
    }
    await c.query('DELETE FROM settings WHERE user_id = $1', [uid]);
    const restored: Record<string, number> = {};
    const u = b.data.users?.[0];
    if (u) {
      const sets = USER_COLUMNS.filter((k) => k in u);
      if (sets.length) {
        await c.query(`UPDATE users SET ${sets.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [uid, ...sets.map((k) => (k === 'acc_settings' ? JSON.stringify(u[k] ?? {}) : u[k]))]);
      }
    }
    restored.settings = await insertRows(c, 'settings', b.data.settings ?? [], uid);
    for (const t of BACKUP_TABLES) {
      const rows = (b.data[t] ?? []) as Record<string, unknown>[];
      if (t === 'acc_lines') {
        // Cada línea debe ser de un comprobante de esta misma copia.
        const entries = new Set((b.data.acc_entries ?? []).map((e) => e.id));
        restored[t] = await insertRows(c, t, rows.filter((l) => entries.has(l.entry_id as number)).map(({ user_id: _u, ...l }) => l), uid);
        continue;
      }
      restored[t] = await insertRows(c, t, rows, uid);
    }
    await c.query('COMMIT');
    return restored;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    if (e instanceof BackupError) throw e;
    const msg = (e as Error).message;
    if (/duplicate key|unique/i.test(msg)) throw new BackupError('La copia no coincide con esta base de datos (hay datos con los mismos números). No se cambió nada.');
    throw new BackupError(`No se pudo restaurar, no se cambió nada: ${msg}`);
  } finally {
    c.release();
  }
}
