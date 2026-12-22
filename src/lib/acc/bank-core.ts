// Bancos: leer extractos, reglas y sugerencias de conciliación. Cuentas puras, sin base de datos.
import { round2 } from './core';
import { findCol, normHeader, parseAmount, parseDate, type ImportResult } from './io';

export type StatementLine = { line_date: string; description: string; reference: string; amount: number };

/**
 * Lee un extracto: fecha, descripción, referencia y el valor. Acepta una columna «Valor» con signo o dos columnas
 * (retiros/débitos = sale plata; depósitos/créditos/abonos = entra plata), como los exportan Bancolombia, Davivienda, Nequi…
 */
export function mapStatement(table: string[][]): ImportResult<StatementLine> {
  // Algunos bancos ponen filas de título antes del encabezado: buscamos la primera fila que tenga «fecha».
  const headIdx = Math.max(0, table.findIndex((r) => r.some((c) => normHeader(c).startsWith('fecha'))));
  const head = table[headIdx] ?? [];
  const body = table.slice(headIdx + 1);
  const c = {
    date: findCol(head, ['fecha', 'fecha transaccion', 'fecha movimiento', 'date']),
    desc: findCol(head, ['descripcion', 'concepto', 'detalle', 'transaccion', 'movimiento', 'description']),
    ref: findCol(head, ['referencia', 'documento', 'ref', 'numero', 'comprobante']),
    value: findCol(head, ['valor', 'monto', 'importe', 'amount']),
    out: findCol(head, ['retiros', 'debitos', 'debito', 'cargos', 'salidas', 'egresos']),
    in: findCol(head, ['depositos', 'creditos', 'credito', 'abonos', 'entradas', 'ingresos', 'consignaciones']),
  };
  if (c.date < 0 || (c.value < 0 && c.out < 0 && c.in < 0))
    return { rows: [], errors: ['No encontré las columnas del extracto: hace falta «Fecha» y «Valor» (o «Débitos» y «Créditos»).'] };
  const errors: string[] = [];
  const get = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? '').trim() : '');
  const rows = body.flatMap((r, i) => {
    const date = parseDate(get(r, c.date));
    if (!date) {
      if (r.some((x) => String(x).trim())) errors.push(`Fila ${headIdx + i + 2}: fecha no válida, se omite.`);
      return [];
    }
    let amount = c.value >= 0 ? parseAmount(get(r, c.value)) : 0;
    if (c.value < 0 || (!amount && (c.in >= 0 || c.out >= 0))) amount = Math.abs(parseAmount(get(r, c.in))) - Math.abs(parseAmount(get(r, c.out)));
    if (!amount) return [];
    return [{ line_date: date, description: get(r, c.desc).slice(0, 300), reference: get(r, c.ref).slice(0, 80), amount: round2(amount) }];
  });
  return { rows, errors };
}

/** Huella para no importar dos veces el mismo movimiento (con un contador para movimientos idénticos el mismo día). */
export function lineHash(account: string, l: StatementLine, ordinal: number) {
  return [account, l.line_date, l.amount.toFixed(2), normHeader(l.description), l.reference, ordinal].join('|');
}

export type Rule = {
  id: number; name: string; match_text: string; direction: string; min_amount: number | null; max_amount: number | null;
  account_code: string; third_id: number | null; cost_center_id: number | null; auto: boolean; active: boolean;
};

export function ruleMatches(r: Rule, l: { description: string; reference?: string; amount: number }) {
  if (!r.active || !r.account_code) return false;
  if (r.direction === 'entrada' && l.amount <= 0) return false;
  if (r.direction === 'salida' && l.amount >= 0) return false;
  const abs = Math.abs(l.amount);
  if (r.min_amount != null && abs < Number(r.min_amount)) return false;
  if (r.max_amount != null && Number(r.max_amount) > 0 && abs > Number(r.max_amount)) return false;
  const text = normHeader(`${l.description} ${l.reference ?? ''}`);
  const words = r.match_text.split('|').map(normHeader).filter(Boolean);
  return words.length > 0 && words.some((w) => text.includes(w));
}

/** Palabra clave para proponer una regla a partir de la descripción ("PAGO PSE CLARO 123" -> "claro"). */
const STOP = new Set(['pago', 'pagos', 'pse', 'compra', 'compras', 'transferencia', 'transf', 'abono', 'retiro', 'cajero', 'de', 'del', 'la', 'el', 'en', 'por', 'a', 'y',
  'nequi', 'daviplata', 'bancolombia', 'davivienda', 'cta', 'cuenta', 'ach', 'banco', 'consignacion', 'deposito', 'nota', 'debito', 'credito', 'interbanc', 'sucursal', 'virtual', 'tarj', 'tarjeta', 'recibiste', 'enviaste', 'envio', 'recibido', 'recibo', 'pagaste']);
export function keywordOf(description: string) {
  const words = normHeader(description).split(' ').filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
  return words[0] ?? '';
}

/** Parecido entre dos descripciones (palabras en común), de 0 a 1. */
export function similarity(a: string, b: string) {
  const wa = new Set(normHeader(a).split(' ').filter((w) => w.length >= 3 && !/^\d+$/.test(w)));
  const wb = new Set(normHeader(b).split(' ').filter((w) => w.length >= 3 && !/^\d+$/.test(w)));
  if (!wa.size || !wb.size) return 0;
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.min(wa.size, wb.size);
}

export type LedgerCandidate = { id: number; entry_date: string; debit: number; credit: number; number: string; description: string };

/** Busca en libros un movimiento del mismo valor y fecha cercana (±7 días) que todavía no esté conciliado. */
export function findMatch(l: StatementLine, candidates: LedgerCandidate[], used: Set<number>) {
  const t = Date.parse(`${l.line_date}T12:00:00Z`);
  let best: LedgerCandidate | null = null;
  let bestDays = 99;
  for (const c of candidates) {
    if (used.has(c.id)) continue;
    const value = l.amount > 0 ? c.debit : c.credit;
    if (Math.abs(value - Math.abs(l.amount)) >= 0.01) continue;
    const days = Math.abs(Date.parse(`${c.entry_date}T12:00:00Z`) - t) / 86400000;
    if (days <= 7 && days < bestDays) { best = c; bestDays = days; }
  }
  return best;
}

export type InvoiceCandidate = { id: number; number: string; customer: string; issue_date: string; balance: number };

/**
 * Factura pendiente que un ingreso del banco podría estar pagando: mismo saldo pendiente, emitida antes del pago.
 * «sure» = el banco menciona el número de la factura o el nombre del cliente (se puede conciliar sola).
 */
export function pickInvoice(l: { line_date: string; description: string; reference?: string; amount: number }, invoices: InvoiceCandidate[], used: Set<number> = new Set()) {
  if (l.amount <= 0) return null;
  const same = invoices.filter((i) => !used.has(i.id) && Math.abs(Number(i.balance) - l.amount) < 0.01 && i.issue_date <= l.line_date);
  if (!same.length) return null;
  const text = ` ${normHeader(`${l.description} ${l.reference ?? ''}`)} `;
  const mentions = (i: InvoiceCandidate) => {
    const n = normHeader(i.number).replace(/\s/g, '');
    if (n && (text.includes(` ${n} `) || text.replace(/\s/g, '').includes(n) && /\d{2,}/.test(n))) return true;
    const words = normHeader(i.customer).split(' ').filter((w) => w.length >= 4);
    return words.length > 0 && words.some((w) => text.includes(` ${w} `));
  };
  const named = same.filter(mentions);
  if (named.length === 1) return { invoice: named[0], sure: true };
  if (same.length === 1) return { invoice: same[0], sure: false };
  return null;
}
