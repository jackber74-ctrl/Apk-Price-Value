// Guarda lo que se importa desde Excel/CSV. Con dry = true solo cuenta qué pasaría (vista previa), sin guardar.
// Nada se duplica: productos, insumos y gastos se reconocen por nombre; las ventas por su número o su huella.
import { query } from './db';
import { entryProblem, round2, type LineInput } from './acc/core';
import { AccError, accountMap, insertEntry, loadSettings, tx } from './acc/server';
import { addMove } from './acc/inventory';
import { sameName, syncDirectorySafe, cleanDoc } from './links';
import type { FixedImport, ProductImport, SaleImport, SupplyImport } from './data-io';

export type ImportCount = { nuevos: number; actualizados: number; omitidos: number; avisos: string[] };
const count = (): ImportCount => ({ nuevos: 0, actualizados: 0, omitidos: 0, avisos: [] });

async function byName(uid: number, table: string) {
  const rows = await query<{ id: number; name: string }>(`SELECT id, name FROM ${table} WHERE user_id = $1`, [uid]);
  return (name: string) => rows.find((r) => sameName(r.name, name))?.id ?? null;
}

export async function importProducts(uid: number, rows: ProductImport[], dry: boolean) {
  const out = count();
  const find = await byName(uid, 'products');
  for (const r of rows) {
    const id = find(r.name);
    if (id) out.actualizados++; else out.nuevos++;
    if (dry) continue;
    if (id) {
      await query(
        `UPDATE products SET kind = $3, category = COALESCE(NULLIF($4, ''), category), current_price = COALESCE($5, current_price),
           units_month = CASE WHEN $6 > 0 THEN $6 ELSE units_month END, other_var_cost = CASE WHEN $7 > 0 THEN $7 ELSE other_var_cost END,
           iva_pct = COALESCE($8, iva_pct), competitor_price = COALESCE($9, competitor_price) WHERE id = $1 AND user_id = $2`,
        [id, uid, r.kind, r.category, r.current_price, r.units_month, r.other_var_cost, r.iva_pct, r.competitor_price]);
    } else {
      await query(
        `INSERT INTO products (user_id, name, kind, category, current_price, units_month, other_var_cost, iva_pct, competitor_price) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [uid, r.name, r.kind, r.category, r.current_price, r.units_month, r.other_var_cost, r.iva_pct, r.competitor_price]);
    }
  }
  // Cantidades iniciales: solo para productos del inventario que aún no tienen ningún movimiento.
  const withStock = rows.filter((r) => r.stock > 0 && r.kind === 'Producto');
  if (withStock.length) {
    const items = await query<{ id: number; name: string; moves: number }>(
      'SELECT i.id, i.name, (SELECT COUNT(*)::int FROM acc_stock_moves m WHERE m.item_id = i.id) AS moves FROM acc_items i WHERE i.user_id = $1', [uid]);
    for (const r of withStock) {
      const it = items.find((i) => sameName(i.name, r.name));
      if (it && it.moves > 0) { out.avisos.push(`${r.name}: ya tiene movimientos en el inventario, no se tocó su cantidad.`); continue; }
      if (dry) continue;
      let itemId = it?.id;
      if (!itemId) {
        const [p] = await query<{ id: number }>('SELECT id FROM products WHERE user_id = $1 AND lower(name) = lower($2) LIMIT 1', [uid, r.name]);
        const [row] = await query<{ id: number }>(
          `INSERT INTO acc_items (user_id, name, product_id) VALUES ($1, $2, $3) ON CONFLICT (user_id, lower(name)) DO UPDATE SET product_id = COALESCE(acc_items.product_id, EXCLUDED.product_id) RETURNING id`,
          [uid, r.name, p?.id ?? null]);
        itemId = row.id;
      }
      try {
        await addMove(uid, { item_id: itemId, qty: r.stock, unit_cost: r.unit_cost, description: `Saldo inicial ${r.name} (importado)` });
      } catch (e) {
        out.avisos.push(`${r.name}: ${(e as Error).message}`);
      }
    }
  }
  return out;
}

export async function importSupplies(uid: number, rows: SupplyImport[], dry: boolean) {
  const out = count();
  const find = await byName(uid, 'supplies');
  const findSup = await byName(uid, 'suppliers');
  const newSuppliers = new Map<string, number>();
  for (const r of rows) {
    const id = find(r.name);
    if (id) out.actualizados++; else out.nuevos++;
    if (dry) continue;
    let supplierId: number | null = null;
    if (r.supplier) {
      supplierId = findSup(r.supplier) ?? newSuppliers.get(r.supplier.toLowerCase()) ?? null;
      if (!supplierId) {
        const [s] = await query<{ id: number }>('INSERT INTO suppliers (user_id, name) VALUES ($1, $2) RETURNING id', [uid, r.supplier]);
        supplierId = s.id;
        newSuppliers.set(r.supplier.toLowerCase(), s.id);
      }
    }
    const date = r.price_date ?? new Date().toISOString().slice(0, 10);
    if (id) {
      const [prev] = await query<{ price: number }>('SELECT price FROM supplies WHERE id = $1 AND user_id = $2', [id, uid]);
      if (prev && Number(prev.price) !== r.price)
        await query('INSERT INTO supply_price_history (user_id, supply_id, old_price, new_price) VALUES ($1, $2, $3, $4)', [uid, id, prev.price, r.price]);
      await query(
        `UPDATE supplies SET category = COALESCE(NULLIF($3, ''), category), supplier_id = COALESCE($4, supplier_id), presentation = COALESCE(NULLIF($5, ''), presentation),
           qty = $6, unit = $7, price = $8, iva_pct = $9, waste_pct = $10, url = COALESCE(NULLIF($11, ''), url), price_date = $12 WHERE id = $1 AND user_id = $2`,
        [id, uid, r.category, supplierId, r.presentation, r.qty, r.unit, r.price, r.iva_pct, r.waste_pct, r.url, date]);
    } else {
      await query(
        `INSERT INTO supplies (user_id, name, category, supplier_id, presentation, qty, unit, price, iva_pct, waste_pct, url, price_date) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [uid, r.name, r.category, supplierId, r.presentation, r.qty, r.unit, r.price, r.iva_pct, r.waste_pct, r.url, date]);
    }
  }
  if (!dry && newSuppliers.size) await syncDirectorySafe(uid);
  return out;
}

export async function importFixedCosts(uid: number, rows: FixedImport[], dry: boolean) {
  const out = count();
  const find = await byName(uid, 'fixed_costs');
  for (const r of rows) {
    const id = find(r.name);
    if (id) out.actualizados++; else out.nuevos++;
    if (dry) continue;
    if (id) await query('UPDATE fixed_costs SET category = COALESCE(NULLIF($3, \'\'), category), amount = $4, frequency = $5, mandatory = $6 WHERE id = $1 AND user_id = $2', [id, uid, r.category, r.amount, r.frequency, r.mandatory]);
    else await query('INSERT INTO fixed_costs (user_id, name, category, amount, frequency, mandatory) VALUES ($1, $2, $3, $4, $5, $6)', [uid, r.name, r.category, r.amount, r.frequency, r.mandatory]);
  }
  return out;
}

/** Líneas contables de una venta histórica: débito caja/banco (o clientes si no se pagó), crédito ventas e IVA. */
export function saleLines(s: SaleImport, set: Awaited<ReturnType<typeof loadSettings>>, thirdId: number | null): LineInput[] {
  const desc = `Venta ${s.number || s.date}${s.concept ? ` · ${s.concept}` : ''}`.slice(0, 300);
  const L = (account_code: string, debit: number, credit: number, third: number | null = null): LineInput => ({ account_code, third_id: third, cost_center_id: null, description: desc, debit: round2(debit), credit: round2(credit) });
  const lines = [s.paid ? L(set.medios[s.means] ?? set.medios.Efectivo, s.total, 0) : L(set.clientes, s.total, 0, thirdId)];
  if (s.base > 0) lines.push(L(s.kind === 'Servicio' ? set.ventas_servicio : set.ventas_producto, 0, s.base));
  if (s.iva > 0) lines.push(L(set.iva, 0, s.iva));
  return lines;
}

export async function importSales(uid: number, rows: SaleImport[], dry: boolean) {
  const out = count();
  const done = new Set((await query<{ source_ref: string }>(`SELECT source_ref FROM acc_entries WHERE user_id = $1 AND source = 'venta-importada'`, [uid])).map((r) => r.source_ref));
  const set = await loadSettings(uid);
  const accounts = await accountMap(uid);
  const thirds = await query<{ id: number; name: string; doc: string }>('SELECT id, name, doc FROM acc_thirds WHERE user_id = $1', [uid]);
  let newThirds = 0;
  for (const s of rows) {
    if (done.has(s.key)) { out.omitidos++; continue; }
    out.nuevos++;
    if (dry) continue;
    try {
      await tx(async (c) => {
        let thirdId: number | null = null;
        if (s.customer || s.customer_doc) {
          const doc = cleanDoc(s.customer_doc);
          const t = thirds.find((x) => (doc && cleanDoc(x.doc) === doc) || (!doc && sameName(x.name, s.customer)));
          if (t) thirdId = t.id;
          else {
            const { rows: [row] } = await c.query(`INSERT INTO acc_thirds (user_id, doc_type, doc, name, kind) VALUES ($1, $2, $3, $4, 'Cliente') RETURNING id`,
              [uid, doc.length >= 9 && /^[89]/.test(doc) ? 'NIT' : 'CC', doc, s.customer || doc]);
            thirds.push({ id: row.id, name: s.customer || doc, doc });
            thirdId = row.id;
            newThirds++;
          }
        }
        const lines = saleLines(s, set, thirdId);
        const problem = entryProblem(lines, accounts);
        if (problem) throw new AccError(problem);
        await insertEntry(c, uid, {
          type: 'FV', entry_date: s.date, description: `Venta histórica ${s.number || ''} ${s.customer ? `· ${s.customer}` : ''}`.replace(/\s+/g, ' ').trim(),
          third_id: thirdId, lines, source: 'venta-importada', source_ref: s.key,
        });
      });
      done.add(s.key);
    } catch (e) {
      out.nuevos--;
      out.avisos.push(`Venta ${s.number || s.date}: ${(e as Error).message}`);
    }
  }
  if (newThirds) await syncDirectorySafe(uid);
  return out;
}
