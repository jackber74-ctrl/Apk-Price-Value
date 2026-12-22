import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { handle } from '@/lib/acc/api';
import { getRun, postRun, setCune, updateRun, voidRun } from '@/lib/nomina';

type Ctx = { params: Promise<{ id: string }> };
async function user() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  return (await requireFeature(uid, 'save')) ?? uid;
}

export async function GET(_req: Request, ctx: Ctx) {
  const uid = await user();
  if (uid instanceof NextResponse) return uid;
  const run = await getRun(uid, Number((await ctx.params).id));
  return run ? NextResponse.json({ run }) : jsonError('La nómina no existe.', 404);
}

/** Guarda las novedades { lines: [{ employee_id, nov }], notes } y recalcula. */
export async function PUT(req: Request, ctx: Ctx) {
  const uid = await user();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  const id = Number((await ctx.params).id);
  if (b.cune !== undefined) return handle(() => setCune(uid, id, Number(b.employee_id), String(b.cune)));
  return handle(() => updateRun(uid, id, b));
}

/** Contabiliza la nómina (requiere el modo avanzado). */
export async function POST(_req: Request, ctx: Ctx) {
  const uid = await user();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'advanced');
  if (denied) return denied;
  const id = Number((await ctx.params).id);
  return handle(() => postRun(uid, id));
}

/** Borrador: lo borra. Contabilizada: anula el comprobante y vuelve a borrador. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await user();
  if (uid instanceof NextResponse) return uid;
  const id = Number((await ctx.params).id);
  return handle(() => voidRun(uid, id));
}
