import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { handle } from '@/lib/acc/api';
import { deleteEmployee, saveEmployee } from '@/lib/nomina';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const b = await req.json().catch(() => ({}));
  const id = Number((await ctx.params).id);
  return handle(() => saveEmployee(uid, b, id));
}

/** Borra al empleado; si ya tiene nóminas, lo deja retirado. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const id = Number((await ctx.params).id);
  return handle(() => deleteEmployee(uid, id));
}
