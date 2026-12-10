import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { InvoiceError, setInvoiceStatus } from '@/lib/sales-invoice-server';

type Ctx = { params: Promise<{ id: string }> };

/** Marca la factura como pagada o pendiente, o la anula. Una factura emitida no se edita ni se borra. */
export async function PATCH(req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isFinite(id)) return jsonError('Factura no válida.', 404);
  try {
    const row = await setInvoiceStatus(uid, id, await req.json().catch(() => ({})));
    return NextResponse.json({ row });
  } catch (e) {
    if (e instanceof InvoiceError) return jsonError(e.message);
    throw e;
  }
}
