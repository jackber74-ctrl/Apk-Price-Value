// Equipo del negocio: invitaciones, a qué negocio entra cada persona y el historial de cambios.
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { query } from './db';
import { ROLES, type Role } from './team-core';

export const BIZ_COOKIE = 'apv_biz';
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

export type Membership = { id: number; owner_id: number; role: Role; business: string };

/** El negocio en el que la persona trabaja ahora (si eligió uno que no es el suyo). */
export async function actingMembership(uid: number): Promise<Membership | null | 'gone'> {
  const raw = (await cookies()).get(BIZ_COOKIE)?.value;
  const owner = Number(raw);
  if (!owner || owner === uid) return null;
  const [m] = await query<Membership>(
    `SELECT t.id, t.owner_id, t.role, u.name AS business FROM team_members t JOIN users u ON u.id = t.owner_id
     WHERE t.owner_id = $1 AND t.member_id = $2 AND NOT t.revoked`, [owner, uid]);
  return m ?? 'gone';
}

export async function logActivity(owner: number, actor: number, method: string, path: string) {
  await query('INSERT INTO activity_log (owner_id, actor_id, method, path) VALUES ($1, $2, $3, $4)', [owner, actor, method, path.slice(0, 300)]).catch(() => {});
}

export async function listActivity(owner: number, limit = 200, before?: string) {
  return query<{ id: number; actor: string | null; actor_id: number | null; method: string; path: string; created_at: string }>(
    `SELECT a.id, u.name AS actor, a.actor_id, a.method, a.path, a.created_at FROM activity_log a LEFT JOIN users u ON u.id = a.actor_id
     WHERE a.owner_id = $1 AND ($3::timestamptz IS NULL OR a.created_at < $3) ORDER BY a.created_at DESC LIMIT $2`,
    [owner, Math.min(Math.max(limit, 1), 500), before ?? null]);
}

export async function listTeam(owner: number) {
  return query<{ id: number; name: string; role: Role; member: string | null; email: string | null; accepted_at: string | null; created_at: string }>(
    `SELECT t.id, t.name, t.role, u.name AS member, u.email, t.accepted_at, t.created_at FROM team_members t LEFT JOIN users u ON u.id = t.member_id
     WHERE t.owner_id = $1 AND NOT t.revoked ORDER BY t.created_at`, [owner]);
}

export class TeamError extends Error {}

export async function invite(owner: number, name: string, role: string) {
  if (!ROLES.includes(role as Role)) throw new TeamError('Elige un rol.');
  const [{ n }] = await query<{ n: number }>('SELECT COUNT(*)::int AS n FROM team_members WHERE owner_id = $1 AND NOT revoked', [owner]);
  if (n >= 20) throw new TeamError('Tu equipo ya tiene 20 personas. Quita a alguien para invitar a otra.');
  const token = `inv_${randomBytes(24).toString('base64url')}`;
  await query('INSERT INTO team_members (owner_id, name, role, token_hash) VALUES ($1, $2, $3, $4)', [owner, name.trim().slice(0, 80) || 'Invitado', role, hash(token)]);
  return token;
}

export async function setRole(owner: number, id: number, role: string) {
  if (!ROLES.includes(role as Role)) throw new TeamError('Elige un rol.');
  await query('UPDATE team_members SET role = $3 WHERE id = $1 AND owner_id = $2', [id, owner, role]);
}

export async function removeMember(owner: number, id: number) {
  await query('UPDATE team_members SET revoked = true, token_hash = NULL WHERE id = $1 AND owner_id = $2', [id, owner]);
}

/** Datos de la invitación para mostrarla antes de aceptar. */
export async function peekInvite(token: string) {
  const [r] = await query<{ id: number; owner_id: number; business: string; role: Role; member_id: number | null }>(
    `SELECT t.id, t.owner_id, u.name AS business, t.role, t.member_id FROM team_members t JOIN users u ON u.id = t.owner_id
     WHERE t.token_hash = $1 AND NOT t.revoked`, [hash(token)]);
  return r ?? null;
}

export async function acceptInvite(uid: number, token: string) {
  const inv = await peekInvite(token);
  if (!inv) throw new TeamError('La invitación no existe o ya la quitaron.');
  if (inv.owner_id === uid) throw new TeamError('Esa invitación es de tu propio negocio: envíasela a la persona que quieres invitar.');
  if (inv.member_id && inv.member_id !== uid) throw new TeamError('Esta invitación ya la usó otra persona.');
  await query('UPDATE team_members SET revoked = true, token_hash = NULL WHERE owner_id = $1 AND member_id = $2 AND id <> $3', [inv.owner_id, uid, inv.id]);
  await query('UPDATE team_members SET member_id = $2, accepted_at = COALESCE(accepted_at, now()), token_hash = NULL WHERE id = $1', [inv.id, uid]);
  return inv;
}

/** Negocios en los que la persona puede trabajar (el suyo primero). */
export async function myBusinesses(uid: number) {
  const own = await query<{ name: string }>('SELECT name FROM users WHERE id = $1', [uid]);
  const others = await query<{ owner_id: number; business: string; role: Role }>(
    `SELECT t.owner_id, u.name AS business, t.role FROM team_members t JOIN users u ON u.id = t.owner_id
     WHERE t.member_id = $1 AND NOT t.revoked ORDER BY u.name`, [uid]);
  return { own: { owner_id: uid, business: own[0]?.name || 'Mi negocio', role: null as Role | null }, others };
}
