// Inventario: productos, kárdex con costo promedio ponderado y costo de ventas automático.
// El saldo y el costo promedio de cada producto salen de sumar sus movimientos (entradas + y salidas −);
// cada salida se valora al promedio del momento, así que total/cantidad siempre es el promedio vigente.
import type { PoolClient } from 'pg';
import { query } from '../db';
import { cleanCode, round2, todayCO, type LineInput } from './core';
import type { Report, ReportRow } from './reports';
import { AccError, accountMap, insertEntry, isDate, tx } from './server';

export type Item = {
  id: number; code: string; name: string; unit: string; inv_account: string; cost_account: string; min_stock: number; active: boolean; created_at: string;
  stock: number; value: number; avg_cost: number;
};
export type StockMove = {
  id: number; item_id: number; move_date: string; qty: number; unit_cost: number; total: number; source: string; source_ref: string | null; description: string; entry_id: number | null;
};

const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(x) ? x : 0;
};
const r4 = (n: number) => Math.round(n * 10000) / 10000;
export const normName = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Saldo, valor y promedio a partir de los movimientos (pura, para pruebas). */
export function balanceFrom(moves: { qty: number; total: number }[]) {
  const stock = r4(moves.reduce((a, m) => a + Number(m.qty), 0));
  const value = round2(moves.reduce((a, m) => a + Number(m.total), 0));
  return { stock, value, avg_cost: stock > 0 ? r4(value / stock) : 0 };
}

/** Filas del kárdex con saldo acumulado (pura). */
export function kardexRows<T extends Pick<StockMove, 'move_date' | 'qty' | 'total'>>(moves: T[]) {
  let q = 0;
  let v = 0;
  return moves.map((m) => {
    q = r4(q + Number(m.qty));
    v = round2(v + Number(m.total));
    return { ...m, qty_in: m.qty > 0 ? Number(m.qty) : 0, qty_out: m.qty < 0 ? -Number(m.qty) : 0, balance_qty: q, balance_value: v, avg_cost: q > 0 ? r4(v / q) : 0 };
  });
}

const ITEM_SQL = `SELECT i.id, i.code, i.name, i.unit, i.inv_account, i.cost_account, i.min_stock::float AS min_stock, i.active, i.created_at,
    COALESCE(SUM(m.qty), 0)::float AS stock, COALESCE(SUM(m.total), 0)::float AS value
  FROM acc_items i LEFT JOIN acc_stock_moves m ON m.item_id = i.id AND m.user_id = i.user_id`;

function withAvg<T extends { stock: number; value: number }>(r: T) {
  return { ...r, stock: r4(r.stock), value: round2(r.value), avg_cost: r.stock > 0 ? r4(r.value / r.stock) : 0 };
}

export async function listItems(uid: number, at?: string): Promise<Item[]> {
  const rows = await query<Item>(
    `${ITEM_SQL}${at ? ' AND m.move_date <= $2' : ''} WHERE i.user_id = $1 GROUP BY i.id ORDER BY i.active DESC, i.name`,
    at ? [uid, at] : [uid],
  );
  return rows.map(withAvg);
}

async function itemOf(uid: number, id: number, db: { query: PoolClient['query'] } | null = null, at?: string): Promise<Item> {
  const sql = `${ITEM_SQL}${at ? ' AND m.move_date <= $3' : ''} WHERE i.user_id = $1 AND i.id = $2 GROUP BY i.id`;
  const params = at ? [uid, id, at] : [uid, id];
  const rows = db ? (await db.query(sql, params)).rows : await query(sql, params);
  if (!rows[0]) throw new AccError('El producto no existe.');
  return withAvg(rows[0] as Item);
}

/** Crea o edita un producto. Al crearlo puede traer saldo inicial (cantidad y costo) contra una cuenta (capital, por defecto). */
export async function saveItem(uid: number, b: Record<string, unknown>, id?: number) {
  const name = String(b.name ?? '').trim().slice(0, 200);
  if (!name) throw new AccError('Escribe el nombre del producto (igual a como lo escribes en tus facturas).');
  const inv = cleanCode(b.inv_account) || '143505';
  const cost = cleanCode(b.cost_account) || '613595';
  const accounts = await accountMap(uid);
  for (const c of [inv, cost]) if (!accounts.get(c)?.postable) throw new AccError(`La cuenta ${c} no existe o no es auxiliar.`);
  const params = [uid, String(b.code ?? '').trim().slice(0, 40), name, String(b.unit ?? '').trim().slice(0, 20) || 'und', inv, cost, Math.max(num(b.min_stock), 0), b.active !== false];
  try {
    if (id) {
      const [r] = await query<{ id: number }>(
        `UPDATE acc_items SET code = $2, name = $3, unit = $4, inv_account = $5, cost_account = $6, min_stock = $7, active = $8 WHERE id = $9 AND user_id = $1 RETURNING id`,
        [...params, id]);
      if (!r) throw new AccError('El producto no existe.');
      return itemOf(uid, id);
    }
    const [r] = await query<{ id: number }>(
      `INSERT INTO acc_items (user_id, code, name, unit, inv_account, cost_account, min_stock, active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, params);
    const qty = num(b.initial_qty);
    if (qty > 0) await addMove(uid, { item_id: r.id, qty, unit_cost: b.initial_cost, date: b.initial_date, counter: b.counter || '310505', description: 'Saldo inicial' });
    return itemOf(uid, r.id);
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new AccError('Ya tienes un producto con ese nombre.');
    throw e;
  }
}

export async function deleteItem(uid: number, id: number) {
  const [m] = await query<{ n: number }>('SELECT COUNT(*)::int AS n FROM acc_stock_moves WHERE user_id = $1 AND item_id = $2', [uid, id]);
  if (m.n > 0) {
    await query('UPDATE acc_items SET active = false WHERE id = $1 AND user_id = $2', [id, uid]);
    return { archived: true };
  }
  await query('DELETE FROM acc_items WHERE id = $1 AND user_id = $2', [id, uid]);
  return { archived: false };
}

/**
 * Entrada o ajuste manual. qty > 0 entra al costo indicado (o al promedio); qty < 0 sale al promedio.
 * Contabiliza un CC: inventario contra la cuenta elegida (capital, caja, proveedor, gasto por pérdida…).
 */
export async function addMove(uid: number, b: { item_id: unknown; qty: unknown; unit_cost?: unknown; date?: unknown; counter?: unknown; description?: unknown }) {
  const id = parseInt(String(b.item_id), 10);
  const qty = r4(num(b.qty));
  if (!qty) throw new AccError('Escribe la cantidad (negativa para sacar del inventario).');
  const date = isDate(b.date) ? String(b.date) : todayCO();
  const counter = cleanCode(b.counter) || (qty > 0 ? '310505' : '529595');
  const accounts = await accountMap(uid);
  if (!accounts.get(counter)?.postable) throw new AccError(`La cuenta ${counter} no existe o no es auxiliar.`);
  return tx(async (c) => {
    const item = await itemOf(uid, id, c, date);
    const unit = qty > 0 && num(b.unit_cost) > 0 ? r4(num(b.unit_cost)) : item.avg_cost;
    if (qty < 0 && -qty > item.stock + 1e-6) throw new AccError(`Solo hay ${item.stock} ${item.unit} de ${item.name} a esa fecha.`);
    const total = qty < 0 && Math.abs(qty + item.stock) < 1e-6 ? -item.value : round2(qty * unit); // la última unidad se lleva el saldo exacto
    const desc = String(b.description ?? '').trim().slice(0, 200) || (qty > 0 ? `Entrada ${item.name}` : `Salida ${item.name}`);
    const { rows: [mv] } = await c.query(
      `INSERT INTO acc_stock_moves (user_id, item_id, move_date, qty, unit_cost, total, source, description) VALUES ($1, $2, $3, $4, $5, $6, 'manual', $7) RETURNING id`,
      [uid, id, date, qty, unit, total, desc]);
    let entryId: number | null = null;
    if (Math.abs(total) >= 0.01) {
      const amt = Math.abs(total);
      const L = (account_code: string, debit: number, credit: number): LineInput => ({ account_code, third_id: null, cost_center_id: null, description: desc, debit, credit });
      const lines = total > 0 ? [L(item.inv_account, amt, 0), L(counter, 0, amt)] : [L(counter, amt, 0), L(item.inv_account, 0, amt)];
      entryId = await insertEntry(c, uid, { type: 'CC', entry_date: date, description: desc, third_id: null, lines, source: 'inventario', source_ref: `m:${mv.id}` });
      await c.query('UPDATE acc_stock_moves SET entry_id = $2 WHERE id = $1', [mv.id, entryId]);
    }
    return { id: mv.id as number, total, entryId };
  });
}

/** Borra un movimiento manual y anula su comprobante. Los de compras y facturas se deshacen anulando el documento. */
export async function deleteMove(uid: number, id: number) {
  const [m] = await query<{ source: string; entry_id: number | null }>('SELECT source, entry_id FROM acc_stock_moves WHERE id = $1 AND user_id = $2', [id, uid]);
  if (!m) throw new AccError('El movimiento no existe.');
  if (m.source !== 'manual') throw new AccError('Este movimiento viene de una compra o factura: anula el documento para deshacerlo.');
  await tx(async (c) => {
    if (m.entry_id) await c.query(`UPDATE acc_entries SET status = 'Anulado' WHERE id = $1 AND user_id = $2`, [m.entry_id, uid]);
    await c.query('DELETE FROM acc_stock_moves WHERE id = $1 AND user_id = $2', [id, uid]);
  });
}

// ---------- Compras ----------
/** Entradas de una compra (líneas con producto y cantidad). El comprobante FC de la compra ya lleva el débito al inventario. */
export async function purchaseMoves(c: PoolClient, uid: number, purchaseId: number, date: string, lines: { item_id?: number | null; qty?: number; base: number; description: string }[], entryId: number) {
  for (const l of lines) {
    if (!l.item_id || !l.qty || l.qty <= 0) continue;
    await c.query(
      `INSERT INTO acc_stock_moves (user_id, item_id, move_date, qty, unit_cost, total, source, source_ref, description, entry_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'compra', $7, $8, $9)`,
      [uid, l.item_id, date, l.qty, r4(l.base / l.qty), round2(l.base), String(purchaseId), l.description || 'Compra', entryId]);
  }
}
export async function voidPurchaseMoves(c: PoolClient, uid: number, purchaseId: number) {
  const { rows } = await c.query(`DELETE FROM acc_stock_moves WHERE user_id = $1 AND source = 'compra' AND source_ref = $2 RETURNING item_id`, [uid, String(purchaseId)]);
  for (const id of new Set(rows.map((r) => r.item_id as number))) {
    const it = await itemOf(uid, id, c);
    const { rows: ms } = await c.query('SELECT move_date, qty::float AS qty, total::float AS total FROM acc_stock_moves WHERE user_id = $1 AND item_id = $2 ORDER BY move_date, id', [uid, id]);
    if (kardexRows(ms as { move_date: string; qty: number; total: number }[]).some((m) => m.balance_qty < -1e-6)) throw new AccError(`No se puede anular: ya se vendieron unidades de ${it.name} que entraron con esta compra. Registra una devolución o ajuste.`);
  }
}
/** Productos válidos del usuario, por id (para validar líneas de compra). */
export async function itemMap(uid: number) {
  const rows = await query<{ id: number; name: string; inv_account: string; active: boolean }>('SELECT id, name, inv_account, active FROM acc_items WHERE user_id = $1', [uid]);
  return new Map(rows.map((r) => [r.id, r]));
}

// ---------- Ventas: costo automático ----------
type InvoiceForCost = { id: number; number: string; issue_date: string; status: string; items: { name: string; qty: number; kind?: string }[] };

/**
 * Por cada factura con productos del inventario (mismo nombre), registra la salida al costo promedio
 * y el comprobante de costo de ventas (débito costo, crédito inventario). Solo facturas desde que el producto existe o tiene su primer movimiento.
 * Si la factura se anula, devuelve las unidades al mismo costo y reversa el comprobante.
 */
export async function syncInventoryCost(uid: number) {
  const out = { costeadas: 0, reversadas: 0, errores: [] as string[] };
  const items = await query<{ id: number; name: string; inv_account: string; cost_account: string; created_at: string }>(
    `SELECT i.id, i.name, i.inv_account, i.cost_account,
       LEAST((i.created_at AT TIME ZONE 'America/Bogota')::date, (SELECT MIN(m.move_date) FROM acc_stock_moves m WHERE m.item_id = i.id))::text AS created_at
     FROM acc_items i WHERE i.user_id = $1`, [uid]);
  if (!items.length) return out;
  const byName = new Map(items.map((i) => [normName(i.name), i]));
  const since = items.reduce((a, i) => (i.created_at < a ? i.created_at : a), '9999-12-31');
  const invoices = await query<InvoiceForCost>(
    `SELECT id, number, issue_date::text AS issue_date, status, items FROM sales_invoices WHERE user_id = $1 AND issue_date >= $2 ORDER BY issue_date, id`, [uid, since]);
  if (!invoices.length) return out;
  const done = new Set((await query<{ source: string; source_ref: string }>(
    `SELECT source, source_ref FROM acc_stock_moves WHERE user_id = $1 AND source IN ('factura', 'factura-anulada') GROUP BY source, source_ref`, [uid])).map((r) => `${r.source}:${r.source_ref}`));

  for (const inv of invoices) {
    const ref = String(inv.id);
    try {
      if (!done.has(`factura:${ref}`) && inv.status !== 'Anulada') {
        const wanted = new Map<number, number>();
        for (const it of inv.items ?? []) {
          const item = byName.get(normName(it.name));
          if (!item || item.created_at > inv.issue_date || it.kind === 'Servicio') continue;
          const q = r4(num(it.qty));
          if (q > 0) wanted.set(item.id, r4((wanted.get(item.id) ?? 0) + q));
        }
        if (!wanted.size) continue;
        await tx(async (c) => {
          const lines: LineInput[] = [];
          const desc = `Costo de venta factura ${inv.number}`;
          for (const [itemId, q] of wanted) {
            const it = await itemOf(uid, itemId, c, inv.issue_date);
            const total = Math.abs(q - it.stock) < 1e-6 ? it.value : round2(q * it.avg_cost); // si se vende todo, se lleva el saldo exacto
            await c.query(
              `INSERT INTO acc_stock_moves (user_id, item_id, move_date, qty, unit_cost, total, source, source_ref, description) VALUES ($1, $2, $3, $4, $5, $6, 'factura', $7, $8)`,
              [uid, itemId, inv.issue_date, -q, it.avg_cost, -total, ref, `Venta factura ${inv.number}`]);
            if (total >= 0.01) {
              lines.push({ account_code: it.cost_account, third_id: null, cost_center_id: null, description: `${desc} · ${it.name}`, debit: total, credit: 0 });
              lines.push({ account_code: it.inv_account, third_id: null, cost_center_id: null, description: `${desc} · ${it.name}`, debit: 0, credit: total });
            }
          }
          if (lines.length) {
            const entryId = await insertEntry(c, uid, { type: 'CC', entry_date: inv.issue_date, description: desc, third_id: null, lines, source: 'inventario', source_ref: `f:${ref}` });
            await c.query(`UPDATE acc_stock_moves SET entry_id = $3 WHERE user_id = $1 AND source = 'factura' AND source_ref = $2`, [uid, ref, entryId]);
          }
        });
        out.costeadas++;
      } else if (done.has(`factura:${ref}`) && inv.status === 'Anulada' && !done.has(`factura-anulada:${ref}`)) {
        await tx(async (c) => {
          const today = todayCO();
          const { rows } = await c.query(`SELECT item_id, qty, unit_cost, total FROM acc_stock_moves WHERE user_id = $1 AND source = 'factura' AND source_ref = $2`, [uid, ref]);
          for (const m of rows) {
            await c.query(
              `INSERT INTO acc_stock_moves (user_id, item_id, move_date, qty, unit_cost, total, source, source_ref, description) VALUES ($1, $2, $3, $4, $5, $6, 'factura-anulada', $7, $8)`,
              [uid, m.item_id, today, -Number(m.qty), m.unit_cost, -Number(m.total), ref, `Devolución por anulación factura ${inv.number}`]);
          }
          const { rows: [e] } = await c.query(`SELECT id FROM acc_entries WHERE user_id = $1 AND source = 'inventario' AND source_ref = $2`, [uid, `f:${ref}`]);
          if (e) {
            const { rows: ls } = await c.query('SELECT account_code, description, debit::float AS debit, credit::float AS credit FROM acc_lines WHERE entry_id = $1', [e.id]);
            const lines: LineInput[] = ls.map((l) => ({ account_code: l.account_code, third_id: null, cost_center_id: null, description: l.description, debit: l.credit, credit: l.debit }));
            await insertEntry(c, uid, { type: 'CC', entry_date: today, description: `Reverso costo factura anulada ${inv.number}`, third_id: null, lines, source: 'inventario', source_ref: `fa:${ref}` });
          }
        });
        out.reversadas++;
      }
    } catch (e) {
      out.errores.push(`Factura ${inv.number}: ${(e as Error).message}`);
    }
  }
  return out;
}

// ---------- Informes ----------
const fmt = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const SOURCE_LABEL: Record<string, string> = { manual: 'Ajuste', compra: 'Compra', factura: 'Venta', 'factura-anulada': 'Anulación' };

export async function kardexReport(uid: number, itemId: number, from: string, to: string): Promise<Report> {
  const item = await itemOf(uid, itemId);
  const moves = await query<StockMove>(
    `SELECT id, item_id, move_date::text AS move_date, qty::float AS qty, unit_cost::float AS unit_cost, total::float AS total, source, source_ref, description, entry_id
     FROM acc_stock_moves WHERE user_id = $1 AND item_id = $2 AND move_date <= $3 ORDER BY move_date, id`, [uid, itemId, to]);
  const all = kardexRows(moves);
  const before = all.filter((m) => m.move_date < from);
  const open = before[before.length - 1];
  const rows: ReportRow[] = [{ cells: { date: fmt(from), detail: 'Saldo inicial', bal_qty: open?.balance_qty ?? 0, avg: open?.avg_cost ?? 0, bal_value: open?.balance_value ?? 0 }, strong: true }];
  for (const m of all.filter((x) => x.move_date >= from)) {
    rows.push({ cells: {
      id: m.id, source: m.source,
      date: fmt(m.move_date), kind: SOURCE_LABEL[m.source] ?? '', detail: m.description,
      qty_in: m.qty_in || null, qty_out: m.qty_out || null, unit: Number(m.unit_cost),
      value_in: m.total > 0 ? Number(m.total) : null, value_out: m.total < 0 ? -Number(m.total) : null,
      bal_qty: m.balance_qty, avg: m.avg_cost, bal_value: m.balance_value,
    } });
  }
  const last = all[all.length - 1];
  rows.push({ cells: { detail: 'Saldo final', bal_qty: last?.balance_qty ?? 0, avg: last?.avg_cost ?? 0, bal_value: last?.balance_value ?? 0 }, strong: true });
  return {
    id: 'kardex', title: `Kárdex · ${item.name}${item.code ? ` (${item.code})` : ''}`, period: `Del ${fmt(from)} al ${fmt(to)}`,
    columns: [
      { key: 'date', label: 'Fecha' }, { key: 'kind', label: 'Tipo' }, { key: 'detail', label: 'Detalle' },
      { key: 'qty_in', label: 'Entra' }, { key: 'qty_out', label: 'Sale' }, { key: 'unit', label: 'Costo unit.', money: true },
      { key: 'value_in', label: 'Valor entra', money: true }, { key: 'value_out', label: 'Valor sale', money: true },
      { key: 'bal_qty', label: `Saldo (${item.unit})` }, { key: 'avg', label: 'Promedio', money: true }, { key: 'bal_value', label: 'Saldo valor', money: true },
    ],
    rows, notes: ['Método: costo promedio ponderado.'],
  };
}

/** Inventario valorizado a una fecha (también aparece en Informes). */
export async function stockReport(uid: number, to: string): Promise<Report> {
  const items = (await listItems(uid, to)).filter((i) => i.active || Math.abs(i.stock) > 0);
  const rows: ReportRow[] = items.map((i) => ({ cells: {
    code: i.code, name: i.name, unit: i.unit, stock: i.stock, avg: i.avg_cost, value: i.value,
    alert: i.min_stock > 0 && i.stock <= i.min_stock ? 'Reponer' : '',
  } }));
  rows.push({ cells: { name: 'Total inventario', value: round2(items.reduce((a, i) => a + i.value, 0)) }, strong: true });
  const accts = [...new Set(items.map((i) => i.inv_account))];
  return {
    id: 'inventario', title: 'Inventario valorizado', period: `A ${fmt(to)}`,
    columns: [
      { key: 'code', label: 'Código' }, { key: 'name', label: 'Producto' }, { key: 'unit', label: 'Unidad' }, { key: 'stock', label: 'Cantidad' },
      { key: 'avg', label: 'Costo promedio', money: true }, { key: 'value', label: 'Valor', money: true }, { key: 'alert', label: 'Alerta' },
    ],
    rows, notes: [`Debe coincidir con el saldo de ${accts.join(', ') || '1435'} en el balance si todo el inventario entra por aquí.`],
  };
}
