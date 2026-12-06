import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, handle, idParam } from '@/lib/acc/api';
import { deleteAccount, saveAccount } from '@/lib/acc/server';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('Cuenta no válida.', 404);
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ row: await saveAccount(uid, body, id) }));
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('Cuenta no válida.', 404);
  return handle(async () => { await deleteAccount(uid, id); return { ok: true }; });
}
