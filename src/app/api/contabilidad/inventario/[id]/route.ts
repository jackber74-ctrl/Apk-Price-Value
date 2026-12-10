import { NextResponse } from 'next/server';
import { accUser, handle, idParam } from '@/lib/acc/api';
import { deleteItem, saveItem } from '@/lib/acc/inventory';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'Producto no válido.' }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ row: await saveItem(uid, body, id) }));
}

/** Borra el producto; si ya tiene movimientos lo archiva. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return NextResponse.json({ error: 'Producto no válido.' }, { status: 400 });
  return handle(async () => deleteItem(uid, id));
}
