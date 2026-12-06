// Compras y gastos con retenciones, y sus pagos (cuentas por pagar).
import { query } from '../db';
import { cleanCode, round2, todayCO, type LineInput } from './core';
import { itemMap, purchaseMoves, voidPurchaseMoves } from './inventory';
import { AccError, accountMap, insertEntry, isDate, tx } from './server';
import { DEFAULT_TAX, PERSON_TYPES, cleanTax, purchaseTotals, suggestConcept, type PersonType, type PurchaseLine, type TaxSettings } from './tax';

export async function loadTax(uid: number): Promise<TaxSettings> {
  const [r] = await query<{ tax: unknown }>(`SELECT acc_settings->'tax' AS tax FROM users WHERE id = $1`, [uid]);
  return cleanTax({ ...DEFAULT_TAX, ...((r?.tax as object) ?? {}) });
}
export async function saveTax(uid: number, body: unknown) {
  const t = cleanTax(body);
  const accounts = await accountMap(uid);
  for (const c of [t.proveedores, t.acreedores, t.iva_descontable, t.reteiva_account, t.reteica_account]) {
    const a = accounts.get(c);
    if (!a || !a.postable) throw new AccError(`La cuenta ${c} no existe o no es auxiliar.`);
  }
  await query(`UPDATE users SET acc_settings = jsonb_set(acc_settings, '{tax}', $2::jsonb) WHERE id = $1`, [uid, JSON.stringify(t)]);
  return t;
}

export type Purchase = {
  id: number; third_id: number | null; third_name: string | null; third_doc: string | null; number: string; doc_date: string; due_date: string;
  lines: PurchaseLine[]; subtotal: number; iva: number; retefuente: number; reteiva: number; reteica: number; total: number; paid: number;
  status: string; entry_id: number | null; notes: string;
};

export const listPurchases = (uid: number) =>
  query<Purchase>(
    `SELECT p.*, t.name AS third_name, t.doc AS third_doc FROM acc_purchases p LEFT JOIN acc_thirds t ON t.id = p.third_id
     WHERE p.user_id = $1 ORDER BY p.doc_date DESC, p.id DESC LIMIT 2000`,
    [uid],
  );

const num = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(x) ? x : 0;
};

export function cleanPurchaseLines(raw: unknown): PurchaseLine[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 100).map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const account = cleanCode(o.account);
    return {
      account,
      description: String(o.description ?? '').trim().slice(0, 300),
      base: round2(Math.max(num(o.base), 0)),
      iva_pct: Math.min(Math.max(num(o.iva_pct), 0), 100),
      concept: String(o.concept ?? '') || suggestConcept(account),
      item_id: Number.isFinite(parseInt(String(o.item_id), 10)) ? parseInt(String(o.item_id), 10) : null,
      qty: Math.max(num(o.qty), 0),
    };
  }).filter((l) => l.account && l.base > 0);
}

type PurchaseInput = {
  third_id: unknown; number: unknown; doc_date: unknown; credit_days: unknown; lines: unknown; notes?: unknown;
  retefuente?: unknown; reteiva?: unknown; reteica?: unknown; pay_now?: unknown; pay_account?: unknown;
};

/** Vista previa (sin guardar) de IVA, retenciones y total a pagar. */
export async function previewPurchase(uid: number, b: PurchaseInput) {
  const t = await loadTax(uid);
  const person = await personOf(uid, b.third_id);
  const flags = flagsOf(b, t);
  return purchaseTotals(cleanPurchaseLines(b.lines), t, person, flags);
}

async function personOf(uid: number, thirdId: unknown): Promise<PersonType> {
  const id = parseInt(String(thirdId), 10);
  if (!Number.isFinite(id)) return 'natural_declarante';
  const [r] = await query<{ person_type: string }>('SELECT person_type FROM acc_thirds WHERE id = $1 AND user_id = $2', [id, uid]);
  return (r && r.person_type in PERSON_TYPES ? r.person_type : 'natural_declarante') as PersonType;
}
const flagsOf = (b: PurchaseInput, t: TaxSettings) => ({
  retefuente: b.retefuente === undefined ? t.agente_retenedor : b.retefuente === true,
  reteiva: b.reteiva === true,
  reteica: b.reteica === undefined ? t.agente_retenedor && t.reteica_por_mil > 0 : b.reteica === true,
});

/** Registra una compra o gasto y su comprobante (FC): gasto + IVA descontable contra retenciones y la cuenta por pagar (o la caja). */
export async function createPurchase(uid: number, b: PurchaseInput) {
  const thirdId = parseInt(String(b.third_id), 10);
  const [third] = Number.isFinite(thirdId) ? await query<{ id: number; name: string }>('SELECT id, name FROM acc_thirds WHERE id = $1 AND user_id = $2', [thirdId, uid]) : [];
  if (!third) throw new AccError('Elige el proveedor (créalo en Terceros si no existe).');
  const lines = cleanPurchaseLines(b.lines);
  if (!lines.length) throw new AccError('Agrega al menos una línea con cuenta y valor.');
  const accounts = await accountMap(uid);
  const items = lines.some((l) => l.item_id) ? await itemMap(uid) : new Map();
  for (const l of lines) {
    if (l.item_id) {
      const it = items.get(l.item_id);
      if (!it) throw new AccError('Uno de los productos de inventario no existe.');
      if (!l.qty) throw new AccError(`Escribe la cantidad comprada de ${it.name}.`);
      if (l.concept === suggestConcept(l.account)) l.concept = suggestConcept(it.inv_account);
      l.account = it.inv_account; // la mercancía va al inventario
    } else {
      l.item_id = null;
      l.qty = 0;
    }
    const a = accounts.get(l.account);
    if (!a || !a.postable || !a.active) throw new AccError(`La cuenta ${l.account} no existe o no es auxiliar.`);
  }
  const t = await loadTax(uid);
  const calc = purchaseTotals(lines, t, await personOf(uid, thirdId), flagsOf(b, t));
  const date = isDate(b.doc_date) ? String(b.doc_date) : todayCO();
  const days = Math.min(Math.max(Math.floor(num(b.credit_days)), 0), 365);
  const due = new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  const payNow = b.pay_now === true;
  const cash = cleanCode(b.pay_account) || '110505';
  if (payNow && !accounts.get(cash)?.postable) throw new AccError(`La cuenta de pago ${cash} no existe o no es auxiliar.`);
  const number = String(b.number ?? '').trim().slice(0, 40);
  const desc = `Compra ${number ? `${number} ` : ''}· ${third.name}`;
  const L = (account_code: string, debit: number, credit: number, withThird = false, description = desc): LineInput => ({
    account_code, third_id: withThird || accounts.get(account_code)?.needs_third ? third.id : null, cost_center_id: null, description, debit: round2(debit), credit: round2(credit),
  });
  const entryLines: LineInput[] = lines.map((l) => L(l.account, l.base, 0, false, l.description || desc));
  if (calc.iva > 0) entryLines.push(L(t.iva_descontable, calc.iva, 0));
  for (const r of calc.retefuente) entryLines.push(L(r.account, 0, r.amount, true, `ReteFuente ${r.label} ${r.rate}%`));
  if (calc.reteiva > 0) entryLines.push(L(t.reteiva_account, 0, calc.reteiva, true, 'ReteIVA'));
  if (calc.reteica > 0) entryLines.push(L(t.reteica_account, 0, calc.reteica, true, 'ReteICA'));
  const payable = calc.payable === 'acreedores' ? t.acreedores : t.proveedores;
  entryLines.push(payNow ? L(cash, 0, calc.total) : L(payable, 0, calc.total, true));
  for (const l of entryLines) if (!accounts.get(l.account_code)) throw new AccError(`Falta la cuenta ${l.account_code} en tu plan de cuentas.`);

  return tx(async (c) => {
    const { rows: [p] } = await c.query(
      `INSERT INTO acc_purchases (user_id, third_id, number, doc_date, due_date, lines, subtotal, iva, retefuente, reteiva, reteica, total, paid, status, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
      [uid, third.id, number, date, payNow ? date : due, JSON.stringify(lines), calc.subtotal, calc.iva, calc.retefuenteTotal, calc.reteiva, calc.reteica, calc.total,
        payNow ? calc.total : 0, payNow ? 'Pagada' : 'Pendiente', String(b.notes ?? '').slice(0, 1000)],
    );
    const entryId = await insertEntry(c, uid, { type: 'FC', entry_date: date, description: desc, third_id: third.id, lines: entryLines, source: 'compra', source_ref: String(p.id) });
    await c.query('UPDATE acc_purchases SET entry_id = $2 WHERE id = $1', [p.id, entryId]);
    await purchaseMoves(c, uid, p.id, date, lines, entryId);
    return { id: p.id as number, entryId, calc };
  });
}

/** Paga (total o parcial) una compra: egreso CE de la cuenta por pagar contra caja o banco. */
export async function payPurchase(uid: number, id: number, b: { amount?: unknown; account?: unknown; date?: unknown }) {
  const [p] = await query<Purchase & { payable_account: string | null }>(
    `SELECT p.*, t.name AS third_name,
       (SELECT l.account_code FROM acc_lines l WHERE l.entry_id = p.entry_id AND l.third_id = p.third_id AND l.credit = p.total ORDER BY l.id DESC LIMIT 1) AS payable_account
     FROM acc_purchases p LEFT JOIN acc_thirds t ON t.id = p.third_id WHERE p.id = $1 AND p.user_id = $2`,
    [id, uid],
  );
  if (!p) throw new AccError('La compra no existe.');
  if (p.status === 'Anulada') throw new AccError('La compra está anulada.');
  const pending = round2(Number(p.total) - Number(p.paid));
  if (pending <= 0) throw new AccError('Esta compra ya está pagada.');
  const amount = round2(Math.min(b.amount === undefined || b.amount === '' ? pending : num(b.amount), pending));
  if (amount <= 0) throw new AccError('Escribe un valor mayor que cero.');
  const accounts = await accountMap(uid);
  const cash = cleanCode(b.account) || '111005';
  if (!accounts.get(cash)?.postable) throw new AccError(`La cuenta ${cash} no existe o no es auxiliar.`);
  const t = await loadTax(uid);
  const payable = p.payable_account ?? t.proveedores;
  const date = isDate(b.date) ? String(b.date) : todayCO();
  const desc = `Pago compra ${p.number || p.id} · ${p.third_name ?? ''}`.trim();
  const [{ n }] = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM acc_entries WHERE user_id = $1 AND source = 'pago-compra' AND source_ref LIKE $2`, [uid, `${id}:%`]);
  await tx(async (c) => {
    await insertEntry(c, uid, {
      type: 'CE', entry_date: date, description: desc, third_id: p.third_id, source: 'pago-compra', source_ref: `${id}:${n + 1}`,
      lines: [
        { account_code: payable, third_id: p.third_id, cost_center_id: null, description: desc, debit: amount, credit: 0 },
        { account_code: cash, third_id: null, cost_center_id: null, description: desc, debit: 0, credit: amount },
      ],
    });
    await c.query(`UPDATE acc_purchases SET paid = paid + $3, status = CASE WHEN paid + $3 >= total THEN 'Pagada' ELSE 'Pendiente' END WHERE id = $1 AND user_id = $2`, [id, uid, amount]);
  });
  return amount;
}

/** Anula una compra: su comprobante y los de sus pagos quedan anulados (sin efecto en los informes). */
export async function voidPurchase(uid: number, id: number) {
  const [p] = await query<{ paid: number; entry_id: number | null; status: string }>('SELECT paid, entry_id, status FROM acc_purchases WHERE id = $1 AND user_id = $2', [id, uid]);
  if (!p) throw new AccError('La compra no existe.');
  if (p.status === 'Anulada') return;
  await tx(async (c) => {
    await c.query(`UPDATE acc_purchases SET status = 'Anulada' WHERE id = $1 AND user_id = $2`, [id, uid]);
    await voidPurchaseMoves(c, uid, id);
    await c.query(`UPDATE acc_entries SET status = 'Anulado' WHERE user_id = $1 AND ((source = 'compra' AND source_ref = $2) OR (source = 'pago-compra' AND source_ref LIKE $3))`, [uid, String(id), `${id}:%`]);
  });
}
