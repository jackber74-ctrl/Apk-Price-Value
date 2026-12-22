// Contabilidad: reglas y cuentas puras (sin base de datos), para usarlas en el navegador, el servidor y las pruebas.
import { PUC_BASE } from './puc';

export type Nature = 'D' | 'C';
export type Account = { id?: number; code: string; name: string; nature: Nature; postable: boolean; needs_third: boolean; active: boolean };
export type LineInput = { account_code: string; third_id: number | null; cost_center_id: number | null; description: string; debit: number; credit: number };
export type Movement = { account_code: string; debit: number; credit: number };

export const ENTRY_TYPES: Record<string, string> = {
  CC: 'Comprobante contable',
  CI: 'Recibo de caja (ingreso)',
  CE: 'Comprobante de egreso',
  FC: 'Compra o gasto',
  FV: 'Factura de venta',
  RC: 'Recibo de cobro de factura',
  NC: 'Nota crédito / anulación',
  AP: 'Saldos iniciales',
  CR: 'Cierre del ejercicio',
  NE: 'Nómina',
};
/** Orígenes de comprobantes que crea la app: solo se corrigen desde su origen (factura, compra, banco…). */
export const AUTO_SOURCES = ['factura', 'pago', 'factura-anulada', 'compra', 'pago-compra', 'banco', 'cierre', 'inventario', 'nomina'];

/** Tipos que la persona puede crear a mano (FV, RC y NC los crea la automatización de facturas). */
export const MANUAL_TYPES = ['CC', 'CI', 'CE', 'FC', 'AP'] as const;

export const CLASS_NAMES: Record<string, string> = {
  '1': 'Activo', '2': 'Pasivo', '3': 'Patrimonio', '4': 'Ingresos', '5': 'Gastos', '6': 'Costos de ventas', '7': 'Costos de producción',
};
export const LEVELS = [
  { level: 1, label: 'Clase', len: 1 },
  { level: 2, label: 'Grupo', len: 2 },
  { level: 3, label: 'Cuenta', len: 4 },
  { level: 4, label: 'Subcuenta', len: 6 },
  { level: 5, label: 'Auxiliar', len: 99 },
];

/** Fecha de hoy en Colombia (UTC−5), para no saltar al día siguiente en la noche. */
export const todayCO = (now = Date.now()) => new Date(now - 5 * 3600_000).toISOString().slice(0, 10);

export const round2 = (x: number) => Math.round((Number(x) || 0) * 100) / 100;
const num = (v: unknown) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const x = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(x) ? x : 0;
};
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export const cleanCode = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(0, 12);
export function levelOf(code: string) {
  const l = code.length;
  return l <= 1 ? 1 : l <= 2 ? 2 : l <= 4 ? 3 : l <= 6 ? 4 : 5;
}
/** Naturaleza normal según la clase: 1, 5, 6 y 7 débito; 2, 3 y 4 crédito. */
export const defaultNature = (code: string): Nature => (['2', '3', '4'].includes(code[0]) ? 'C' : 'D');
/** Códigos padres posibles: 1, 11, 1105, 110505… */
export function parentCodes(code: string) {
  const out: string[] = [];
  for (const len of [1, 2, 4, 6, 8, 10]) if (len < code.length) out.push(code.slice(0, len));
  return out;
}

export function pucBase(): Account[] {
  return PUC_BASE.map(([code, name, nature]) => ({
    code, name, nature: nature ?? defaultNature(code), postable: code.length >= 6, active: true,
    needs_third: /^(1305|1330|1380|2205|2335|2365|2380|2805)/.test(code),
  }));
}

export function cleanAccount(b: Record<string, unknown>): Account {
  const code = cleanCode(b.code);
  return {
    code,
    name: text(b.name, 200),
    nature: b.nature === 'D' || b.nature === 'C' ? b.nature : defaultNature(code),
    postable: b.postable === undefined ? code.length >= 6 : b.postable === true || b.postable === 'true',
    needs_third: b.needs_third === true || b.needs_third === 'true',
    active: b.active === undefined ? true : b.active === true || b.active === 'true',
  };
}
export function accountProblem(a: Account) {
  if (!a.code) return 'Escribe el código de la cuenta (solo números).';
  if (!/^[1-9]/.test(a.code)) return 'El código debe empezar por la clase (1 a 9).';
  if (!a.name) return 'Escribe el nombre de la cuenta.';
  return null;
}

export function cleanLines(raw: unknown): LineInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 500).map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const id = (v: unknown) => {
      const x = parseInt(String(v), 10);
      return Number.isFinite(x) && x > 0 ? x : null;
    };
    return {
      account_code: cleanCode(o.account_code),
      third_id: id(o.third_id),
      cost_center_id: id(o.cost_center_id),
      description: text(o.description, 300),
      debit: round2(Math.max(num(o.debit), 0)),
      credit: round2(Math.max(num(o.credit), 0)),
    };
  }).filter((l) => l.account_code || l.debit || l.credit);
}

export const sumLines = (lines: { debit: number; credit: number }[]) => ({
  debit: round2(lines.reduce((a, l) => a + num(l.debit), 0)),
  credit: round2(lines.reduce((a, l) => a + num(l.credit), 0)),
});

/** Revisa la partida doble. Devuelve el error o null. */
export function entryProblem(lines: LineInput[], accounts: Map<string, Account>): string | null {
  if (lines.length < 2) return 'Un comprobante necesita al menos dos líneas (un débito y un crédito).';
  for (const [i, l] of lines.entries()) {
    const n = i + 1;
    const a = accounts.get(l.account_code);
    if (!a) return `Línea ${n}: la cuenta ${l.account_code || '(vacía)'} no existe en tu plan de cuentas.`;
    if (!a.active) return `Línea ${n}: la cuenta ${a.code} está inactiva.`;
    if (!a.postable) return `Línea ${n}: la cuenta ${a.code} ${a.name} es de resumen; usa una subcuenta o auxiliar.`;
    if (l.debit > 0 && l.credit > 0) return `Línea ${n}: usa débito o crédito, no los dos.`;
    if (!l.debit && !l.credit) return `Línea ${n}: falta el valor.`;
    if (a.needs_third && !l.third_id) return `Línea ${n}: la cuenta ${a.code} pide un tercero.`;
  }
  const t = sumLines(lines);
  if (Math.abs(t.debit - t.credit) >= 0.01) return `No cuadra: débitos ${t.debit} y créditos ${t.credit} (diferencia ${round2(t.debit - t.credit)}).`;
  return null;
}

/** Saldo con el signo de la naturaleza (positivo = saldo normal). */
export const balanceOf = (nature: Nature, debit: number, credit: number) => round2(nature === 'D' ? debit - credit : credit - debit);

type Sums = Map<string, { debit: number; credit: number }>;
export function sumByAccount(rows: Movement[]): Sums {
  const m: Sums = new Map();
  for (const r of rows) {
    const cur = m.get(r.account_code) ?? { debit: 0, credit: 0 };
    cur.debit += num(r.debit);
    cur.credit += num(r.credit);
    m.set(r.account_code, cur);
  }
  return m;
}

/** Suma los movimientos de cada auxiliar a todas sus cuentas padres. */
function rollUp(sums: Sums, known: Set<string>): Sums {
  const out: Sums = new Map();
  for (const [code, s] of sums) {
    for (const c of [...parentCodes(code).filter((p) => known.has(p)), code]) {
      const cur = out.get(c) ?? { debit: 0, credit: 0 };
      cur.debit += s.debit;
      cur.credit += s.credit;
      out.set(c, cur);
    }
  }
  return out;
}

export type TrialRow = { code: string; name: string; level: number; nature: Nature; opening: number; debit: number; credit: number; closing: number };

/** Balance de prueba: saldo inicial, débitos, créditos y saldo final por cuenta, hasta el nivel pedido. */
export function trialBalance(accounts: Account[], opening: Movement[], period: Movement[], maxLevel = 4): TrialRow[] {
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const known = new Set(byCode.keys());
  const o = rollUp(sumByAccount(opening), known);
  const p = rollUp(sumByAccount(period), known);
  const codes = [...new Set([...o.keys(), ...p.keys()])].filter((c) => levelOf(c) <= maxLevel).sort();
  return codes.map((code) => {
    const a = byCode.get(code);
    const nature = a?.nature ?? defaultNature(code);
    const os = o.get(code) ?? { debit: 0, credit: 0 };
    const ps = p.get(code) ?? { debit: 0, credit: 0 };
    const openingBal = balanceOf(nature, os.debit, os.credit);
    return {
      code, name: a?.name ?? '(cuenta no creada)', level: levelOf(code), nature,
      opening: openingBal, debit: round2(ps.debit), credit: round2(ps.credit),
      closing: round2(openingBal + balanceOf(nature, ps.debit, ps.credit)),
    };
  });
}

/** Utilidad (positiva) o pérdida (negativa) de los movimientos de las clases 4 a 7. */
export function netIncome(rows: Movement[]) {
  return round2(rows.filter((r) => /^[4-7]/.test(r.account_code)).reduce((a, r) => a + num(r.credit) - num(r.debit), 0));
}

export type StatementLine = { code: string; name: string; level: number; amount: number };
export type StatementSection = { key: string; title: string; lines: StatementLine[]; total: number };

/** Líneas de un grupo de cuentas con su saldo normal, hasta el nivel pedido (sin saldos en cero). */
function sectionLines(accounts: Account[], sums: Sums, prefixes: string[], maxLevel: number, signNature: Nature): StatementLine[] {
  const byCode = new Map(accounts.map((a) => [a.code, a]));
  const rolled = rollUp(sums, new Set(byCode.keys()));
  return [...rolled.entries()]
    .filter(([c]) => prefixes.some((p) => c.startsWith(p)) && c.length > 1 && levelOf(c) <= maxLevel)
    .map(([code, s]) => ({ code, name: byCode.get(code)?.name ?? '(cuenta no creada)', level: levelOf(code), amount: balanceOf(signNature, s.debit, s.credit) }))
    .filter((l) => Math.abs(l.amount) >= 0.01)
    .sort((a, b) => a.code.localeCompare(b.code));
}
const leafTotal = (sums: Sums, prefixes: string[], nature: Nature) =>
  round2([...sums.entries()].filter(([c]) => prefixes.some((p) => c.startsWith(p))).reduce((a, [, s]) => a + balanceOf(nature, s.debit, s.credit), 0));

/** Estado de resultados (estado de pérdidas y ganancias) de un periodo. */
export function incomeStatement(accounts: Account[], period: Movement[], maxLevel = 3) {
  const sums = sumByAccount(period);
  const sec = (key: string, title: string, prefixes: string[], nature: Nature): StatementSection => ({
    key, title, lines: sectionLines(accounts, sums, prefixes, maxLevel, nature), total: leafTotal(sums, prefixes, nature),
  });
  const ingresosOp = sec('ingresos_op', 'Ingresos operacionales', ['41'], 'C');
  const costos = sec('costos', 'Costo de ventas y producción', ['6', '7'], 'D');
  const gastosAdm = sec('gastos_adm', 'Gastos de administración', ['51'], 'D');
  const gastosVen = sec('gastos_ven', 'Gastos de ventas', ['52'], 'D');
  const ingresosNo = sec('ingresos_no', 'Ingresos no operacionales', ['42'], 'C');
  const gastosNo = sec('gastos_no', 'Gastos no operacionales', ['53'], 'D');
  const renta = sec('renta', 'Impuesto de renta', ['54'], 'D');
  const bruta = round2(ingresosOp.total - costos.total);
  const operacional = round2(bruta - gastosAdm.total - gastosVen.total);
  const antesImp = round2(operacional + ingresosNo.total - gastosNo.total);
  const neta = round2(antesImp - renta.total);
  return {
    sections: [ingresosOp, costos, gastosAdm, gastosVen, ingresosNo, gastosNo, renta],
    results: { bruta, operacional, antesImp, neta },
    margin: ingresosOp.total ? round2((neta / ingresosOp.total) * 100) : 0,
  };
}

/**
 * Balance general (estado de situación financiera) a una fecha.
 * cumulative: movimientos de las clases 1 a 3 hasta la fecha. pnlPrior: clases 4–7 de años anteriores
 * (si no se ha hecho el cierre, van a resultados de ejercicios anteriores). pnlYear: clases 4–7 del año.
 */
export function balanceSheet(accounts: Account[], cumulative: Movement[], pnlPrior: Movement[], pnlYear: Movement[], maxLevel = 3) {
  const sums = sumByAccount(cumulative.filter((r) => /^[1-3]/.test(r.account_code)));
  const activo: StatementSection = { key: 'activo', title: 'Activo', lines: sectionLines(accounts, sums, ['1'], maxLevel, 'D'), total: leafTotal(sums, ['1'], 'D') };
  const pasivo: StatementSection = { key: 'pasivo', title: 'Pasivo', lines: sectionLines(accounts, sums, ['2'], maxLevel, 'C'), total: leafTotal(sums, ['2'], 'C') };
  const patLines = sectionLines(accounts, sums, ['3'], maxLevel, 'C');
  const prior = netIncome(pnlPrior);
  const year = netIncome(pnlYear);
  if (Math.abs(prior) >= 0.01) patLines.push({ code: '37*', name: 'Resultados de ejercicios anteriores (sin cierre)', level: 2, amount: prior });
  // Tras el cierre del año el resultado ya está en 36xx: no repetir una línea en cero.
  if (Math.abs(year) >= 0.01 || !patLines.some((l) => l.code.startsWith('36'))) patLines.push({ code: '36*', name: year >= 0 ? 'Utilidad del ejercicio' : 'Pérdida del ejercicio', level: 2, amount: year });
  const patrimonio: StatementSection = { key: 'patrimonio', title: 'Patrimonio', lines: patLines, total: round2(leafTotal(sums, ['3'], 'C') + prior + year) };
  const diff = round2(activo.total - pasivo.total - patrimonio.total);
  return { sections: [activo, pasivo, patrimonio], year, diff, balanced: Math.abs(diff) < 1 };
}

export type CashEntry = { id: number; entry_date: string; lines: Movement[] };
export const CASH_GROUPS = {
  operacion: 'Actividades de operación',
  inversion: 'Actividades de inversión',
  financiacion: 'Actividades de financiación',
} as const;
export function cashGroup(code: string): keyof typeof CASH_GROUPS {
  if (/^(12|15|16|17|18|19)/.test(code)) return 'inversion';
  if (/^(21|3)/.test(code)) return 'financiacion';
  return 'operacion';
}

/**
 * Flujo de efectivo (método directo): cada comprobante que mueve el disponible (11) reparte su entrada o salida
 * de plata entre sus contrapartidas, según la proporción de cada una.
 */
export function cashFlow(entries: CashEntry[], accounts: Account[], opening: number) {
  const names = new Map(accounts.map((a) => [a.code, a.name]));
  const acc = new Map<string, { group: keyof typeof CASH_GROUPS; code: string; inflow: number; outflow: number }>();
  for (const e of entries) {
    const cash = e.lines.filter((l) => l.account_code.startsWith('11'));
    const other = e.lines.filter((l) => !l.account_code.startsWith('11'));
    const net = cash.reduce((a, l) => a + num(l.debit) - num(l.credit), 0);
    if (Math.abs(net) < 0.005 || !other.length) continue;
    const weights = other.map((l) => (net > 0 ? num(l.credit) - num(l.debit) : num(l.debit) - num(l.credit)));
    const totalW = weights.reduce((a, w) => a + Math.max(w, 0), 0);
    other.forEach((l, i) => {
      const w = Math.max(weights[i], 0);
      if (!totalW || !w) return;
      const part = (Math.abs(net) * w) / totalW;
      const code4 = l.account_code.slice(0, 4);
      const cur = acc.get(code4) ?? { group: cashGroup(code4), code: code4, inflow: 0, outflow: 0 };
      if (net > 0) cur.inflow += part;
      else cur.outflow += part;
      acc.set(code4, cur);
    });
  }
  const groups = (Object.keys(CASH_GROUPS) as (keyof typeof CASH_GROUPS)[]).map((g) => {
    const lines = [...acc.values()].filter((x) => x.group === g).sort((a, b) => a.code.localeCompare(b.code))
      .map((x) => ({ code: x.code, name: names.get(x.code) ?? x.code, inflow: round2(x.inflow), outflow: round2(x.outflow), net: round2(x.inflow - x.outflow) }));
    return { key: g, title: CASH_GROUPS[g], lines, net: round2(lines.reduce((a, l) => a + l.net, 0)) };
  });
  const change = round2(groups.reduce((a, g) => a + g.net, 0));
  return { opening: round2(opening), groups, change, closing: round2(opening + change) };
}

// ---------- Contabilización automática de facturas de venta ----------
export type AccSettings = {
  auto_invoices: boolean;
  clientes: string;
  ventas_producto: string;
  ventas_servicio: string;
  iva: string;
  medios: Record<string, string>;
};
export const DEFAULT_SETTINGS: AccSettings = {
  auto_invoices: true,
  clientes: '130505',
  ventas_producto: '413595',
  ventas_servicio: '415595',
  iva: '240805',
  medios: { Efectivo: '110505', Transferencia: '111005', Tarjeta: '111005', 'Nequi / Daviplata': '112010', Otro: '110505' },
};
export function cleanSettings(raw: unknown): AccSettings {
  const o = (raw ?? {}) as Record<string, unknown>;
  const code = (v: unknown, d: string) => cleanCode(v) || d;
  const medios = { ...DEFAULT_SETTINGS.medios };
  const rm = (o.medios ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(medios)) medios[k] = code(rm[k], medios[k]);
  return {
    auto_invoices: o.auto_invoices === undefined ? true : o.auto_invoices === true,
    clientes: code(o.clientes, DEFAULT_SETTINGS.clientes),
    ventas_producto: code(o.ventas_producto, DEFAULT_SETTINGS.ventas_producto),
    ventas_servicio: code(o.ventas_servicio, DEFAULT_SETTINGS.ventas_servicio),
    iva: code(o.iva, DEFAULT_SETTINGS.iva),
    medios,
  };
}

export type InvoiceForPosting = {
  number: string; subtotal: number; discount: number; iva: number; total: number; payment_means: string;
  items: { kind: string; qty: number; price: number }[];
};

/** Asiento de la factura: débito a clientes por el total; crédito a ventas (por producto o servicio) y al IVA generado. */
export function invoiceLines(inv: InvoiceForPosting, s: AccSettings, thirdId: number | null): LineInput[] {
  const base = round2(num(inv.subtotal) - num(inv.discount));
  const gross = inv.items.reduce((a, i) => a + num(i.qty) * num(i.price), 0);
  const services = inv.items.filter((i) => i.kind === 'Servicio').reduce((a, i) => a + num(i.qty) * num(i.price), 0);
  const servicePart = gross > 0 ? round2((base * services) / gross) : 0;
  const productPart = round2(base - servicePart);
  const desc = `Factura ${inv.number}`;
  const line = (account_code: string, debit: number, credit: number, third: number | null = null): LineInput => ({
    account_code, third_id: third, cost_center_id: null, description: desc, debit: round2(debit), credit: round2(credit),
  });
  const lines = [line(s.clientes, num(inv.total), 0, thirdId)];
  if (productPart > 0) lines.push(line(s.ventas_producto, 0, productPart));
  if (servicePart > 0) lines.push(line(s.ventas_servicio, 0, servicePart));
  if (num(inv.iva) > 0) lines.push(line(s.iva, 0, num(inv.iva)));
  return lines;
}

/** Recibo de un abono: entra la plata por el medio de pago y baja la cuenta por cobrar del cliente. */
export function paymentLines(number: string, amount: number, means: string, s: AccSettings, thirdId: number | null): LineInput[] {
  const cash = s.medios[means] ?? s.medios.Efectivo;
  const desc = `Pago factura ${number}`;
  const a = round2(Math.abs(amount));
  if (amount >= 0)
    return [
      { account_code: cash, third_id: null, cost_center_id: null, description: desc, debit: a, credit: 0 },
      { account_code: s.clientes, third_id: thirdId, cost_center_id: null, description: desc, debit: 0, credit: a },
    ];
  return [
    { account_code: s.clientes, third_id: thirdId, cost_center_id: null, description: `Reverso ${desc.toLowerCase()}`, debit: a, credit: 0 },
    { account_code: cash, third_id: null, cost_center_id: null, description: `Reverso ${desc.toLowerCase()}`, debit: 0, credit: a },
  ];
}

/** Líneas al revés (para anular contabilizando la reversión). */
export const reverseLines = (lines: LineInput[], prefix = 'Anulación'): LineInput[] =>
  lines.map((l) => ({ ...l, debit: l.credit, credit: l.debit, description: `${prefix}: ${l.description}`.slice(0, 300) }));
