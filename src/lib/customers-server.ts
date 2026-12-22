// Clientes: ficha, historial (cotizaciones, facturas, saldo) y guardado automático desde la factura.
import { query } from './db';
import { cleanDoc, propagatePerson, syncDirectorySafe } from './links';
import type { InvoiceParty } from './sales-invoice';

export type CustomerStats = {
  id: number; cotizaciones: number; cotizado_abierto: number; facturas: number; facturado: number; saldo: number; vencido: number; ultima: string | null;
};

const FINAL_CONSUMER_DOC = '222222222222';

/** Resumen por cliente: cuántas cotizaciones y facturas tiene, cuánto le has facturado y cuánto te debe. */
export async function customerStats(uid: number, today: string): Promise<CustomerStats[]> {
  return query<CustomerStats>(
    `SELECT c.id,
       (SELECT COUNT(*) FROM estimates e WHERE e.user_id = $1 AND e.customer_id = c.id)::int AS cotizaciones,
       (SELECT COALESCE(SUM(total), 0) FROM estimates e WHERE e.user_id = $1 AND e.customer_id = c.id AND e.status IN ('Borrador', 'Enviada', 'Aprobada'))::float AS cotizado_abierto,
       COUNT(i.id) FILTER (WHERE i.status <> 'Anulada')::int AS facturas,
       COALESCE(SUM(i.total) FILTER (WHERE i.status <> 'Anulada'), 0)::float AS facturado,
       COALESCE(SUM(i.total - i.paid) FILTER (WHERE i.status = 'Emitida'), 0)::float AS saldo,
       COALESCE(SUM(i.total - i.paid) FILTER (WHERE i.status = 'Emitida' AND i.due_date < $2), 0)::float AS vencido,
       GREATEST(MAX(i.issue_date), (SELECT MAX(issue_date) FROM estimates e WHERE e.user_id = $1 AND e.customer_id = c.id))::text AS ultima
     FROM customers c LEFT JOIN sales_invoices i ON i.user_id = $1 AND i.customer_id = c.id
     WHERE c.user_id = $1 GROUP BY c.id`,
    [uid, today],
  );
}

/** Cotizaciones y facturas de un cliente, de la más nueva a la más vieja. */
export async function customerHistory(uid: number, id: number) {
  const [estimates, invoices] = await Promise.all([
    query<{ id: number; number: string; title: string; status: string; issue_date: string; total: number }>(
      `SELECT id, number, title, status, issue_date::text AS issue_date, total::float AS total FROM estimates WHERE user_id = $1 AND customer_id = $2 ORDER BY issue_date DESC, id DESC`, [uid, id]),
    query<{ id: number; number: string; status: string; issue_date: string; due_date: string; total: number; paid: number }>(
      `SELECT id, number, status, issue_date::text AS issue_date, due_date::text AS due_date, total::float AS total, paid::float AS paid FROM sales_invoices WHERE user_id = $1 AND customer_id = $2 ORDER BY issue_date DESC, id DESC`, [uid, id]),
  ]);
  return { estimates, invoices };
}

/**
 * Guarda en «Mis clientes» el cliente escrito en una factura: si ya existe (mismo documento o, sin documento, mismo nombre)
 * completa sus datos; si no, lo crea. Devuelve su id. El consumidor final no se guarda.
 */
export async function saveCustomerFromParty(uid: number, p: InvoiceParty, customerId: number | null): Promise<number | null> {
  const name = (p.name ?? '').trim();
  const doc = cleanDoc(p.doc);
  if (!name || doc === FINAL_CONSUMER_DOC || /^consumidor final$/i.test(name)) return customerId;
  let id = customerId;
  if (id) {
    const [own] = await query<{ id: number }>('SELECT id FROM customers WHERE id = $1 AND user_id = $2', [id, uid]);
    if (!own) id = null;
  }
  if (!id && doc) {
    const [m] = await query<{ id: number }>(`SELECT id FROM customers WHERE user_id = $1 AND upper(regexp_replace(doc, '[\\s.\\-]', '', 'g')) = $2 ORDER BY id LIMIT 1`, [uid, doc]);
    id = m?.id ?? null;
  }
  if (!id) {
    const [m] = await query<{ id: number }>(`SELECT id FROM customers WHERE user_id = $1 AND lower(trim(name)) = lower($2) AND (doc = '' OR $3 = '') ORDER BY id LIMIT 1`, [uid, name, doc]);
    id = m?.id ?? null;
  }
  if (id) {
    // Solo llena o corrige con lo que viene escrito; un campo vacío en la factura no borra el dato guardado.
    await query(
      `UPDATE customers SET name = $3, doc = COALESCE(NULLIF($4, ''), doc), phone = COALESCE(NULLIF($5, ''), phone),
         email = COALESCE(NULLIF($6, ''), email), address = COALESCE(NULLIF($7, ''), address)
       WHERE id = $1 AND user_id = $2`,
      [id, uid, name, (p.doc ?? '').trim(), (p.phone ?? '').trim(), (p.email ?? '').trim(), (p.address ?? '').trim()]);
    await propagatePerson(uid, 'customers', id).catch(() => null);
  } else {
    const [c] = await query<{ id: number }>(
      `INSERT INTO customers (user_id, name, doc, phone, email, address) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [uid, name, (p.doc ?? '').trim(), (p.phone ?? '').trim(), (p.email ?? '').trim(), (p.address ?? '').trim()]);
    id = c.id;
    await syncDirectorySafe(uid);
  }
  return id;
}
