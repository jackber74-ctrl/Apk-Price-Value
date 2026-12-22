import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { syncInvoices } from '@/lib/acc/server';
import { InvoiceError, issueInvoice, listInvoices, loadConfig } from '@/lib/sales-invoice-server';

/** Historial de facturas de venta (simples, no electrónicas) y la configuración de numeración. */
export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const [rows, config] = await Promise.all([listInvoices(uid), loadConfig(uid)]);
  return NextResponse.json({ rows, config });
}

/** Emite una factura con el siguiente consecutivo. */
export async function POST(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  try {
    const row = await issueInvoice(uid, await req.json().catch(() => ({})));
    // Con contabilidad, la factura, el abono o la anulación quedan contabilizados al instante (recibo de caja incluido).
    if (!(await requireFeature(uid, 'advanced'))) await syncInvoices(uid).catch(() => null);
    return NextResponse.json({ row }, { status: 201 });
  } catch (e) {
    if (e instanceof InvoiceError) return jsonError(e.message);
    throw e;
  }
}
