import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { customerHistory } from '@/lib/customers-server';

type Ctx = { params: Promise<{ id: string }> };

/** Cotizaciones y facturas de un cliente. */
export async function GET(_req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isFinite(id)) return jsonError('El cliente no existe.', 404);
  return NextResponse.json(await customerHistory(uid, id));
}
