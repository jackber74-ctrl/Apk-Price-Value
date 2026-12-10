import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, handle, idParam } from '@/lib/acc/api';
import { payPurchase, voidPurchase } from '@/lib/acc/purchases';

type Ctx = { params: Promise<{ id: string }> };

/** Registra un pago: { amount?, account?, date? } (sin amount, paga el saldo). */
export async function POST(req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('La compra no existe.', 404);
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ paid: await payPurchase(uid, id, body) }));
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('La compra no existe.', 404);
  return handle(async () => { await voidPurchase(uid, id); return { ok: true }; });
}
