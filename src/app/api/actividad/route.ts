import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { listActivity } from '@/lib/team';
import { activityLabel, activityRef } from '@/lib/team-core';

/** Historial de cambios del negocio: quién hizo qué y cuándo (?antes= para paginar, ?quien= para filtrar). */
export async function GET(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const sp = new URL(req.url).searchParams;
  const antes = sp.get('antes');
  const rows = await listActivity(uid, 200, antes && !Number.isNaN(Date.parse(antes)) ? antes : undefined);
  return NextResponse.json({
    rows: rows.map((r) => ({ id: r.id, who: r.actor ?? 'Persona eliminada', mine: r.actor_id === uid, what: activityLabel(r.method, r.path), ref: activityRef(r.path), path: r.path, at: r.created_at })),
  });
}
