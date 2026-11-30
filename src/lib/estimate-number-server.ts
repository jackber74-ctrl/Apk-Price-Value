// Numeración de cotizaciones en el rango A0000 … Z9999, propio de cada cuenta.
// El número lo asigna el servidor al guardar una cotización nueva, dentro de una transacción que bloquea
// la fila del usuario: dos guardados al mismo tiempo nunca reciben el mismo número.
import { pool, query } from './db';
import { RANGE_INDEX_SQL, RANGE_MAX, formatRangeNumber, parseRangeNumber } from './numbering';

const MAX_USED_SQL = `SELECT COALESCE(MAX(${RANGE_INDEX_SQL('number')}), -1)::int AS max FROM estimates WHERE user_id = $1`;

export class EstimateNumberError extends Error {}

/** Índice del siguiente número de cotización (nunca uno ya usado). */
export async function nextEstimateIndex(uid: number) {
  const [u] = await query<{ est_range_next: number }>('SELECT est_range_next FROM users WHERE id = $1', [uid]);
  const [m] = await query<{ max: number }>(MAX_USED_SQL, [uid]);
  return Math.max(u?.est_range_next ?? 0, (m?.max ?? -1) + 1);
}

/** Fija a mano el siguiente número ("A0100"). Si ya se usó uno mayor, sigue desde el mayor. */
export async function setNextEstimate(uid: number, v: unknown) {
  const index = parseRangeNumber(v);
  if (index == null) throw new EstimateNumberError('Escribe un número como A0000 (una letra y hasta cuatro dígitos).');
  await query('UPDATE users SET est_range_next = $2 WHERE id = $1', [uid, index]);
  return nextEstimateIndex(uid);
}

/** Inserta la cotización con el siguiente número del rango. `row` ya viene limpio (cleanRow). */
export async function createEstimate(uid: number, row: Record<string, unknown>) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const {
      rows: [u],
    } = await client.query('SELECT est_range_next FROM users WHERE id = $1 FOR UPDATE', [uid]);
    const {
      rows: [m],
    } = await client.query(MAX_USED_SQL, [uid]);
    const index = Math.max(Number(u?.est_range_next ?? 0), Number(m.max) + 1);
    if (index >= RANGE_MAX) throw new EstimateNumberError('Se acabó el rango de numeración de cotizaciones (Z9999).');
    const data: Record<string, unknown> = { ...row, number: formatRangeNumber(index) };
    const cols = Object.keys(data);
    const {
      rows: [created],
    } = await client.query(
      `INSERT INTO estimates (user_id${cols.map((c) => `, ${c}`).join('')}) VALUES ($1${cols.map((_, i) => `, $${i + 2}`).join('')}) RETURNING *`,
      [uid, ...cols.map((c) => data[c])],
    );
    await client.query('UPDATE users SET est_range_next = $2 WHERE id = $1', [uid, index + 1]);
    await client.query('COMMIT');
    return created;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
