import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { currentUserId, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { BIZ_COOKIE, TeamError, acceptInvite, actingMembership, invite, listTeam, logActivity, myBusinesses, peekInvite, removeMember, setRole } from '@/lib/team';
import { ROLE_INFO } from '@/lib/team-core';

// El equipo siempre es el del negocio propio de la persona (sesión), nunca el del negocio en que está trabajando.

/** Negocios en los que puede trabajar, el actual, su rol y (si es dueño) su equipo. ?invitacion=token muestra una invitación. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get('invitacion');
  if (token) {
    const inv = await peekInvite(token);
    if (!inv) return jsonError('La invitación no existe o ya la quitaron.', 404);
    return NextResponse.json({ business: inv.business, role: inv.role, roleLabel: ROLE_INFO[inv.role].label, roleDetail: ROLE_INFO[inv.role].detail });
  }
  const uid = await currentUserId();
  if (!uid) return jsonError('Inicia sesión para continuar.', 401);
  const m = await actingMembership(uid);
  const acting = m && m !== 'gone' ? m : null;
  const { own, others } = await myBusinesses(uid);
  const canTeam = !(await requireFeature(uid, 'save'));
  return NextResponse.json({
    own, others, canTeam,
    current: acting ? { owner_id: acting.owner_id, business: acting.business, role: acting.role } : { ...own },
    gone: m === 'gone',
    team: canTeam ? await listTeam(uid) : [],
  });
}

export async function POST(req: Request) {
  const uid = await currentUserId();
  if (!uid) return jsonError('Inicia sesión para continuar.', 401);
  const b = await req.json().catch(() => ({}));
  try {
    switch (b.accion) {
      case 'cambiar': {
        const owner = Number(b.negocio);
        const store = await cookies();
        if (!owner || owner === uid) {
          store.delete(BIZ_COOKIE);
          return NextResponse.json({ ok: true });
        }
        const { others } = await myBusinesses(uid);
        if (!others.some((o) => o.owner_id === owner)) return jsonError('No tienes acceso a ese negocio.', 403);
        store.set(BIZ_COOKIE, String(owner), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 400 });
        return NextResponse.json({ ok: true });
      }
      case 'aceptar': {
        const inv = await acceptInvite(uid, String(b.token ?? ''));
        await logActivity(inv.owner_id, uid, 'POST', '/api/equipo/aceptar');
        (await cookies()).set(BIZ_COOKIE, String(inv.owner_id), { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 60 * 60 * 24 * 400 });
        return NextResponse.json({ ok: true, business: inv.business, role: inv.role });
      }
    }
    const denied = await requireFeature(uid, 'save');
    if (denied) return denied;
    if (b.accion === 'invitar') {
      const token = await invite(uid, String(b.nombre ?? ''), String(b.rol ?? ''));
      await logActivity(uid, uid, 'POST', '/api/equipo');
      return NextResponse.json({ token }, { status: 201 });
    }
    if (b.accion === 'rol') {
      await setRole(uid, Number(b.id), String(b.rol ?? ''));
      await logActivity(uid, uid, 'POST', '/api/equipo');
      return NextResponse.json({ ok: true });
    }
    return jsonError('Acción no válida.');
  } catch (e) {
    if (e instanceof TeamError) return jsonError(e.message);
    throw e;
  }
}

export async function DELETE(req: Request) {
  const uid = await currentUserId();
  if (!uid) return jsonError('Inicia sesión para continuar.', 401);
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!id) return jsonError('Falta la persona.');
  await removeMember(uid, id);
  await logActivity(uid, uid, 'DELETE', `/api/equipo/${id}`);
  return NextResponse.json({ ok: true });
}
