import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { credsFor, providerError } from '@/lib/einvoice-server';
import { validateBill } from '@/lib/factus';
import { buildFactusBill, buyerProblems, invoiceTotals, type Buyer, type IssueOptions } from '@/lib/einvoice';
import type { SalesInvoice } from '@/lib/sales-invoice';

type Ctx = { params: Promise<{ id: string }> };
const MEANS: Record<string, string> = { Efectivo: '10', Transferencia: '47', Tarjeta: '48', 'Nequi / Daviplata': '47', Otro: '1' };

/**
 * Emite ante la DIAN (con el proveedor conectado en Mi cuenta) una factura ya hecha en Facturación.
 * El número y el CUFE que devuelve quedan guardados en la factura.
 */
export async function POST(_req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const id = Number((await ctx.params).id);
  const [f] = await query<SalesInvoice & { dian_number: string }>('SELECT * FROM sales_invoices WHERE id = $1 AND user_id = $2', [id, uid]);
  if (!f) return jsonError('La factura no existe.', 404);
  if (f.status === 'Anulada') return jsonError('La factura está anulada.');
  if (f.dian_number) return jsonError(`Esta factura ya tiene número DIAN (${f.dian_number}).`, 409);
  const [cust] = f.customer_id ? await query<Buyer>('SELECT * FROM customers WHERE id = $1 AND user_id = $2', [f.customer_id, uid]) : [];
  const buyer: Buyer | null = cust ? { ...cust, name: cust.name || f.customer.name, doc: cust.doc || f.customer.doc } : null;

  const r = await credsFor(uid);
  if (r instanceof NextResponse) return r;
  const { s, c } = r;
  const opts: IssueOptions = { payment_form: f.payment_form === 'Crédito' ? '2' : '1', payment_method: MEANS[f.payment_means] ?? '1', due_date: String(f.due_date).slice(0, 10) };
  const est = { number: f.number, items: f.items, discount_pct: Number(f.discount_pct), iva_pct: Number(f.iva_pct), notes: f.notes };
  const problems = buyer ? buyerProblems(buyer) : ['Guardar el cliente en Mis clientes con sus datos completos (tipo de documento, municipio, correo)'];
  if (!s.numbering_range_id) problems.push('Resolución de numeración (en Mi cuenta → Facturación electrónica)');
  if (!s.iva_responsable && est.iva_pct > 0) problems.push('Quitar el IVA: en tu configuración no eres responsable de IVA');
  if (problems.length) return NextResponse.json({ error: `Falta: ${problems.join('; ')}.`, problems }, { status: 400 });

  let inv: { id: number };
  try {
    [inv] = await query<{ id: number }>(
      `INSERT INTO invoices (user_id, sales_invoice_id, customer_id, provider, sandbox, status, total) VALUES ($1, $2, $3, 'factus', $4, 'pending', $5) RETURNING id`,
      [uid, f.id, f.customer_id, s.sandbox, invoiceTotals(est, s).total]);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') return jsonError('Esta factura ya se está emitiendo. Espera un momento y recarga.', 409);
    throw e;
  }
  const payload = buildFactusBill(est, buyer!, s, opts, s.sandbox ? `APV-F${f.id}-P${inv.id}` : `APV-F${f.id}`);
  try {
    const bill = await validateBill(c, payload);
    await query(`UPDATE invoices SET status = 'issued', number = $2, cufe = $3, qr_url = $4, public_url = $5, request = $6, response = $7, error = '' WHERE id = $1`,
      [inv.id, bill.number, bill.cufe, bill.qr_url, bill.public_url, JSON.stringify(payload), JSON.stringify(bill.raw)]);
    // En pruebas no se marca la factura: el número de prueba no vale ante la DIAN.
    const [row] = s.sandbox
      ? [f]
      : await query<SalesInvoice>(`UPDATE sales_invoices SET dian_number = $3, dian_cufe = $4, dian_date = CURRENT_DATE WHERE id = $1 AND user_id = $2 RETURNING *`, [f.id, uid, bill.number, bill.cufe]);
    return NextResponse.json({ row, electronic: { number: bill.number, cufe: bill.cufe, qr_url: bill.qr_url, public_url: bill.public_url, sandbox: s.sandbox } }, { status: 201 });
  } catch (e) {
    const resp = providerError(e);
    const msg = ((await resp.clone().json()) as { error: string }).error;
    await query(`UPDATE invoices SET status = 'error', request = $2, error = $3 WHERE id = $1`, [inv.id, JSON.stringify(payload), msg.slice(0, 2000)]);
    return resp;
  }
}
