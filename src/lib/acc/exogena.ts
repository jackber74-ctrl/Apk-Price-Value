// Información exógena (medios magnéticos DIAN): formatos 1001, 1007, 1008 y 1009 armados desde la contabilidad.
// Es un BORRADOR para revisar con el contador: conceptos y cuantías menores según la resolución vigente cada año.
import { query } from '../db';
import type { Sheet } from './io';

/** Dígito de verificación del NIT (algoritmo DIAN, módulo 11). */
export function nitDv(nit: string) {
  const d = String(nit ?? '').replace(/\D/g, '');
  if (!d) return '';
  const w = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  let sum = 0;
  for (let i = 0; i < d.length && i < w.length; i++) sum += Number(d[d.length - 1 - i]) * w[i];
  const r = sum % 11;
  return String(r > 1 ? 11 - r : r);
}

const DOC_CODES: Record<string, string> = { CC: '13', NIT: '31', CE: '22', PP: '41', TI: '12', PEP: '47' };

/** Nombre en las columnas de la DIAN. Persona natural: «Nombres Apellidos» se reparte (revisar a mano). */
export function splitName(name: string, docType: string) {
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (docType === 'NIT') return { ap1: '', ap2: '', n1: '', n2: '', razon: clean };
  const p = clean.split(' ');
  if (p.length === 1) return { ap1: '', ap2: '', n1: p[0], n2: '', razon: '' };
  if (p.length === 2) return { ap1: p[1], ap2: '', n1: p[0], n2: '', razon: '' };
  if (p.length === 3) return { ap1: p[1], ap2: p[2], n1: p[0], n2: '', razon: '' };
  return { ap1: p[p.length - 2], ap2: p[p.length - 1], n1: p[0], n2: p.slice(1, -2).join(' '), razon: '' };
}

/** Concepto del formato 1001 según la cuenta del gasto o costo. */
export function concept1001(code: string) {
  if (/^(5105|5205|7205)/.test(code)) return '5001';
  if (/^(5110|5210)/.test(code)) return '5002';
  if (/^(5120|5220)/.test(code)) return '5005';
  if (/^(5135|5235|5145|5245|5150|5250|5155|5255|5160|5260)/.test(code)) return '5004';
  if (/^(14|15|62)/.test(code)) return '5007';
  return '5016';
}

type Third = { id: number | null; doc_type: string; doc: string; name: string; address: string; city: string };
const MINOR = { id: null, doc_type: 'NIT', doc: '222222222', name: 'CUANTÍAS MENORES', address: '', city: '' } as Third;
const r0 = (n: number) => Math.round(n);

function personCols(t: Third) {
  const n = splitName(t.name, t.doc_type);
  const doc = String(t.doc ?? '').replace(/\D/g, '');
  return [DOC_CODES[t.doc_type] ?? '13', doc, t.doc_type === 'NIT' ? nitDv(doc) : '', n.ap1, n.ap2, n.n1, n.n2, n.razon, t.address, '', t.city, '169'];
}
const PERSON_HEADERS = ['Tipo de documento', 'Número de identificación', 'DV', 'Primer apellido', 'Segundo apellido', 'Primer nombre', 'Otros nombres', 'Razón social', 'Dirección', 'Código departamento', 'Municipio (escribe el código DANE)', 'País'];

export async function exogena(uid: number, year: number, minor = { f1001: 100_000, f1008: 1_000_000, f1009: 1_000_000 }): Promise<Sheet[]> {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const thirds = new Map((await query<Third>('SELECT id, doc_type, doc, name, address, city FROM acc_thirds WHERE user_id = $1', [uid])).map((t) => [t.id, t]));
  const lines = await query<{ code: string; third_id: number | null; debit: number; credit: number }>(
    `SELECT l.account_code AS code, COALESCE(l.third_id, e.third_id) AS third_id, SUM(l.debit)::float AS debit, SUM(l.credit)::float AS credit
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND e.source <> 'cierre' AND e.entry_date BETWEEN $2 AND $3 GROUP BY 1, 2`, [uid, from, to]);
  const balances = await query<{ code: string; third_id: number | null; saldo: number }>(
    `SELECT l.account_code AS code, COALESCE(l.third_id, e.third_id) AS third_id, SUM(l.debit - l.credit)::float AS saldo
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND e.entry_date <= $2 AND (l.account_code LIKE '13%' OR l.account_code LIKE '22%' OR l.account_code LIKE '23%') GROUP BY 1, 2`, [uid, to]);
  const who = (id: number | null) => (id != null && thirds.get(id)) || { ...MINOR, name: 'SIN TERCERO (asígnalo)', doc: '' };

  // 1001: pagos o abonos en cuenta por tercero y concepto, con retenciones practicadas.
  const pay = new Map<string, { t: Third; concept: string; amount: number; rf: number; riva: number }>();
  for (const l of lines) {
    const k = `${l.third_id}`;
    if (/^(5|6[2-9]|7|14|15)/.test(l.code) && !/^(5305|5315|54)/.test(l.code)) {
      const c = concept1001(l.code);
      const key = `${k}|${c}`;
      const cur = pay.get(key) ?? { t: who(l.third_id), concept: c, amount: 0, rf: 0, riva: 0 };
      cur.amount += l.debit - l.credit;
      pay.set(key, cur);
    }
  }
  for (const l of lines.filter((x) => /^(2365|2367)/.test(x.code))) {
    const rows = [...pay.values()].filter((p) => p.t.id === l.third_id);
    const target = rows.sort((a, b) => b.amount - a.amount)[0];
    if (!target) continue;
    if (l.code.startsWith('2365')) target.rf += l.credit - l.debit; else target.riva += l.credit - l.debit;
  }
  const rows1001: (string | number)[][] = [];
  const small = new Map<string, { amount: number; rf: number; riva: number }>();
  for (const p of [...pay.values()].filter((x) => Math.abs(x.amount) >= 1)) {
    if (p.t.id != null && Math.abs(p.amount) >= minor.f1001) rows1001.push([p.concept, ...personCols(p.t), r0(p.amount), 0, 0, 0, r0(p.rf), 0, r0(p.riva), 0]);
    else {
      const s = small.get(p.concept) ?? { amount: 0, rf: 0, riva: 0 };
      s.amount += p.amount; s.rf += p.rf; s.riva += p.riva;
      small.set(p.concept, s);
    }
  }
  for (const [c, s] of small) rows1001.push([c, ...personCols(MINOR), r0(s.amount), 0, 0, 0, r0(s.rf), 0, r0(s.riva), 0]);

  // 1007: ingresos recibidos por tercero (cuentas 41 y 42), con devoluciones.
  const inc = new Map<string, { t: Third; amount: number; dev: number }>();
  for (const l of lines.filter((x) => /^4[12]/.test(x.code))) {
    const cur = inc.get(`${l.third_id}`) ?? { t: who(l.third_id), amount: 0, dev: 0 };
    cur.amount += l.credit;
    cur.dev += l.debit;
    inc.set(`${l.third_id}`, cur);
  }
  const rows1007 = [...inc.values()].filter((x) => x.amount >= 1).map((x) => ['4001', ...personCols(x.t), r0(x.amount), r0(x.dev)]);

  // 1008 y 1009: saldos al 31 de diciembre por tercero.
  const sal = (prefixes: RegExp, sign: 1 | -1, conceptOf: (code: string) => string, limit: number) => {
    const m = new Map<string, { t: Third; concept: string; saldo: number }>();
    for (const b of balances.filter((x) => prefixes.test(x.code))) {
      const c = conceptOf(b.code);
      const key = `${b.third_id}|${c}`;
      const cur = m.get(key) ?? { t: who(b.third_id), concept: c, saldo: 0 };
      cur.saldo += sign * b.saldo;
      m.set(key, cur);
    }
    const rows: (string | number)[][] = [];
    const minorBy = new Map<string, number>();
    for (const x of [...m.values()].filter((v) => v.saldo >= 1)) {
      if (x.t.id != null && x.saldo >= limit) rows.push([x.concept, ...personCols(x.t), r0(x.saldo)]);
      else minorBy.set(x.concept, (minorBy.get(x.concept) ?? 0) + x.saldo);
    }
    for (const [c, v] of minorBy) rows.push([c, ...personCols(MINOR), r0(v)]);
    return rows;
  };
  const rows1008 = sal(/^13/, 1, (c) => (c.startsWith('1305') ? '1315' : '1318'), minor.f1008);
  const rows1009 = sal(/^2[23]/, -1, (c) => (c.startsWith('22') ? '2201' : '2206'), minor.f1009);

  return [
    { name: '1001 Pagos', headers: ['Concepto', ...PERSON_HEADERS, 'Pago o abono en cuenta deducible', 'Pago o abono en cuenta no deducible', 'IVA mayor valor del costo deducible', 'IVA mayor valor del costo no deducible', 'Retención en la fuente practicada renta', 'Retención en la fuente asumida renta', 'Retención IVA practicada', 'Retención IVA no domiciliados'], rows: rows1001 },
    { name: '1007 Ingresos', headers: ['Concepto', ...PERSON_HEADERS, 'Ingresos brutos recibidos', 'Devoluciones, rebajas y descuentos'], rows: rows1007 },
    { name: '1008 Cuentas por cobrar', headers: ['Concepto', ...PERSON_HEADERS, 'Saldo cuentas por cobrar al 31-12'], rows: rows1008 },
    { name: '1009 Cuentas por pagar', headers: ['Concepto', ...PERSON_HEADERS, 'Saldo cuentas por pagar al 31-12'], rows: rows1009 },
    { name: 'Léeme', headers: ['Nota'], rows: [
      [`Borrador de información exógena del año gravable ${year}, armado desde la contabilidad de Apk Price Value.`],
      ['Revísalo con tu contador y pásalo por el prevalidador de la DIAN antes de presentar. Conceptos y cuantías menores cambian según la resolución de cada año.'],
      [`Cuantías menores usadas: 1001 menos de $ ${minor.f1001.toLocaleString('es-CO')}; 1008 y 1009 menos de $ ${minor.f1008.toLocaleString('es-CO')} (van al NIT 222222222).`],
      ['Personas naturales: revisa que nombres y apellidos hayan quedado en su columna. El municipio va como código DANE.'],
      ['Movimientos sin tercero salen como «SIN TERCERO (asígnalo)»: corrígelos en el comprobante.'],
    ] },
  ];
}
