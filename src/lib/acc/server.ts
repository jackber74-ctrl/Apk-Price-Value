// Contabilidad: acceso a la base de datos. Cada consulta filtra por user_id.
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool, query } from '../db';
import {
  AUTO_SOURCES, DEFAULT_SETTINGS, ENTRY_TYPES, todayCO, accountProblem, cleanAccount, cleanLines, cleanSettings, entryProblem, invoiceLines, paymentLines, pucBase, reverseLines, round2, sumLines,
  type Account, type AccSettings, type LineInput, type Movement,
} from './core';
import type { EntryImport, ThirdImport } from './io';
import { notifyEntriesCreated } from './webhooks';

export class AccError extends Error {}

/** Crea el plan de cuentas base la primera vez que la persona entra a Contabilidad. */
export async function ensureSetup(uid: number) {
  const [c] = await query<{ n: number }>('SELECT COUNT(*)::int AS n FROM acc_accounts WHERE user_id = $1', [uid]);
  if (c.n > 0) return false;
  await insertAccounts(uid, pucBase());
  return true;
}

async function insertAccounts(uid: number, rows: Account[], db: { query: PoolClient['query'] } = pool()) {
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const params: unknown[] = [uid];
    const values = chunk.map((a, j) => {
      params.push(a.code, a.name, a.nature, a.postable, a.needs_third, a.active);
      const b = j * 6 + 2;
      return `($1, $${b}, $${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`;
    });
    await db.query(
      `INSERT INTO acc_accounts (user_id, code, name, nature, postable, needs_third, active) VALUES ${values.join(', ')}
       ON CONFLICT (user_id, code) DO UPDATE SET name = EXCLUDED.name, nature = EXCLUDED.nature`,
      params,
    );
  }
}

export const listAccounts = (uid: number) =>
  query<Account & { id: number; used: boolean }>(
    `SELECT a.id, a.code, a.name, a.nature, a.postable, a.needs_third, a.active,
       EXISTS (SELECT 1 FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id WHERE e.user_id = a.user_id AND l.account_code = a.code) AS used
     FROM acc_accounts a WHERE a.user_id = $1 ORDER BY a.code`,
    [uid],
  );

export async function accountMap(uid: number) {
  const rows = await query<Account>('SELECT code, name, nature, postable, needs_third, active FROM acc_accounts WHERE user_id = $1', [uid]);
  return new Map(rows.map((a) => [a.code, a]));
}

export async function saveAccount(uid: number, body: Record<string, unknown>, id?: number) {
  const a = cleanAccount(body);
  const problem = accountProblem(a);
  if (problem) throw new AccError(problem);
  if (id) {
    const [cur] = await query<{ code: string }>('SELECT code FROM acc_accounts WHERE id = $1 AND user_id = $2', [id, uid]);
    if (!cur) throw new AccError('La cuenta no existe.');
    if (cur.code !== a.code) {
      const [used] = await query('SELECT 1 FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id WHERE e.user_id = $1 AND l.account_code = $2 LIMIT 1', [uid, cur.code]);
      if (used) throw new AccError('No se puede cambiar el código de una cuenta con movimientos. Crea una nueva y desactiva esta.');
    }
    try {
      const [row] = await query(
        `UPDATE acc_accounts SET code = $3, name = $4, nature = $5, postable = $6, needs_third = $7, active = $8 WHERE id = $1 AND user_id = $2 RETURNING *`,
        [id, uid, a.code, a.name, a.nature, a.postable, a.needs_third, a.active],
      );
      return row;
    } catch {
      throw new AccError(`Ya existe la cuenta ${a.code}.`);
    }
  }
  const [dup] = await query('SELECT 1 FROM acc_accounts WHERE user_id = $1 AND code = $2', [uid, a.code]);
  if (dup) throw new AccError(`Ya existe la cuenta ${a.code}.`);
  const [row] = await query(
    `INSERT INTO acc_accounts (user_id, code, name, nature, postable, needs_third, active) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [uid, a.code, a.name, a.nature, a.postable, a.needs_third, a.active],
  );
  return row;
}

export async function deleteAccount(uid: number, id: number) {
  const [cur] = await query<{ code: string }>('SELECT code FROM acc_accounts WHERE id = $1 AND user_id = $2', [id, uid]);
  if (!cur) throw new AccError('La cuenta no existe.');
  const [used] = await query('SELECT 1 FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id WHERE e.user_id = $1 AND l.account_code LIKE $2 LIMIT 1', [uid, `${cur.code}%`]);
  if (used) throw new AccError('Esta cuenta (o una subcuenta) tiene movimientos: desactívala en vez de borrarla.');
  await query('DELETE FROM acc_accounts WHERE id = $1 AND user_id = $2', [id, uid]);
}

// ---------- Comprobantes ----------
export type EntryRow = {
  id: number; type: string; seq: number; number: string; entry_date: string; description: string; third_id: number | null; third_name: string | null;
  source: string; source_ref: string | null; total: number; status: string; created_at: string;
};
export type EntryDetail = EntryRow & { lines: (LineInput & { id: number; account_name: string | null; third_name: string | null; cost_center_name: string | null })[] };

const ENTRY_SELECT = `SELECT e.id, e.type, e.seq, e.type || e.seq AS number, e.entry_date, e.description, e.third_id, t.name AS third_name,
  e.source, e.source_ref, e.total, e.status, e.created_at FROM acc_entries e LEFT JOIN acc_thirds t ON t.id = e.third_id`;

export async function listEntries(uid: number, f: { from?: string; to?: string; type?: string; q?: string; limit?: number }) {
  const params: unknown[] = [uid];
  const where = ['e.user_id = $1'];
  if (f.from) { params.push(f.from); where.push(`e.entry_date >= $${params.length}`); }
  if (f.to) { params.push(f.to); where.push(`e.entry_date <= $${params.length}`); }
  if (f.type) { params.push(f.type); where.push(`e.type = $${params.length}`); }
  if (f.q) {
    params.push(`%${f.q}%`);
    const p = `$${params.length}`;
    where.push(`(e.description ILIKE ${p} OR t.name ILIKE ${p} OR (e.type || e.seq) ILIKE ${p}
      OR EXISTS (SELECT 1 FROM acc_lines l WHERE l.entry_id = e.id AND (l.account_code LIKE ${p} OR l.description ILIKE ${p})))`);
  }
  params.push(Math.min(Math.max(f.limit ?? 500, 1), 5000));
  return query<EntryRow>(`${ENTRY_SELECT} WHERE ${where.join(' AND ')} ORDER BY e.entry_date DESC, e.id DESC LIMIT $${params.length}`, params);
}

export async function getEntry(uid: number, id: number): Promise<EntryDetail | null> {
  const [e] = await query<EntryRow>(`${ENTRY_SELECT} WHERE e.user_id = $1 AND e.id = $2`, [uid, id]);
  if (!e) return null;
  const lines = await query<EntryDetail['lines'][number]>(
    `SELECT l.id, l.account_code, a.name AS account_name, l.third_id, t.name AS third_name, l.cost_center_id, c.name AS cost_center_name, l.description, l.debit, l.credit
     FROM acc_lines l LEFT JOIN acc_accounts a ON a.user_id = $1 AND a.code = l.account_code
     LEFT JOIN acc_thirds t ON t.id = l.third_id LEFT JOIN acc_cost_centers c ON c.id = l.cost_center_id
     WHERE l.entry_id = $2 ORDER BY l.id`,
    [uid, id],
  );
  return { ...e, lines };
}

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
export const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) && !Number.isNaN(Date.parse(String(v)));

/** Revisa que terceros y centros de costo sean de la misma persona. */
async function checkOwned(uid: number, lines: LineInput[], thirdId: number | null) {
  const thirds = [...new Set([...lines.map((l) => l.third_id), thirdId].filter((x): x is number => !!x))];
  const ccs = [...new Set(lines.map((l) => l.cost_center_id).filter((x): x is number => !!x))];
  if (thirds.length) {
    const [r] = await query<{ n: number }>('SELECT COUNT(*)::int AS n FROM acc_thirds WHERE user_id = $1 AND id = ANY($2::int[])', [uid, thirds]);
    if (r.n !== thirds.length) throw new AccError('Hay un tercero que no existe.');
  }
  if (ccs.length) {
    const [r] = await query<{ n: number }>('SELECT COUNT(*)::int AS n FROM acc_cost_centers WHERE user_id = $1 AND id = ANY($2::int[])', [uid, ccs]);
    if (r.n !== ccs.length) throw new AccError('Hay un centro de costo que no existe.');
  }
}

type EntryInput = { type: string; entry_date: string; description: string; third_id: number | null; lines: LineInput[]; source?: string; source_ref?: string | null };

export function cleanEntryInput(b: Record<string, unknown>, allowAuto = false): EntryInput {
  const type = String(b.type ?? 'CC').toUpperCase();
  if (!ENTRY_TYPES[type] || (!allowAuto && ['FV', 'RC', 'NC', 'CR'].includes(type))) throw new AccError('Tipo de comprobante no válido.');
  const third = parseInt(String(b.third_id), 10);
  return {
    type,
    entry_date: isDate(b.entry_date) ? String(b.entry_date) : todayCO(),
    description: text(b.description, 500),
    third_id: Number.isFinite(third) && third > 0 ? third : null,
    lines: cleanLines(b.lines),
  };
}

export async function insertEntry(client: PoolClient, uid: number, e: EntryInput) {
  const { rows: [lock] } = await client.query('SELECT acc_locked_until::text AS d FROM users WHERE id = $1 FOR UPDATE', [uid]); // un consecutivo a la vez
  if (lock?.d && e.source !== 'cierre' && String(e.entry_date).slice(0, 10) <= lock.d)
    throw new AccError(`El período hasta el ${lock.d} está cerrado. Reábrelo en «Revisión y cierre» para registrar con esa fecha.`);
  const { rows: [m] } = await client.query('SELECT COALESCE(MAX(seq), 0)::int AS max FROM acc_entries WHERE user_id = $1 AND type = $2', [uid, e.type]);
  const total = sumLines(e.lines).debit;
  const { rows: [row] } = await client.query(
    `INSERT INTO acc_entries (user_id, type, seq, entry_date, description, third_id, source, source_ref, total)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [uid, e.type, m.max + 1, e.entry_date, e.description, e.third_id, e.source ?? 'manual', e.source_ref ?? null, total],
  );
  await insertLines(client, row.id, e.lines);
  // Se avisa a los webhooks después de confirmar la transacción (ver tx).
  ((client as PoolClient & { __created?: { uid: number; id: number }[] }).__created ??= []).push({ uid, id: row.id });
  return row.id as number;
}

async function insertLines(client: PoolClient, entryId: number, lines: LineInput[]) {
  const params: unknown[] = [entryId];
  const values = lines.map((l, i) => {
    params.push(l.account_code, l.third_id, l.cost_center_id, l.description, l.debit, l.credit);
    const b = i * 6 + 2;
    return `($1, $${b}, $${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`;
  });
  await client.query(`INSERT INTO acc_lines (entry_id, account_code, third_id, cost_center_id, description, debit, credit) VALUES ${values.join(', ')}`, params);
}

/** Período cerrado en «Revisión y cierre»: nada con esa fecha o anterior se crea, edita ni anula. */
export async function assertPeriodOpen(uid: number, date: string) {
  const [r] = await query<{ d: string | null }>('SELECT acc_locked_until::text AS d FROM users WHERE id = $1', [uid]);
  if (r?.d && String(date).slice(0, 10) <= r.d) throw new AccError(`El período hasta el ${r.d} está cerrado. Reábrelo en «Revisión y cierre» para registrar con esa fecha.`);
}

export async function tx<T>(fn: (c: PoolClient) => Promise<T>) {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    const created = (client as PoolClient & { __created?: { uid: number; id: number }[] }).__created ?? [];
    if (created.length) notifyEntriesCreated(created);
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    (client as PoolClient & { __created?: unknown }).__created = undefined;
    client.release();
  }
}

export async function createEntry(uid: number, e: EntryInput, accounts?: Map<string, Account>) {
  const problem = entryProblem(e.lines, accounts ?? (await accountMap(uid)));
  if (problem) throw new AccError(problem);
  await checkOwned(uid, e.lines, e.third_id);
  return tx((c) => insertEntry(c, uid, e));
}

/** Edita un comprobante manual (los automáticos se corrigen en su origen). */
export async function updateEntry(uid: number, id: number, e: EntryInput) {
  const [cur] = await query<{ source: string; status: string; type: string; entry_date: string }>('SELECT source, status, type, entry_date::text AS entry_date FROM acc_entries WHERE id = $1 AND user_id = $2', [id, uid]);
  if (!cur) throw new AccError('El comprobante no existe.');
  await assertPeriodOpen(uid, cur.entry_date);
  await assertPeriodOpen(uid, e.entry_date);
  if (cur.status === 'Anulado') throw new AccError('Un comprobante anulado no se puede editar.');
  if (AUTO_SOURCES.includes(cur.source)) throw new AccError('Este comprobante lo creó la app automáticamente; corrígelo desde su origen (factura, compra, banco…).');
  const problem = entryProblem(e.lines, await accountMap(uid));
  if (problem) throw new AccError(problem);
  await checkOwned(uid, e.lines, e.third_id);
  await tx(async (c) => {
    await c.query('UPDATE acc_entries SET entry_date = $3, description = $4, third_id = $5, total = $6 WHERE id = $1 AND user_id = $2',
      [id, uid, e.entry_date, e.description, e.third_id, sumLines(e.lines).debit]);
    await c.query('DELETE FROM acc_lines WHERE entry_id = $1', [id]);
    await insertLines(c, id, e.lines);
  });
  return id;
}

/** Anular deja el comprobante y su número, pero sin efecto en los informes. */
export async function voidEntry(uid: number, id: number) {
  const [cur] = await query<{ d: string }>('SELECT entry_date::text AS d FROM acc_entries WHERE id = $1 AND user_id = $2', [id, uid]);
  if (cur) await assertPeriodOpen(uid, cur.d);
  const [row] = await query(`UPDATE acc_entries SET status = 'Anulado' WHERE id = $1 AND user_id = $2 AND NOT (source = ANY($3::text[])) RETURNING id`, [id, uid, AUTO_SOURCES]);
  if (!row) throw new AccError('No se puede anular: no existe o es automático (anula la factura).');
}

// ---------- Contabilización automática de facturas ----------
export async function loadSettings(uid: number): Promise<AccSettings> {
  const [r] = await query<{ acc_settings: unknown }>('SELECT acc_settings FROM users WHERE id = $1', [uid]);
  return cleanSettings({ ...DEFAULT_SETTINGS, ...((r?.acc_settings as object) ?? {}) });
}
export async function saveSettings(uid: number, body: unknown) {
  const s = cleanSettings(body);
  const accounts = await accountMap(uid);
  for (const code of [s.clientes, s.ventas_producto, s.ventas_servicio, s.iva, ...Object.values(s.medios)]) {
    const a = accounts.get(code);
    if (!a || !a.postable) throw new AccError(`La cuenta ${code} no existe o no es auxiliar.`);
  }
  await query('UPDATE users SET acc_settings = acc_settings || $2::jsonb WHERE id = $1', [uid, JSON.stringify(s)]);
  return s;
}

/** Tercero de una factura: lo busca por documento y, si no existe, lo crea como cliente. */
async function thirdFor(client: PoolClient, uid: number, cust: { name?: string; doc?: string; email?: string; phone?: string; address?: string }, customerId: number | null = null) {
  // Directorio único: el tercero enlazado con el cliente del cotizador.
  if (customerId) {
    const { rows: [linked] } = await client.query('SELECT id FROM acc_thirds WHERE user_id = $1 AND customer_id = $2', [uid, customerId]);
    if (linked) return linked.id as number;
  }
  const doc = String(cust.doc ?? '').replace(/\s/g, '');
  const name = String(cust.name ?? '').trim() || 'Cliente';
  const { rows: [found] } = doc
    ? await client.query('SELECT id FROM acc_thirds WHERE user_id = $1 AND doc = $2 LIMIT 1', [uid, doc])
    : await client.query('SELECT id FROM acc_thirds WHERE user_id = $1 AND lower(name) = lower($2) LIMIT 1', [uid, name]);
  if (found) return found.id as number;
  const { rows: [taken] } = customerId ? await client.query('SELECT 1 FROM customers WHERE id = $1 AND user_id = $2', [customerId, uid]) : { rows: [] };
  const { rows: [row] } = await client.query(
    `INSERT INTO acc_thirds (user_id, doc_type, doc, name, kind, email, phone, address, customer_id) VALUES ($1, $2, $3, $4, 'Cliente', $5, $6, $7, $8) RETURNING id`,
    [uid, doc.length >= 9 && /^[89]/.test(doc) ? 'NIT' : 'CC', doc, name, cust.email ?? '', cust.phone ?? '', cust.address ?? '', taken ? customerId : null],
  );
  return row.id as number;
}

type InvoiceRow = {
  id: number; customer_id: number | null; number: string; issue_date: string; customer: Record<string, string>; items: { kind: string; qty: number; price: number }[];
  subtotal: number; discount: number; iva: number; total: number; paid: number; payment_means: string; status: string;
};

/**
 * Contabiliza las facturas de venta que falten: la factura (FV), cada abono nuevo (RC) y las anulaciones (NC).
 * Es idempotente: se puede llamar cuantas veces se quiera sin duplicar asientos.
 */
export async function syncInvoices(uid: number) {
  const s = await loadSettings(uid);
  const out = { facturas: 0, pagos: 0, anuladas: 0, errores: [] as string[] };
  if (!s.auto_invoices) return out;
  await ensureSetup(uid);
  const accounts = await accountMap(uid);
  const invoices = await query<InvoiceRow>(
    `SELECT i.id, i.customer_id, i.number, i.issue_date, i.customer, i.items, i.subtotal, i.discount, i.iva, i.total, i.paid, i.payment_means, i.status
     FROM sales_invoices i WHERE i.user_id = $1 ORDER BY i.issue_date, i.id`,
    [uid],
  );
  if (!invoices.length) return out;
  const posted = await query<{ source: string; source_ref: string; total: number; sign: number }>(
    `SELECT e.source, e.source_ref, e.total,
       CASE WHEN EXISTS (SELECT 1 FROM acc_lines l WHERE l.entry_id = e.id AND l.account_code = $2 AND l.credit > 0) THEN 1 ELSE -1 END AS sign
     FROM acc_entries e WHERE e.user_id = $1 AND e.source IN ('factura', 'pago', 'factura-anulada')`,
    [uid, s.clientes],
  );
  const has = new Set(posted.filter((p) => p.source !== 'pago').map((p) => `${p.source}:${p.source_ref}`));
  const paidPosted = new Map<string, { sum: number; n: number }>();
  for (const p of posted.filter((x) => x.source === 'pago')) {
    const inv = p.source_ref.split(':')[0];
    const cur = paidPosted.get(inv) ?? { sum: 0, n: 0 };
    cur.sum += p.sign * Number(p.total);
    cur.n += 1;
    paidPosted.set(inv, cur);
  }

  for (const inv of invoices) {
    const ref = String(inv.id);
    try {
      await tx(async (c) => {
        let thirdId: number | null = null;
        const third = async () => (thirdId ??= await thirdFor(c, uid, inv.customer ?? {}, inv.customer_id));
        const fvLines = invoiceLines(inv, s, null);
        if (!has.has(`factura:${ref}`)) {
          const lines = invoiceLines(inv, s, await third());
          const problem = entryProblem(lines, accounts);
          if (problem) throw new AccError(problem);
          await insertEntry(c, uid, { type: 'FV', entry_date: inv.issue_date, description: `Factura de venta ${inv.number} · ${inv.customer?.name ?? ''}`.trim(), third_id: await third(), lines, source: 'factura', source_ref: ref });
          out.facturas++;
        }
        if (inv.status === 'Anulada') {
          if (!has.has(`factura-anulada:${ref}`)) {
            const t = await third();
            const lines = reverseLines(fvLines.map((l) => (l.account_code === s.clientes ? { ...l, third_id: t } : l)));
            await insertEntry(c, uid, { type: 'NC', entry_date: todayCO(), description: `Anulación factura ${inv.number}`, third_id: t, lines, source: 'factura-anulada', source_ref: ref });
            out.anuladas++;
          }
        }
        // Una factura anulada no deja plata recibida: si tenía pagos contabilizados, se reversan (devolución).
        const pp = paidPosted.get(ref) ?? { sum: 0, n: 0 };
        const diff = round2((inv.status === 'Anulada' ? 0 : Number(inv.paid)) - pp.sum);
        if (Math.abs(diff) >= 1) {
          const t = await third();
          const lines = paymentLines(inv.number, diff, inv.payment_means, s, t);
          const problem = entryProblem(lines, accounts);
          if (problem) throw new AccError(problem);
          const date = pp.n === 0 && Number(inv.paid) >= Number(inv.total) ? inv.issue_date : todayCO();
          await insertEntry(c, uid, { type: 'RC', entry_date: date, description: `${diff > 0 ? 'Pago' : 'Reverso pago'} factura ${inv.number}`, third_id: t, lines, source: 'pago', source_ref: `${ref}:${pp.n + 1}` });
          out.pagos++;
        }
      });
    } catch (e) {
      out.errores.push(`Factura ${inv.number}: ${(e as Error).message}`);
    }
  }
  // Costo de ventas de los productos de inventario vendidos en esas facturas.
  const { syncInventoryCost } = await import('./inventory');
  const inv = await syncInventoryCost(uid);
  out.errores.push(...inv.errores);
  return { ...out, costos: inv.costeadas + inv.reversadas };
}

// ---------- Movimientos para informes ----------
/** Suma de movimientos por cuenta (solo comprobantes contabilizados), con filtros de fecha, centro de costo y tercero. */
export async function movements(uid: number, f: { from?: string; to?: string; before?: string; prefix?: string; costCenter?: number | null; third?: number | null; noClosing?: boolean }) {
  const params: unknown[] = [uid];
  const where = [`e.user_id = $1`, `e.status = 'Contabilizado'`];
  if (f.noClosing) where.push(`e.source <> 'cierre'`);
  if (f.from) { params.push(f.from); where.push(`e.entry_date >= $${params.length}`); }
  if (f.to) { params.push(f.to); where.push(`e.entry_date <= $${params.length}`); }
  if (f.before) { params.push(f.before); where.push(`e.entry_date < $${params.length}`); }
  if (f.prefix) { params.push(`${f.prefix}%`); where.push(`l.account_code LIKE $${params.length}`); }
  if (f.costCenter) { params.push(f.costCenter); where.push(`l.cost_center_id = $${params.length}`); }
  if (f.third) { params.push(f.third); where.push(`l.third_id = $${params.length}`); }
  return query<Movement>(
    `SELECT l.account_code, SUM(l.debit)::float AS debit, SUM(l.credit)::float AS credit
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id WHERE ${where.join(' AND ')} GROUP BY l.account_code`,
    params,
  );
}

export type JournalLine = {
  entry_id: number; number: string; entry_date: string; entry_description: string; account_code: string; account_name: string | null;
  third_name: string | null; third_doc: string | null; cost_center_name: string | null; description: string; debit: number; credit: number;
};
/** Líneas detalladas (libro diario, libro mayor, auxiliares). */
export async function journal(uid: number, f: { from?: string; to?: string; prefix?: string; costCenter?: number | null; third?: number | null; limit?: number }) {
  const params: unknown[] = [uid];
  const where = [`e.user_id = $1`, `e.status = 'Contabilizado'`];
  if (f.from) { params.push(f.from); where.push(`e.entry_date >= $${params.length}`); }
  if (f.to) { params.push(f.to); where.push(`e.entry_date <= $${params.length}`); }
  if (f.prefix) { params.push(`${f.prefix}%`); where.push(`l.account_code LIKE $${params.length}`); }
  if (f.costCenter) { params.push(f.costCenter); where.push(`l.cost_center_id = $${params.length}`); }
  if (f.third) { params.push(f.third); where.push(`l.third_id = $${params.length}`); }
  params.push(Math.min(f.limit ?? 20000, 50000));
  return query<JournalLine>(
    `SELECT e.id AS entry_id, e.type || e.seq AS number, e.entry_date, e.description AS entry_description, l.account_code, a.name AS account_name,
       t.name AS third_name, t.doc AS third_doc, c.name AS cost_center_name, l.description, l.debit::float AS debit, l.credit::float AS credit
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id
     LEFT JOIN acc_accounts a ON a.user_id = e.user_id AND a.code = l.account_code
     LEFT JOIN acc_thirds t ON t.id = l.third_id LEFT JOIN acc_cost_centers c ON c.id = l.cost_center_id
     WHERE ${where.join(' AND ')} ORDER BY e.entry_date, e.id, l.id LIMIT $${params.length}`,
    params,
  );
}

/** Saldos por tercero de un grupo de cuentas (cartera, proveedores…). */
export async function thirdBalances(uid: number, prefix: string, to?: string) {
  const params: unknown[] = [uid, `${prefix}%`];
  let dateCond = '';
  if (to) { params.push(to); dateCond = `AND e.entry_date <= $3`; }
  return query<{ third_id: number | null; third_name: string | null; third_doc: string | null; debit: number; credit: number }>(
    `SELECT l.third_id, t.name AS third_name, t.doc AS third_doc, SUM(l.debit)::float AS debit, SUM(l.credit)::float AS credit
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id LEFT JOIN acc_thirds t ON t.id = l.third_id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND l.account_code LIKE $2 ${dateCond}
     GROUP BY l.third_id, t.name, t.doc ORDER BY t.name NULLS LAST`,
    params,
  );
}

/** Comprobantes que mueven el disponible (para el flujo de efectivo). */
export async function cashEntries(uid: number, from: string, to: string) {
  const rows = await query<{ id: number; entry_date: string; account_code: string; debit: number; credit: number }>(
    `SELECT e.id, e.entry_date, l.account_code, l.debit::float AS debit, l.credit::float AS credit
     FROM acc_entries e JOIN acc_lines l ON l.entry_id = e.id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND e.entry_date BETWEEN $2 AND $3
       AND EXISTS (SELECT 1 FROM acc_lines x WHERE x.entry_id = e.id AND x.account_code LIKE '11%')
     ORDER BY e.id`,
    [uid, from, to],
  );
  const byId = new Map<number, { id: number; entry_date: string; lines: Movement[] }>();
  for (const r of rows) {
    const e = byId.get(r.id) ?? { id: r.id, entry_date: r.entry_date, lines: [] };
    e.lines.push({ account_code: r.account_code, debit: r.debit, credit: r.credit });
    byId.set(r.id, e);
  }
  return [...byId.values()];
}

// ---------- Importación ----------
export async function importAccounts(uid: number, rows: { code: string; name: string; nature?: 'D' | 'C' }[]) {
  const clean = rows.map((r) => cleanAccount({ code: r.code, name: r.name, nature: r.nature })).filter((a) => !accountProblem(a));
  // Si el archivo trae subcuentas sin sus cuentas padres, las cuentas padres conocidas ya existen en el PUC base.
  await insertAccounts(uid, clean);
  return clean.length;
}

export async function importThirds(uid: number, rows: ThirdImport[], dry = false) {
  let created = 0;
  let updated = 0;
  const existing = await query<{ id: number; doc: string; name: string }>('SELECT id, doc, name FROM acc_thirds WHERE user_id = $1', [uid]);
  const norm = (x: string) => x.trim().toLowerCase().replace(/\s+/g, ' ');
  for (const r of rows) {
    // Mismo documento = misma persona; sin documento, mismo nombre.
    const found = existing.find((t) => (r.doc ? t.doc === r.doc : !t.doc && norm(t.name) === norm(r.name)));
    if (found) updated++; else created++;
    if (dry) continue;
    if (found) {
      await query(`UPDATE acc_thirds SET doc_type = $3, name = $4, kind = $5, email = $6, phone = $7, address = $8, city = $9, person_type = $10 WHERE id = $1 AND user_id = $2`,
        [found.id, uid, r.doc_type, r.name, r.kind, r.email, r.phone, r.address, r.city, r.person_type]);
      const { propagatePerson } = await import('../links');
      await propagatePerson(uid, 'acc_thirds', found.id);
    } else {
      const [row] = await query<{ id: number }>(`INSERT INTO acc_thirds (user_id, doc_type, doc, name, kind, email, phone, address, city, person_type) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
        [uid, r.doc_type, r.doc, r.name, r.kind, r.email, r.phone, r.address, r.city, r.person_type]);
      existing.push({ id: row.id, doc: r.doc, name: r.name });
    }
  }
  if (!dry) {
    const { syncDirectorySafe } = await import('../links');
    await syncDirectorySafe(uid);
  }
  return { created, updated };
}

/** Huella de un asiento importado: el mismo asiento subido otra vez no se duplica. */
export function entryHash(g: EntryImport) {
  const lines = g.lines.map((l) => [l.account_code, l.third_doc, l.cost_center.toLowerCase(), round2(l.debit), round2(l.credit)].join('|')).sort();
  return `h:${createHash('sha1').update(JSON.stringify([g.type, g.date, g.description.trim().toLowerCase(), lines])).digest('hex').slice(0, 24)}`;
}

/** Importa asientos. Cada asiento se valida por separado: los que no cuadran se informan y no se guardan. */
export async function importEntries(uid: number, groups: EntryImport[], dry = false) {
  const accounts = await accountMap(uid);
  const thirds = await query<{ id: number; doc: string }>('SELECT id, doc FROM acc_thirds WHERE user_id = $1', [uid]);
  const byDoc = new Map(thirds.filter((t) => t.doc).map((t) => [t.doc, t.id]));
  const ccs = await query<{ id: number; code: string; name: string }>('SELECT id, code, name FROM acc_cost_centers WHERE user_id = $1', [uid]);
  const ccBy = new Map<string, number>();
  for (const c of ccs) { if (c.code) ccBy.set(c.code.toLowerCase(), c.id); ccBy.set(c.name.toLowerCase(), c.id); }
  const done = new Set((await query<{ source_ref: string }>(`SELECT source_ref FROM acc_entries WHERE user_id = $1 AND source = 'importado' AND source_ref LIKE 'h:%'`, [uid])).map((r) => r.source_ref));
  let created = 0;
  let skipped = 0;
  const errors: string[] = [];
  for (const g of groups.slice(0, 5000)) {
    const type = ENTRY_TYPES[g.type] && !['FV', 'RC', 'NC'].includes(g.type) ? g.type : 'CC';
    const lines: LineInput[] = g.lines.map((l) => ({
      account_code: l.account_code, third_id: l.third_doc ? byDoc.get(l.third_doc) ?? null : null,
      cost_center_id: l.cost_center ? ccBy.get(l.cost_center.toLowerCase()) ?? null : null,
      description: l.description, debit: round2(l.debit), credit: round2(l.credit),
    }));
    const hash = entryHash(g);
    if (done.has(hash)) { skipped++; continue; }
    const missingThird = g.lines.find((l, i) => l.third_doc && !lines[i].third_id);
    if (missingThird) { errors.push(`Asiento ${g.key}: el tercero ${missingThird.third_doc} no existe (impórtalo primero).`); continue; }
    const problem = entryProblem(lines, accounts);
    if (problem) { errors.push(`Asiento ${g.key}: ${problem}`); continue; }
    done.add(hash);
    created++;
    if (dry) continue;
    await tx((c) => insertEntry(c, uid, { type, entry_date: g.date, description: g.description || 'Importado', third_id: null, lines, source: 'importado', source_ref: hash }));
  }
  return { created, skipped, errors };
}
