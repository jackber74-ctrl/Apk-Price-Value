import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, handle, idParam } from '@/lib/acc/api';
import { deleteRecurring, processRecurring, runRecurringNow, saveRecurring } from '@/lib/acc/auto';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('No existe.', 404);
  const body = await req.json().catch(() => ({}));
  return handle(async () => {
    const row = await saveRecurring(uid, body, id);
    await processRecurring(uid);
    return { row };
  });
}

/** Registrar ya la próxima fecha. */
export async function POST(_req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('No existe.', 404);
  return handle(async () => { await runRecurringNow(uid, id); return { ok: true }; });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('No existe.', 404);
  await deleteRecurring(uid, id);
  return NextResponse.json({ ok: true });
}
