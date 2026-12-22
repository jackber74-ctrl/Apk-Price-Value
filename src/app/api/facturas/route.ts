import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { AccError, assertPeriodOpen, syncInvoices } from '@/lib/acc/server';
import { query } from '@/lib/db';
import { saveCustomerFromParty } from '@/lib/customers-server';
import { InvoiceError, issueInvoice, listInvoices, loadConfig, setInvoiceStatus } from '@/lib/sales-invoice-server';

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
    const body = await req.json().catch(() => ({}));
    const replaces = Number(body.replaces_id) || null;
    if (replaces) {
      const [old] = await query<{ status: string }>('SELECT status FROM sales_invoices WHERE id = $1 AND user_id = $2', [replaces, uid]);
      if (!old || old.status === 'Anulada') return jsonError('La factura que quieres corregir no existe o ya está anulada.');
    }
    try {
      await assertPeriodOpen(uid, /^\d{4}-\d{2}-\d{2}/.test(String(body.issue_date)) ? String(body.issue_date) : new Date().toISOString().slice(0, 10));
    } catch (e) {
      if (e instanceof AccError) return jsonError(e.message);
      throw e;
    }
    let row = await issueInvoice(uid, body);
    // El cliente escrito en la factura queda guardado (o actualizado) en «Mis clientes».
    if (body.save_customer !== false) {
      const cid = await saveCustomerFromParty(uid, row.customer, row.customer_id).catch(() => null);
      if (cid && cid !== row.customer_id) {
        [row] = await query<typeof row>('UPDATE sales_invoices SET customer_id = $3 WHERE id = $1 AND user_id = $2 RETURNING *', [row.id, uid, cid]);
      }
    }
    // Corregir = la nueva reemplaza a la anterior, que queda anulada con el motivo (la contabilidad hace la nota crédito).
    let replaced = null;
    if (replaces) replaced = await setInvoiceStatus(uid, replaces, { status: 'Anulada', void_reason: `Corregida: la reemplaza la factura ${row.number}` });
    // Con contabilidad, la factura, el abono o la anulación quedan contabilizados al instante (recibo de caja incluido).
    if (!(await requireFeature(uid, 'advanced'))) await syncInvoices(uid).catch(() => null);
    return NextResponse.json({ row, replaced }, { status: 201 });
  } catch (e) {
    if (e instanceof InvoiceError) return jsonError(e.message);
    throw e;
  }
}
