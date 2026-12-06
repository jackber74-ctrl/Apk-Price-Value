import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { addMove, deleteMove } from '@/lib/acc/inventory';

/** Entrada o ajuste manual: { item_id, qty (negativa = salida), unit_cost, date, counter, description }. */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const body = await req.json().catch(() => ({}));
  return handle(async () => addMove(uid, body), 201);
}

export async function DELETE(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = parseInt(new URL(req.url).searchParams.get('id') ?? '0', 10);
  return handle(async () => (await deleteMove(uid, id), { ok: true }));
}
