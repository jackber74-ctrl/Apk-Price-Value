// Documento soporte (Res. DIAN 000167 de 2021): lo expide quien compra a una persona que no está obligada a facturar.
import { query } from './db';
import { AccError, assertPeriodOpen } from './acc/server';

export type DsConfig = { prefix: string; next: number; resolution: string; range_from: number; range_to: number; valid_to: string };
export const DEFAULT_DS: DsConfig = { prefix: 'DS', next: 1, resolution: '', range_from: 1, range_to: 1000, valid_to: '' };
export type SupportDoc = {
  id: number; purchase_id: number | null; number: string; issue_date: string; seller: Record<string, string>; buyer: Record<string, string>;
  lines: { description: string; base: number }[]; subtotal: number; retefuente: number; reteiva: number; reteica: number; total: number; status: string; dian_cuds: string; created_at: string;
};
const COLS = `id, purchase_id, number, issue_date::text, seller, buyer, lines, subtotal::float, retefuente::float, reteiva::float, reteica::float, total::float, status, dian_cuds, created_at`;

export async function loadDsConfig(uid: number): Promise<DsConfig> {
  const [r] = await query<{ c: Partial<DsConfig> }>('SELECT ds_config AS c FROM users WHERE id = $1', [uid]);
  return { ...DEFAULT_DS, ...(r?.c ?? {}) };
}
export async function saveDsConfig(uid: number, b: Record<string, unknown>) {
  const int = (v: unknown, d: number) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);
  const c: DsConfig = {
    prefix: String(b.prefix ?? 'DS').replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'DS',
    next: int(b.next, 1), resolution: String(b.resolution ?? '').trim().slice(0, 200),
    range_from: int(b.range_from, 1), range_to: int(b.range_to, 1000),
    valid_to: /^\d{4}-\d{2}-\d{2}$/.test(String(b.valid_to)) ? String(b.valid_to) : '',
  };
  await query('UPDATE users SET ds_config = $2 WHERE id = $1', [uid, JSON.stringify(c)]);
  return c;
}

export const listSupportDocs = (uid: number) => query<SupportDoc>(`SELECT ${COLS} FROM support_docs WHERE user_id = $1 ORDER BY issue_date DESC, id DESC LIMIT 500`, [uid]);

/** Crea el documento soporte de una compra registrada, con el siguiente número del rango. */
export async function createFromPurchase(uid: number, purchaseId: number) {
  const [p] = await query<{ id: number; doc_date: string; lines: { description: string; base: number; iva_pct: number }[]; subtotal: number; iva: number; retefuente: number; reteiva: number; reteica: number; total: number; status: string;
    t_name: string | null; t_doc: string | null; t_doc_type: string | null; t_address: string | null; t_city: string | null; t_phone: string | null; t_email: string | null }>(
    `SELECT p.id, p.doc_date::text, p.lines, p.subtotal::float, p.iva::float, p.retefuente::float, p.reteiva::float, p.reteica::float, p.total::float, p.status,
            t.name AS t_name, t.doc AS t_doc, t.doc_type AS t_doc_type, t.address AS t_address, t.city AS t_city, t.phone AS t_phone, t.email AS t_email
     FROM acc_purchases p LEFT JOIN acc_thirds t ON t.id = p.third_id WHERE p.id = $1 AND p.user_id = $2`, [purchaseId, uid]);
  if (!p) throw new AccError('La compra no existe.');
  if (p.status === 'Anulada') throw new AccError('La compra está anulada.');
  if (!p.t_name || !p.t_doc) throw new AccError('La compra necesita el proveedor con su nombre y documento.');
  if (p.iva > 0) throw new AccError('Esta compra tiene IVA: quien cobra IVA debe darte factura. El documento soporte es para quien no está obligado a facturar.');
  await assertPeriodOpen(uid, p.doc_date);
  const [exists] = await query<{ id: number }>(`SELECT id FROM support_docs WHERE user_id = $1 AND purchase_id = $2 AND status <> 'Anulado'`, [uid, purchaseId]);
  if (exists) return { id: exists.id, existed: true };
  const cfg = await loadDsConfig(uid);
  const [u] = await query<{ name: string; biz_nit: string; biz_address: string; biz_phone: string; biz_email: string }>('SELECT name, biz_nit, biz_address, biz_phone, biz_email FROM users WHERE id = $1', [uid]);
  if (!u?.biz_nit) throw new AccError('Escribe el NIT o la cédula de tu negocio en Mi cuenta antes de expedir documentos soporte.');
  const [{ max }] = await query<{ max: number }>('SELECT COALESCE(MAX(seq), 0)::int AS max FROM support_docs WHERE user_id = $1', [uid]);
  const seq = Math.max(max + 1, cfg.next);
  if (seq > cfg.range_to) throw new AccError(`Se acabó el rango autorizado (hasta ${cfg.range_to}). Pide una nueva numeración a la DIAN y actualízala en la configuración.`);
  const [row] = await query<{ id: number }>(
    `INSERT INTO support_docs (user_id, purchase_id, seq, number, issue_date, seller, buyer, lines, subtotal, retefuente, reteiva, reteica, total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [uid, p.id, seq, `${cfg.prefix}${seq}`, p.doc_date,
      JSON.stringify({ name: p.t_name, doc: p.t_doc, doc_type: p.t_doc_type ?? 'CC', address: p.t_address ?? '', city: p.t_city ?? '', phone: p.t_phone ?? '', email: p.t_email ?? '' }),
      JSON.stringify({ name: u.name, doc: u.biz_nit, address: u.biz_address, phone: u.biz_phone, email: u.biz_email, resolution: cfg.resolution }),
      JSON.stringify(p.lines.map((l) => ({ description: l.description, base: l.base }))), p.subtotal, p.retefuente, p.reteiva, p.reteica, p.total]);
  return { id: row.id, existed: false };
}

export async function setSupportDoc(uid: number, id: number, b: Record<string, unknown>) {
  if (b.status === 'Anulado') {
    await query(`UPDATE support_docs SET status = 'Anulado' WHERE id = $1 AND user_id = $2`, [id, uid]);
  } else if (typeof b.dian_cuds === 'string') {
    await query('UPDATE support_docs SET dian_cuds = $3 WHERE id = $1 AND user_id = $2', [id, uid, b.dian_cuds.trim().slice(0, 120)]);
  }
  const [row] = await query<SupportDoc>(`SELECT ${COLS} FROM support_docs WHERE id = $1 AND user_id = $2`, [id, uid]);
  if (!row) throw new AccError('El documento no existe.');
  return row;
}
