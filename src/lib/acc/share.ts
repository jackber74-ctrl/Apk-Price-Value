// Enlace de solo lectura para el contador: ve informes, la revisión y descarga el paquete, sin poder cambiar nada.
import { createHash, randomBytes } from 'node:crypto';
import { query } from '../db';
import { AccError } from './server';

const hash = (t: string) => createHash('sha256').update(t).digest('hex');

export type Share = { id: number; name: string; expires_at: string; revoked: boolean; last_used: string | null; created_at: string };

export const listShares = (uid: number) =>
  query<Share>('SELECT id, name, expires_at, revoked, last_used, created_at FROM acc_shares WHERE user_id = $1 ORDER BY created_at DESC', [uid]);

/** Crea el enlace. El token solo se muestra esta vez. */
export async function createShare(uid: number, name: string, days: number) {
  const [{ n }] = await query<{ n: number }>('SELECT COUNT(*)::int AS n FROM acc_shares WHERE user_id = $1 AND NOT revoked AND expires_at > now()', [uid]);
  if (n >= 10) throw new AccError('Tienes 10 enlaces activos: quita alguno antes de crear otro.');
  const token = `cnt_${randomBytes(24).toString('base64url')}`;
  const d = Math.min(Math.max(Math.round(days) || 90, 1), 366);
  await query(`INSERT INTO acc_shares (user_id, name, token_hash, expires_at) VALUES ($1, $2, $3, now() + ($4 || ' days')::interval)`,
    [uid, String(name ?? '').trim().slice(0, 80) || 'Mi contador', hash(token), String(d)]);
  return token;
}

export async function revokeShare(uid: number, id: number) {
  await query('UPDATE acc_shares SET revoked = true WHERE id = $1 AND user_id = $2', [id, uid]);
}

/** Dueño del enlace, o null si no existe, venció o se quitó. */
export async function resolveShare(token: string): Promise<{ uid: number; name: string } | null> {
  if (!/^cnt_[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [r] = await query<{ user_id: number; name: string }>(
    `UPDATE acc_shares SET last_used = now() WHERE token_hash = $1 AND NOT revoked AND expires_at > now() RETURNING user_id, name`, [hash(token)]);
  return r ? { uid: r.user_id, name: r.name } : null;
}
