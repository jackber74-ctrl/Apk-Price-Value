import { pool, query } from './db';
import { PER_LETTER, RANGE_MAX, splitRangeNumber } from './numbering';
import {
  INVOICE_STATUSES, PAYMENT_FORMS, PAYMENT_MEANS, addDays, cleanConfig, cleanItems, invoiceProblem, invoiceTotals, isDate, paidAmount,
  type InvoiceConfig, type InvoiceParty, type InvoiceSeller, type SalesInvoice,
} from './sales-invoice';

const CONFIG_COLS = 'inv_range_next, inv_regime, inv_iva_rate, inv_resolution, inv_footer';
type ConfigRow = { inv_range_next: number; inv_regime: string; inv_iva_rate: number; inv_resolution: string; inv_footer: string };

const toConfig = (r: ConfigRow): InvoiceConfig =>
  cleanConfig({ next: r.inv_range_next, regime: r.inv_regime, iva_rate: r.inv_iva_rate, resolution: r.inv_resolution, footer: r.inv_footer });

/**
 * Índice siguiente al mayor ya usado en el rango A0000 … Z9999. Cuenta también las facturas del formato
 * anterior con prefijo de una letra (A26 = A0026), para no repetir un número que ya salió.
 */
const MAX_USED_SQL = `SELECT COALESCE(MAX((ascii(prefix) - 65) * ${PER_LETTER} + seq), -1)::int AS max
  FROM sales_invoices WHERE user_id = $1 AND prefix ~ '^[A-Z]$' AND seq BETWEEN 0 AND ${PER_LETTER - 1}`;

/** La configuración con el siguiente consecutivo real (nunca uno ya usado). */
export async function loadConfig(uid: number): Promise<InvoiceConfig> {
  const [r] = await query<ConfigRow>(`SELECT ${CONFIG_COLS} FROM users WHERE id = $1`, [uid]);
  const cfg = toConfig(r);
  const [m] = await query<{ max: number }>(MAX_USED_SQL, [uid]);
  return { ...cfg, next: Math.max(cfg.next, (m?.max ?? -1) + 1) };
}

export async function saveConfig(uid: number, body: Record<string, unknown>) {
  const c = cleanConfig(body);
  await query(
    `UPDATE users SET inv_range_next = $2, inv_regime = $3, inv_iva_rate = $4, inv_resolution = $5, inv_footer = $6 WHERE id = $1`,
    [uid, c.next, c.regime, c.iva_rate, c.resolution, c.footer],
  );
  return loadConfig(uid);
}

export const listInvoices = (uid: number) =>
  query<SalesInvoice>('SELECT * FROM sales_invoices WHERE user_id = $1 ORDER BY issue_date DESC, id DESC', [uid]);

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
const party = (o: unknown): InvoiceParty => {
  const p = (o ?? {}) as Record<string, unknown>;
  return { name: text(p.name, 200), doc: text(p.doc, 40), phone: text(p.phone, 40), email: text(p.email, 120), address: text(p.address, 200) };
};
const ownedId = async (table: 'customers' | 'estimates', v: unknown, uid: number) => {
  const id = parseInt(String(v), 10);
  if (!Number.isFinite(id)) return null;
  const found = await query(`SELECT 1 FROM ${table} WHERE id = $1 AND user_id = $2`, [id, uid]);
  return found.length ? id : null;
};

export class InvoiceError extends Error {}

/**
 * Emite una factura: toma el siguiente número del rango (A0000, A0001…) dentro de una transacción (bloqueando la fila del usuario
 * para que dos clics seguidos no repitan número) y copia los datos del negocio tal como están hoy.
 */
export async function issueInvoice(uid: number, b: Record<string, unknown>): Promise<SalesInvoice> {
  const items = cleanItems(b.items).filter((i) => i.name);
  const customer = party(b.customer);
  const customerId = await ownedId('customers', b.customer_id, uid);
  const estimateId = await ownedId('estimates', b.estimate_id, uid);
  const issue = isDate(b.issue_date) ? String(b.issue_date).slice(0, 10) : new Date().toISOString().slice(0, 10);
  const form = PAYMENT_FORMS.includes(b.payment_form as never) ? String(b.payment_form) : 'Contado';
  const means = PAYMENT_MEANS.includes(b.payment_means as never) ? String(b.payment_means) : 'Efectivo';
  let due = isDate(b.due_date) ? String(b.due_date).slice(0, 10) : issue;
  if (form === 'Contado' || due < issue) due = form === 'Contado' ? issue : addDays(issue, 30);

  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const {
      rows: [u],
    } = await client.query(
      `SELECT name, biz_nit, biz_phone, biz_email, biz_address, ${CONFIG_COLS} FROM users WHERE id = $1 FOR UPDATE`,
      [uid],
    );
    const cfg = toConfig(u);
    const seller: InvoiceSeller = {
      name: text(u.name, 200), doc: text(u.biz_nit, 40), phone: text(u.biz_phone, 40), email: text(u.biz_email, 120), address: text(u.biz_address, 200),
      regime: cfg.regime, resolution: cfg.resolution, footer: cfg.footer,
    };
    const problem = invoiceProblem({ customer, items, seller });
    if (problem) throw new InvoiceError(problem);

    const {
      rows: [m],
    } = await client.query(MAX_USED_SQL, [uid]);
    const index = Math.max(cfg.next, m.max + 1);
    if (index >= RANGE_MAX) throw new InvoiceError('Se acabó el rango de numeración (Z9999).');
    const { prefix, seq, number } = splitRangeNumber(index);
    const t = invoiceTotals(items, Number(b.discount_pct), b.iva_pct == null ? cfg.iva_rate : Number(b.iva_pct), cfg.regime);
    const paid = paidAmount(b.paid, t.total, form);

    const {
      rows: [row],
    } = await client.query(
      `INSERT INTO sales_invoices (user_id, estimate_id, customer_id, customer, seller, prefix, seq, number, issue_date, due_date,
         payment_form, payment_means, items, discount_pct, iva_pct, subtotal, discount, iva, total, notes, paid, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22) RETURNING *`,
      [
        uid, estimateId, customerId, JSON.stringify(customer), JSON.stringify(seller), prefix, seq, number, issue, due,
        form, means, JSON.stringify(items), Math.min(Math.max(Number(b.discount_pct) || 0, 0), 100), t.iva_pct, t.subtotal, t.discount, t.iva, t.total,
        text(b.notes, 2000), paid, paid >= t.total ? 'Pagada' : 'Emitida',
      ],
    );
    await client.query('UPDATE users SET inv_range_next = $2 WHERE id = $1', [uid, index + 1]);
    await client.query('COMMIT');
    return row as SalesInvoice;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Solo cambia el pago o el estado: registrar lo pagado (abonos), marcar pagada o pendiente, o anular.
 * El contenido de la factura no se toca y una factura anulada ya no cambia.
 */
export async function setInvoiceStatus(uid: number, id: number, b: Record<string, unknown>) {
  if (b.dian !== undefined) return setDianInfo(uid, id, (b.dian ?? {}) as Record<string, unknown>);
  if (b.paid !== undefined && b.status === undefined) {
    const [cur] = await query<{ total: number }>(`SELECT total FROM sales_invoices WHERE id = $1 AND user_id = $2 AND status <> 'Anulada'`, [id, uid]);
    if (!cur) throw new InvoiceError('La factura no existe o ya está anulada.');
    const paid = paidAmount(b.paid, Number(cur.total), 'Crédito');
    const [row] = await query<SalesInvoice>(
      `UPDATE sales_invoices SET paid = $3, status = CASE WHEN $3 >= total THEN 'Pagada' ELSE 'Emitida' END
       WHERE id = $1 AND user_id = $2 AND status <> 'Anulada' RETURNING *`,
      [id, uid, paid],
    );
    return row;
  }
  const status = String(b.status ?? '');
  if (!INVOICE_STATUSES.includes(status as never)) throw new InvoiceError('Estado no válido.');
  const reason = text(b.void_reason, 300);
  if (status === 'Anulada' && !reason) throw new InvoiceError('Escribe el motivo de la anulación.');
  const [row] = await query<SalesInvoice>(
    `UPDATE sales_invoices SET status = $3, void_reason = CASE WHEN $3 = 'Anulada' THEN $4 ELSE void_reason END,
       paid = CASE WHEN $3 = 'Pagada' THEN total WHEN $3 = 'Emitida' THEN 0 ELSE paid END
     WHERE id = $1 AND user_id = $2 AND status <> 'Anulada' RETURNING *`,
    [id, uid, status, reason],
  );
  if (!row) throw new InvoiceError('La factura no existe o ya está anulada.');
  return row;
}

/**
 * Guarda (o borra, si llega vacío) el número y el CUFE de la factura electrónica que se hizo a mano en el
 * Facturador Gratuito de la DIAN con los datos de esta factura. No cambia nada más de la factura.
 */
export async function setDianInfo(uid: number, id: number, d: Record<string, unknown>) {
  const number = text(d.number, 40).toUpperCase();
  const cufe = text(d.cufe, 200).replace(/\s/g, '');
  if (cufe && !/^[0-9a-fA-F]{20,200}$/.test(cufe)) throw new InvoiceError('El CUFE solo tiene letras de la a a la f y números (cópialo completo del PDF o del correo de la DIAN).');
  const date = number || cufe ? (isDate(d.date) ? String(d.date).slice(0, 10) : new Date().toISOString().slice(0, 10)) : null;
  const [row] = await query<SalesInvoice>(
    `UPDATE sales_invoices SET dian_number = $3, dian_cufe = $4, dian_date = $5
     WHERE id = $1 AND user_id = $2 AND status <> 'Anulada' RETURNING *`,
    [id, uid, number, cufe.toLowerCase(), date],
  );
  if (!row) throw new InvoiceError('La factura no existe o ya está anulada.');
  return row;
}
