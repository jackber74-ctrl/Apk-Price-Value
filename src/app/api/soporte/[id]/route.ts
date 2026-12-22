import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { setSupportDoc } from '@/lib/soporte';

type Ctx = { params: Promise<{ id: string }> };

/** { status: 'Anulado' } o { dian_cuds } (cuando lo transmites en la DIAN o con tu proveedor). */
export async function PATCH(req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  const id = Number((await ctx.params).id);
  return handle(() => setSupportDoc(uid, id, b));
}
