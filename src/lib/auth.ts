import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { COOKIE, mwMark, verifySession } from './session';
import { NOT_LOGGED, roleAllows } from './team-core';

export async function currentUserId() {
  const store = await cookies();
  return verifySession(store.get(COOKIE)?.value);
}

/** Ruta y método de la petición, solo si los puso el middleware (el navegador no puede falsificarlos). */
async function trustedRequest(): Promise<{ path: string; method: string } | null> {
  const h = await headers();
  const mark = h.get('x-apv-mw');
  if (!mark || mark !== (await mwMark())) return null;
  return { path: h.get('x-apv-path') ?? '', method: (h.get('x-apv-method') ?? 'GET').toUpperCase() };
}

/**
 * Devuelve el id del negocio con el que se trabaja, o una respuesta 401/403 lista para retornar.
 * Si la persona entró al negocio de otro (equipo), devuelve el id del dueño y revisa que su rol
 * permita la petición. Cada escritura queda en el historial de cambios.
 * `as` sirve a las rutas que no pasan por el middleware y quieren aplicar el equipo (p. ej. el perfil).
 */
export async function requireUser(as?: { path: string; method: string }): Promise<number | NextResponse> {
  const uid = await currentUserId();
  if (!uid) return NextResponse.json({ error: 'Inicia sesión para continuar.' }, { status: 401 });
  const req = as ?? (await trustedRequest());
  if (!req) return uid; // rutas de la cuenta propia (/api/account, /api/auth): siempre la persona misma
  const { actingMembership, logActivity } = await import('./team');
  const m = await actingMembership(uid);
  if (m === 'gone') return NextResponse.json({ error: 'Ya no tienes acceso a ese negocio. Vuelve al tuyo desde el menú.', code: 'team_gone' }, { status: 403 });
  if (m && !roleAllows(m.role, req.method, req.path)) {
    return NextResponse.json({ error: 'Tu rol en este negocio no permite hacer esto. Pídeselo al dueño.', code: 'team_role' }, { status: 403 });
  }
  const owner = m ? m.owner_id : uid;
  if (req.method !== 'GET' && req.method !== 'HEAD' && !NOT_LOGGED.includes(req.path)) await logActivity(owner, uid, req.method, req.path);
  return owner;
}

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}
