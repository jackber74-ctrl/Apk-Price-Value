import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, handle, idParam } from '@/lib/acc/api';
import { cleanEntryInput, getEntry, updateEntry, voidEntry } from '@/lib/acc/server';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  const row = id ? await getEntry(uid, id) : null;
  if (!row) return jsonError('El comprobante no existe.', 404);
  return NextResponse.json({ row });
}

export async function PUT(req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('El comprobante no existe.', 404);
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ row: await getEntry(uid, await updateEntry(uid, id, cleanEntryInput(body))) }));
}

/** Anula (no borra) el comprobante. */
export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('El comprobante no existe.', 404);
  return handle(async () => { await voidEntry(uid, id); return { row: await getEntry(uid, id) }; });
}
