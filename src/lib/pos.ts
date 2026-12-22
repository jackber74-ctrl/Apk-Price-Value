// Punto de venta: catálogo para vender rápido y cuadre de caja del día.
import { query } from './db';
import { requireFeature } from './plan-server';
import { normName, listItems } from './acc/inventory';
import { round2, todayCO } from './acc/core';

export type PosItem = { name: string; price: number; kind: 'Producto' | 'Servicio'; stock: number | null; code: string };

/** Lo que se puede vender: productos del modo avanzado, cálculos guardados e inventario (con existencias y código). */
export async function posCatalog(uid: number): Promise<PosItem[]> {
  const adv = !(await requireFeature(uid, 'advanced'));
  const out = new Map<string, PosItem>();
  const put = (it: PosItem) => {
    const k = normName(it.name);
    const cur = out.get(k);
    out.set(k, cur ? { ...cur, price: cur.price || it.price, stock: cur.stock ?? it.stock, code: cur.code || it.code } : it);
  };
  if (adv) {
    for (const p of await query<{ name: string; current_price: number | null; kind: string }>('SELECT name, current_price::float AS current_price, kind FROM products WHERE user_id = $1 ORDER BY name', [uid]))
      put({ name: p.name, price: p.current_price ?? 0, kind: p.kind === 'Servicio' ? 'Servicio' : 'Producto', stock: null, code: '' });
  }
  for (const q of await query<{ name: string; price: number; kind: string | null }>(`SELECT name, price::float AS price, data->>'kind' AS kind FROM quotes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 300`, [uid]))
    put({ name: q.name, price: q.price, kind: q.kind === 'Servicio' ? 'Servicio' : 'Producto', stock: null, code: '' });
  if (adv) {
    for (const i of (await listItems(uid)).filter((x) => x.active)) {
      const k = normName(i.name);
      const cur = out.get(k);
      out.set(k, { name: cur?.name ?? i.name, price: cur?.price ?? 0, kind: 'Producto', stock: i.stock, code: i.code ?? '' });
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export type CashSummary = { date: string; byMeans: Record<string, number>; count: number; total: number; closing: { cash_start: number; cash_counted: number; difference: number; notes: string; created_at: string } | null };

/** Ventas del día por medio de pago (facturas de contado del día). */
export async function cashSummary(uid: number, date = todayCO()): Promise<CashSummary> {
  const rows = await query<{ payment_means: string; n: number; total: number }>(
    `SELECT payment_means, COUNT(*)::int AS n, SUM(paid)::float AS total FROM sales_invoices
     WHERE user_id = $1 AND issue_date = $2 AND status <> 'Anulada' AND payment_form = 'Contado' GROUP BY 1`, [uid, date]);
  const byMeans: Record<string, number> = {};
  for (const r of rows) byMeans[r.payment_means] = round2(r.total);
  const [closing] = await query<CashSummary['closing'] & object>(
    `SELECT cash_start::float, cash_counted::float, difference::float, notes, created_at::text FROM pos_closings WHERE user_id = $1 AND close_date = $2 ORDER BY id DESC LIMIT 1`, [uid, date]);
  return { date, byMeans, count: rows.reduce((a, r) => a + r.n, 0), total: round2(rows.reduce((a, r) => a + r.total, 0)), closing: closing ?? null };
}

export async function closeCash(uid: number, b: { date?: string; cash_start?: number; cash_counted?: number; notes?: string }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date)) ? String(b.date) : todayCO();
  const s = await cashSummary(uid, date);
  const start = Math.max(0, Number(b.cash_start) || 0);
  const counted = Math.max(0, Number(b.cash_counted) || 0);
  const expectedCash = start + (s.byMeans.Efectivo ?? 0);
  const diff = round2(counted - expectedCash);
  await query('INSERT INTO pos_closings (user_id, close_date, expected, cash_start, cash_counted, difference, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [uid, date, JSON.stringify(s.byMeans), start, counted, diff, String(b.notes ?? '').slice(0, 500)]);
  return { ...s, expectedCash, difference: diff };
}
