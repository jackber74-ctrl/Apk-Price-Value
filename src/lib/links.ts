// Módulos vinculados: un solo directorio de clientes y proveedores, la cadena de documentos
// (cotización → factura → comprobantes → banco) y los productos de la calculadora en el inventario.
import type { PoolClient } from 'pg';
import { pool, query } from './db';

type Db = { query: PoolClient['query'] };

// ---------- Directorio único ----------
type Customer = { id: number; name: string; doc: string; doc_type: string; person_type: string; email: string; phone: string; address: string; city: string };
type Supplier = { id: number; name: string; phone: string; city: string };
type Third = {
  id: number; name: string; doc: string; doc_type: string; kind: string; person_type: string; email: string; phone: string; address: string; city: string;
  customer_id: number | null; supplier_id: number | null;
};

export const cleanDoc = (s: unknown) => String(s ?? '').replace(/[\s.\-]/g, '').toUpperCase();
export const sameName = (a: unknown, b: unknown) =>
  String(a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** ¿Son la misma persona? Por documento si ambos lo tienen; si no, por nombre. */
export function samePerson(a: { name: string; doc?: string }, b: { name: string; doc?: string }) {
  const da = cleanDoc(a.doc);
  const db = cleanDoc(b.doc);
  if (da && db) return da === db;
  return sameName(a.name, b.name);
}

/** Tipo de persona del cotizador (natural | juridica) ↔ el de contabilidad (define retenciones). */
export const thirdPerson = (customerPerson: string, current = 'natural_declarante') =>
  customerPerson === 'juridica' ? 'juridica' : current === 'juridica' ? 'natural_declarante' : current || 'natural_declarante';
export const customerPerson = (thirdPersonType: string) => (thirdPersonType === 'juridica' ? 'juridica' : 'natural');

/**
 * Enlaza clientes del cotizador, proveedores y terceros de la contabilidad, y crea lo que falte en cada lado.
 * Idempotente. Quien se borra en un módulo queda marcado para no volver a crearse allí.
 */
export async function syncDirectory(uid: number, db: Db = pool()) {
  const out = { enlazados: 0, creados: 0 };
  const { rows: customers } = await db.query<Customer & { skip_third: boolean }>('SELECT * FROM customers WHERE user_id = $1 ORDER BY id', [uid]);
  const { rows: suppliers } = await db.query<Supplier & { skip_third: boolean }>('SELECT * FROM suppliers WHERE user_id = $1 ORDER BY id', [uid]);
  const { rows: thirds } = await db.query<Third & { skip_customer: boolean; skip_supplier: boolean }>('SELECT * FROM acc_thirds WHERE user_id = $1 ORDER BY id', [uid]);
  const linkedC = new Set(thirds.map((t) => t.customer_id).filter(Boolean));
  const linkedS = new Set(thirds.map((t) => t.supplier_id).filter(Boolean));

  // 1. Clientes del cotizador → terceros.
  for (const c of customers) {
    if (linkedC.has(c.id) || c.skip_third) continue;
    const t = thirds.find((x) => !x.customer_id && !x.skip_customer && samePerson(x, c));
    if (t) {
      await db.query('UPDATE acc_thirds SET customer_id = $3 WHERE id = $1 AND user_id = $2', [t.id, uid, c.id]);
      t.customer_id = c.id;
      out.enlazados++;
    } else {
      const { rows: [row] } = await db.query(
        `INSERT INTO acc_thirds (user_id, doc_type, doc, name, kind, email, phone, address, city, person_type, customer_id)
         VALUES ($1, $2, $3, $4, 'Cliente', $5, $6, $7, $8, $9, $10) RETURNING *`,
        [uid, c.doc_type || 'CC', cleanDoc(c.doc), c.name, c.email, c.phone, c.address, c.city, thirdPerson(c.person_type), c.id]);
      thirds.push(row);
      out.creados++;
    }
    linkedC.add(c.id);
  }
  // 2. Terceros tipo cliente → clientes del cotizador.
  for (const t of thirds) {
    if (t.kind !== 'Cliente' || t.customer_id || t.skip_customer) continue;
    const c = customers.find((x) => !linkedC.has(x.id) && !x.skip_third && samePerson(x, t));
    let id = c?.id;
    if (!id) {
      const { rows: [row] } = await db.query(
        `INSERT INTO customers (user_id, name, doc, doc_type, person_type, email, phone, address, city) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [uid, t.name, t.doc, t.doc_type || 'CC', customerPerson(t.person_type), t.email, t.phone, t.address, t.city]);
      id = row.id as number;
      out.creados++;
    } else out.enlazados++;
    await db.query('UPDATE acc_thirds SET customer_id = $3 WHERE id = $1 AND user_id = $2', [t.id, uid, id]);
    t.customer_id = id;
    linkedC.add(id);
  }
  // 3. Proveedores (calculadora avanzada / insumos) → terceros.
  for (const s of suppliers) {
    if (linkedS.has(s.id) || s.skip_third) continue;
    const t = thirds.find((x) => !x.supplier_id && !x.skip_supplier && sameName(x.name, s.name));
    if (t) {
      await db.query('UPDATE acc_thirds SET supplier_id = $3 WHERE id = $1 AND user_id = $2', [t.id, uid, s.id]);
      t.supplier_id = s.id;
      out.enlazados++;
    } else {
      const { rows: [row] } = await db.query(
        `INSERT INTO acc_thirds (user_id, doc_type, name, kind, phone, city, person_type, supplier_id) VALUES ($1, 'NIT', $2, 'Proveedor', $3, $4, 'juridica', $5) RETURNING *`,
        [uid, s.name, s.phone, s.city, s.id]);
      thirds.push(row);
      out.creados++;
    }
    linkedS.add(s.id);
  }
  // 4. Terceros tipo proveedor → proveedores.
  for (const t of thirds) {
    if (t.kind !== 'Proveedor' || t.supplier_id || t.skip_supplier) continue;
    const s = suppliers.find((x) => !linkedS.has(x.id) && !x.skip_third && sameName(x.name, t.name));
    let id = s?.id;
    if (!id) {
      const { rows: [row] } = await db.query('INSERT INTO suppliers (user_id, name, phone, city) VALUES ($1, $2, $3, $4) RETURNING id', [uid, t.name, t.phone, t.city]);
      id = row.id as number;
      out.creados++;
    } else out.enlazados++;
    await db.query('UPDATE acc_thirds SET supplier_id = $3 WHERE id = $1 AND user_id = $2', [t.id, uid, id]);
    t.supplier_id = id;
    linkedS.add(id);
  }
  return out;
}

/** syncDirectory en una transacción, de a una por cuenta (dos pantallas abiertas no duplican personas). Nunca lanza error. */
export async function syncDirectorySafe(uid: number) {
  const c = await pool().connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [uid]);
    const r = await syncDirectory(uid, c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    console.error('[directorio]', (e as Error).message);
    return null;
  } finally {
    c.release();
  }
}

/** Copia los cambios de una persona a su pareja en el otro módulo. */
export async function propagatePerson(uid: number, table: string, id: number) {
  if (table === 'customers') {
    const [c] = await query<Customer>('SELECT * FROM customers WHERE id = $1 AND user_id = $2', [id, uid]);
    if (!c) return;
    await query(
      `UPDATE acc_thirds SET name = $3, doc = $4, doc_type = $5, email = $6, phone = $7, address = $8, city = $9,
         person_type = CASE WHEN $10 = 'juridica' THEN 'juridica' WHEN person_type = 'juridica' THEN 'natural_declarante' ELSE person_type END
       WHERE user_id = $1 AND customer_id = $2`,
      [uid, id, c.name, cleanDoc(c.doc), c.doc_type || 'CC', c.email, c.phone, c.address, c.city, c.person_type]);
  } else if (table === 'suppliers') {
    const [s] = await query<Supplier>('SELECT * FROM suppliers WHERE id = $1 AND user_id = $2', [id, uid]);
    if (s) await query('UPDATE acc_thirds SET name = $3, phone = $4, city = $5 WHERE user_id = $1 AND supplier_id = $2', [uid, id, s.name, s.phone, s.city]);
  } else if (table === 'acc_thirds') {
    const [t] = await query<Third>('SELECT * FROM acc_thirds WHERE id = $1 AND user_id = $2', [id, uid]);
    if (!t) return;
    if (t.customer_id)
      await query(`UPDATE customers SET name = $3, doc = $4, doc_type = $5, email = $6, phone = $7, address = $8, city = $9, person_type = $10 WHERE id = $2 AND user_id = $1`,
        [uid, t.customer_id, t.name, t.doc, t.doc_type, t.email, t.phone, t.address, t.city, customerPerson(t.person_type)]);
    if (t.supplier_id) await query('UPDATE suppliers SET name = $3, phone = $4, city = $5 WHERE id = $2 AND user_id = $1', [uid, t.supplier_id, t.name, t.phone, t.city]);
  }
}

/** Antes de borrar en un módulo: la pareja del otro módulo se queda, pero no vuelve a crear la borrada. */
export async function beforeDeletePerson(uid: number, table: string, id: number) {
  if (table === 'customers') await query('UPDATE acc_thirds SET skip_customer = true WHERE user_id = $1 AND customer_id = $2', [uid, id]);
  else if (table === 'suppliers') await query('UPDATE acc_thirds SET skip_supplier = true WHERE user_id = $1 AND supplier_id = $2', [uid, id]);
  else if (table === 'acc_thirds') {
    const [t] = await query<Third>('SELECT customer_id, supplier_id FROM acc_thirds WHERE id = $1 AND user_id = $2', [id, uid]);
    if (t?.customer_id) await query('UPDATE customers SET skip_third = true WHERE id = $1 AND user_id = $2', [t.customer_id, uid]);
    if (t?.supplier_id) await query('UPDATE suppliers SET skip_third = true WHERE id = $1 AND user_id = $2', [t.supplier_id, uid]);
  }
}
export const PERSON_TABLES = ['customers', 'suppliers', 'acc_thirds'];

// ---------- Inventario conectado a la calculadora ----------
/**
 * Crea en el inventario los productos (no servicios) y los insumos de la calculadora que aún no estén,
 * y enlaza los que ya existen con el mismo nombre. Así la factura descuenta unidades y registra el costo real.
 */
export async function linkInventory(uid: number) {
  const out = { creados: 0, enlazados: 0 };
  const items = await query<{ id: number; name: string; product_id: number | null; supply_id: number | null }>('SELECT id, name, product_id, supply_id FROM acc_items WHERE user_id = $1', [uid]);
  const products = await query<{ id: number; name: string; kind: string }>(`SELECT id, name, kind FROM products WHERE user_id = $1 AND kind <> 'Servicio'`, [uid]);
  const supplies = await query<{ id: number; name: string; unit: string }>('SELECT id, name, unit FROM supplies WHERE user_id = $1', [uid]);
  const take = async (col: 'product_id' | 'supply_id', src: { id: number; name: string; unit?: string }, account: string) => {
    if (items.some((i) => i[col] === src.id)) return;
    const found = items.find((i) => sameName(i.name, src.name));
    if (found) {
      if (!found[col]) {
        await query(`UPDATE acc_items SET ${col} = $3 WHERE id = $1 AND user_id = $2`, [found.id, uid, src.id]);
        found[col] = src.id;
        out.enlazados++;
      }
      return;
    }
    const [row] = await query<{ id: number }>(
      `INSERT INTO acc_items (user_id, name, unit, inv_account, ${col}) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, lower(name)) DO NOTHING RETURNING id`,
      [uid, src.name.trim().slice(0, 200), (src.unit || 'und').slice(0, 20), account, src.id]);
    if (row) {
      items.push({ id: row.id, name: src.name, product_id: col === 'product_id' ? src.id : null, supply_id: col === 'supply_id' ? src.id : null });
      out.creados++;
    }
  };
  for (const p of products) await take('product_id', p, '143505');
  for (const s of supplies) await take('supply_id', s, '140505');
  return out;
}

// ---------- Trazabilidad ----------
export type TrailNode = { kind: string; label: string; number: string; date: string; total: number | null; status: string; href: string };
const ENTRY_LABEL: Record<string, string> = {
  factura: 'Asiento de la factura', pago: 'Recibo de caja', 'factura-anulada': 'Nota de anulación', inventario: 'Costo de venta',
  compra: 'Asiento de la compra', 'pago-compra': 'Comprobante de egreso', banco: 'Movimiento de banco',
};

type EntryLite = { id: number; number: string; entry_date: string; total: number; status: string; source: string; source_ref: string | null };
const entryNode = (e: EntryLite): TrailNode => ({
  kind: 'comprobante', label: ENTRY_LABEL[e.source] ?? 'Comprobante', number: e.number, date: e.entry_date, total: Number(e.total), status: e.status,
  href: `/app/contabilidad/comprobantes?id=${e.id}`,
});

async function entriesWhere(uid: number, cond: string, params: unknown[]) {
  return query<EntryLite>(
    `SELECT id, type || seq AS number, entry_date::text AS entry_date, total, status, source, source_ref FROM acc_entries
     WHERE user_id = $1 AND (${cond}) ORDER BY entry_date, id`, [uid, ...params]);
}
async function bankNodes(uid: number, entryIds: number[]): Promise<TrailNode[]> {
  if (!entryIds.length) return [];
  const rows = await query<{ id: number; line_date: string; description: string; amount: number; account_code: string }>(
    `SELECT b.id, b.line_date::text AS line_date, b.description, b.amount, b.account_code FROM acc_bank_lines b
     WHERE b.user_id = $1 AND b.status = 'conciliado' AND (b.entry_id = ANY($2::int[]) OR b.match_line_id IN (SELECT id FROM acc_lines WHERE entry_id = ANY($2::int[])))
     ORDER BY b.line_date, b.id`, [uid, entryIds]);
  return rows.map((b) => ({ kind: 'banco', label: 'Conciliado en banco', number: b.account_code, date: b.line_date, total: Number(b.amount), status: b.description.slice(0, 60), href: '/app/contabilidad/bancos' }));
}

async function invoiceChain(uid: number, invoiceIds: number[]): Promise<TrailNode[]> {
  const out: TrailNode[] = [];
  for (const id of invoiceIds) {
    const [inv] = await query<{ id: number; number: string; issue_date: string; total: number; status: string; dian_number: string; dian_date: string | null }>(
      'SELECT id, number, issue_date::text AS issue_date, total, status, dian_number, dian_date::text AS dian_date FROM sales_invoices WHERE id = $1 AND user_id = $2', [id, uid]);
    if (!inv) continue;
    out.push({ kind: 'factura', label: 'Factura de venta', number: inv.number, date: inv.issue_date, total: Number(inv.total), status: inv.status, href: `/app/facturacion?id=${inv.id}` });
    if (inv.dian_number) out.push({ kind: 'dian', label: 'Factura electrónica DIAN', number: inv.dian_number, date: inv.dian_date ?? '', total: null, status: 'Emitida', href: `/app/facturacion?id=${inv.id}` });
    const ref = String(inv.id);
    const entries = await entriesWhere(uid, `(source IN ('factura', 'factura-anulada') AND source_ref = $2) OR (source = 'pago' AND source_ref LIKE $3) OR (source = 'inventario' AND source_ref IN ($4, $5))`,
      [ref, `${ref}:%`, `f:${ref}`, `fa:${ref}`]);
    out.push(...entries.map(entryNode));
    out.push(...(await bankNodes(uid, entries.map((e) => e.id))));
  }
  return out;
}

async function purchaseChain(uid: number, id: number): Promise<TrailNode[]> {
  const [p] = await query<{ id: number; number: string; doc_date: string; total: number; status: string }>(
    'SELECT id, number, doc_date::text AS doc_date, total, status FROM acc_purchases WHERE id = $1 AND user_id = $2', [id, uid]);
  if (!p) return [];
  const entries = await entriesWhere(uid, `(source = 'compra' AND source_ref = $2) OR (source = 'pago-compra' AND source_ref LIKE $3)`, [String(id), `${id}:%`]);
  return [
    { kind: 'compra', label: 'Compra o gasto', number: p.number || `#${p.id}`, date: p.doc_date, total: Number(p.total), status: p.status, href: `/app/contabilidad/compras?id=${p.id}` },
    ...entries.map(entryNode),
    ...(await bankNodes(uid, entries.map((e) => e.id))),
  ];
}

/** Todos los documentos relacionados con uno: de la cotización al banco, en orden. */
export async function trail(uid: number, kind: string, id: number): Promise<TrailNode[]> {
  let estimateId: number | null = null;
  let invoiceIds: number[] = [];
  if (kind === 'comprobante') {
    const [e] = await query<EntryLite>('SELECT id, type || seq AS number, entry_date::text AS entry_date, total, status, source, source_ref FROM acc_entries WHERE id = $1 AND user_id = $2', [id, uid]);
    if (!e) return [];
    const ref = e.source_ref ?? '';
    if (['factura', 'factura-anulada', 'pago'].includes(e.source)) invoiceIds = [parseInt(ref, 10)];
    else if (e.source === 'inventario' && /^fa?:/.test(ref)) invoiceIds = [parseInt(ref.split(':')[1], 10)];
    else if (e.source === 'compra' || e.source === 'pago-compra') return purchaseChain(uid, parseInt(ref, 10));
    else return [entryNode(e), ...(await bankNodes(uid, [e.id]))];
    if (!Number.isFinite(invoiceIds[0])) return [entryNode(e)];
    kind = 'factura';
    id = invoiceIds[0];
  }
  if (kind === 'compra') return purchaseChain(uid, id);
  if (kind === 'factura') {
    const [inv] = await query<{ estimate_id: number | null }>('SELECT estimate_id FROM sales_invoices WHERE id = $1 AND user_id = $2', [id, uid]);
    if (!inv) return [];
    estimateId = inv.estimate_id;
    invoiceIds = [id];
  }
  if (kind === 'cotizacion') estimateId = id;
  const out: TrailNode[] = [];
  if (estimateId) {
    const [est] = await query<{ id: number; number: string; issue_date: string; total: number; status: string }>(
      'SELECT id, number, issue_date::text AS issue_date, total, status FROM estimates WHERE id = $1 AND user_id = $2', [estimateId, uid]);
    if (est) {
      out.push({ kind: 'cotizacion', label: 'Cotización', number: est.number, date: est.issue_date, total: Number(est.total), status: est.status, href: `/app/cotizador?id=${est.id}` });
      if (kind === 'cotizacion') invoiceIds = (await query<{ id: number }>('SELECT id FROM sales_invoices WHERE user_id = $1 AND estimate_id = $2 ORDER BY id', [uid, estimateId])).map((r) => r.id);
    }
  }
  out.push(...(await invoiceChain(uid, invoiceIds)));
  return out;
}
