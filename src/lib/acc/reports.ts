// Informes contables con un formato común (columnas + filas), para verlos, imprimirlos y exportarlos igual.
import { query } from '../db';
import { CLASS_NAMES, balanceOf, balanceSheet, cashFlow, defaultNature, incomeStatement, round2, trialBalance, type Account, type Nature } from './core';
import { REPORTS } from './report-list';
import { AGING_LABELS, agingBucket, type AgingBucket } from './tax';
import { stockReport } from './inventory';
import { cashEntries, journal, movements, thirdBalances } from './server';

export type ReportCol = { key: string; label: string; money?: boolean };
export type ReportRow = { cells: Record<string, string | number | null>; strong?: boolean; level?: number; section?: boolean };
export type Report = { id: string; title: string; period: string; columns: ReportCol[]; rows: ReportRow[]; notes: string[] };

export { REPORTS };

export type ReportParams = { from: string; to: string; level: number; prefix: string; costCenter: number | null; third: number | null };

const yearStart = (d: string) => `${d.slice(0, 4)}-01-01`;
const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

async function accounts(uid: number) {
  return query<Account>('SELECT code, name, nature, postable, needs_third, active FROM acc_accounts WHERE user_id = $1 ORDER BY code', [uid]);
}

/** Saldos iniciales de un periodo: activos/pasivos/patrimonio desde siempre; resultados solo desde el 1 de enero. */
async function openingMovements(uid: number, p: ReportParams) {
  const f = { costCenter: p.costCenter, third: p.third };
  const real = (await movements(uid, { ...f, before: p.from })).filter((m) => /^[1-3]/.test(m.account_code));
  const nominal = (await movements(uid, { ...f, from: yearStart(p.from), before: p.from })).filter((m) => /^[4-9]/.test(m.account_code));
  return [...real, ...nominal];
}

export async function buildReport(uid: number, id: string, p: ReportParams): Promise<Report> {
  if (id === 'inventario') return stockReport(uid, p.to);
  const title = REPORTS[id]?.title ?? 'Informe';
  const period = id === 'general' ? `A ${fmtDate(p.to)}` : `Del ${fmtDate(p.from)} al ${fmtDate(p.to)}`;
  const notes: string[] = [];
  const base = { id, title, period, notes };
  const accs = await accounts(uid);
  const f = { costCenter: p.costCenter, third: p.third };
  if (p.costCenter) notes.push('Filtrado por centro de costo.');
  if (p.third) notes.push('Filtrado por tercero.');

  if (id === 'prueba' || id === 'mayor') {
    const level = id === 'mayor' ? 3 : p.level;
    const rows = trialBalance(accs, await openingMovements(uid, p), await movements(uid, { ...f, from: p.from, to: p.to, prefix: p.prefix || undefined }), level)
      .filter((r) => !p.prefix || r.code.startsWith(p.prefix) || p.prefix.startsWith(r.code));
    const top = rows.filter((r) => r.level === 1);
    const tot = (k: 'debit' | 'credit') => round2(top.reduce((a, r) => a + r[k], 0));
    return {
      ...base,
      columns: [
        { key: 'code', label: 'Código' }, { key: 'name', label: 'Cuenta' }, { key: 'opening', label: 'Saldo inicial', money: true },
        { key: 'debit', label: 'Débitos', money: true }, { key: 'credit', label: 'Créditos', money: true }, { key: 'closing', label: 'Saldo final', money: true },
      ],
      rows: [
        ...rows.map((r) => ({ cells: { code: r.code, name: r.name, opening: r.opening, debit: r.debit, credit: r.credit, closing: r.closing }, level: r.level, strong: r.level <= 2 })),
        { cells: { code: '', name: 'Sumas iguales', opening: null, debit: tot('debit'), credit: tot('credit'), closing: null }, strong: true },
      ],
      notes: [...notes, ...(Math.abs(tot('debit') - tot('credit')) >= 0.01 ? ['Atención: las sumas de débitos y créditos no son iguales.'] : [])],
    };
  }

  if (id === 'general') {
    const cum = await movements(uid, { ...f, to: p.to });
    const prior = await movements(uid, { ...f, before: yearStart(p.to) });
    const year = await movements(uid, { ...f, from: yearStart(p.to), to: p.to });
    const bs = balanceSheet(accs, cum, prior, year, p.level);
    const rows: ReportRow[] = [];
    for (const s of bs.sections) {
      rows.push({ cells: { code: '', name: s.title.toUpperCase(), amount: null }, section: true, strong: true });
      for (const l of s.lines) rows.push({ cells: { code: l.code.replace('*', ''), name: l.name, amount: l.amount }, level: l.level, strong: l.level <= 2 });
      rows.push({ cells: { code: '', name: `Total ${s.title.toLowerCase()}`, amount: s.total }, strong: true });
    }
    const [a, pa, pt] = bs.sections;
    rows.push({ cells: { code: '', name: 'Total pasivo + patrimonio', amount: round2(pa.total + pt.total) }, strong: true });
    if (!bs.balanced) notes.push(`Atención: el balance no cuadra por ${bs.diff}. Revisa los saldos iniciales.`);
    if (a.total === 0 && pa.total === 0) notes.push('Aún no hay movimientos. Empieza con un comprobante de saldos iniciales (AP).');
    return { ...base, columns: [{ key: 'code', label: 'Código' }, { key: 'name', label: 'Cuenta' }, { key: 'amount', label: 'Valor', money: true }], rows, notes };
  }

  if (id === 'resultados') {
    const is = incomeStatement(accs, await movements(uid, { ...f, from: p.from, to: p.to, noClosing: true }), p.level);
    const rows: ReportRow[] = [];
    const [ingOp, costos, gAdm, gVen, ingNo, gNo, renta] = is.sections;
    const sec = (s: typeof ingOp) => {
      rows.push({ cells: { code: '', name: s.title.toUpperCase(), amount: null }, section: true, strong: true });
      for (const l of s.lines) rows.push({ cells: { code: l.code, name: l.name, amount: l.amount }, level: l.level, strong: l.level <= 2 });
      rows.push({ cells: { code: '', name: `Total ${s.title.toLowerCase()}`, amount: s.total }, strong: true });
    };
    const result = (name: string, amount: number) => rows.push({ cells: { code: '', name, amount }, strong: true, section: true });
    sec(ingOp); sec(costos); result('UTILIDAD BRUTA', is.results.bruta);
    sec(gAdm); sec(gVen); result('UTILIDAD OPERACIONAL', is.results.operacional);
    sec(ingNo); sec(gNo); result('UTILIDAD ANTES DE IMPUESTOS', is.results.antesImp);
    sec(renta); result(is.results.neta >= 0 ? 'UTILIDAD NETA' : 'PÉRDIDA NETA', is.results.neta);
    notes.push(`Margen neto: ${String(is.margin).replace('.', ',')} % de los ingresos operacionales.`);
    return { ...base, columns: [{ key: 'code', label: 'Código' }, { key: 'name', label: 'Concepto' }, { key: 'amount', label: 'Valor', money: true }], rows, notes };
  }

  if (id === 'flujo') {
    const openingCash = (await movements(uid, { before: p.from, prefix: '11' })).reduce((a, m) => a + m.debit - m.credit, 0);
    const cf = cashFlow(await cashEntries(uid, p.from, p.to), accs, openingCash);
    const rows: ReportRow[] = [{ cells: { code: '', name: 'Efectivo al inicio', inflow: null, outflow: null, net: cf.opening }, strong: true }];
    for (const g of cf.groups) {
      rows.push({ cells: { code: '', name: g.title.toUpperCase(), inflow: null, outflow: null, net: null }, section: true, strong: true });
      for (const l of g.lines) rows.push({ cells: { code: l.code, name: l.name, inflow: l.inflow, outflow: l.outflow, net: l.net }, level: 3 });
      rows.push({ cells: { code: '', name: `Neto ${g.title.toLowerCase()}`, inflow: null, outflow: null, net: g.net }, strong: true });
    }
    rows.push({ cells: { code: '', name: 'Aumento (disminución) del efectivo', inflow: null, outflow: null, net: cf.change }, strong: true });
    rows.push({ cells: { code: '', name: 'Efectivo al final', inflow: null, outflow: null, net: cf.closing }, strong: true, section: true });
    return {
      ...base,
      columns: [{ key: 'code', label: 'Cuenta' }, { key: 'name', label: 'Concepto' }, { key: 'inflow', label: 'Entradas', money: true }, { key: 'outflow', label: 'Salidas', money: true }, { key: 'net', label: 'Neto', money: true }],
      rows, notes,
    };
  }

  if (id === 'diario') {
    const lines = await journal(uid, { ...f, from: p.from, to: p.to, prefix: p.prefix || undefined });
    const rows: ReportRow[] = lines.map((l) => ({
      cells: { date: fmtDate(l.entry_date), number: l.number, code: l.account_code, account: l.account_name ?? '', third: l.third_name ?? '', description: l.description || l.entry_description, debit: l.debit, credit: l.credit },
    }));
    const t = (k: 'debit' | 'credit') => round2(lines.reduce((a, l) => a + l[k], 0));
    rows.push({ cells: { date: '', number: '', code: '', account: '', third: '', description: 'Totales', debit: t('debit'), credit: t('credit') }, strong: true });
    if (lines.length >= 20000) notes.push('Se muestran las primeras 20.000 líneas; acorta el periodo para ver el resto.');
    return {
      ...base,
      columns: [
        { key: 'date', label: 'Fecha' }, { key: 'number', label: 'Comprobante' }, { key: 'code', label: 'Cuenta' }, { key: 'account', label: 'Nombre cuenta' },
        { key: 'third', label: 'Tercero' }, { key: 'description', label: 'Descripción' }, { key: 'debit', label: 'Débito', money: true }, { key: 'credit', label: 'Crédito', money: true },
      ],
      rows, notes,
    };
  }

  if (id === 'auxiliar') {
    const prefix = p.prefix || '11';
    const natureOf = (code: string): Nature => accs.find((a) => a.code === code)?.nature ?? defaultNature(code);
    const opening = new Map((await openingMovements(uid, p)).filter((m) => m.account_code.startsWith(prefix)).map((m) => [m.account_code, m]));
    const lines = await journal(uid, { ...f, from: p.from, to: p.to, prefix });
    const codes = [...new Set([...opening.keys(), ...lines.map((l) => l.account_code)])].sort();
    const rows: ReportRow[] = [];
    for (const code of codes) {
      const nat = natureOf(code);
      const o = opening.get(code);
      let bal = o ? balanceOf(nat, o.debit, o.credit) : 0;
      const name = accs.find((a) => a.code === code)?.name ?? '';
      rows.push({ cells: { date: '', number: '', third: '', description: `${code} ${name} · saldo inicial`, debit: null, credit: null, balance: bal }, strong: true, section: true });
      let d = 0;
      let c = 0;
      for (const l of lines.filter((x) => x.account_code === code)) {
        bal = round2(bal + balanceOf(nat, l.debit, l.credit));
        d += l.debit;
        c += l.credit;
        rows.push({ cells: { date: fmtDate(l.entry_date), number: l.number, third: l.third_name ?? '', description: l.description || l.entry_description, debit: l.debit, credit: l.credit, balance: bal } });
      }
      rows.push({ cells: { date: '', number: '', third: '', description: `Total ${code}`, debit: round2(d), credit: round2(c), balance: bal }, strong: true });
    }
    if (!codes.length) notes.push(`No hay movimientos en cuentas que empiecen por ${prefix}.`);
    return {
      ...base,
      period: `${base.period} · Cuentas ${prefix}…`,
      columns: [
        { key: 'date', label: 'Fecha' }, { key: 'number', label: 'Comprobante' }, { key: 'third', label: 'Tercero' }, { key: 'description', label: 'Descripción' },
        { key: 'debit', label: 'Débito', money: true }, { key: 'credit', label: 'Crédito', money: true }, { key: 'balance', label: 'Saldo', money: true },
      ],
      rows, notes,
    };
  }

  if (id === 'terceros') {
    const prefix = p.prefix || '1305';
    const nat = accs.find((a) => a.code === prefix)?.nature ?? defaultNature(prefix);
    const list = (await thirdBalances(uid, prefix, p.to)).map((r) => ({ ...r, balance: balanceOf(nat, r.debit, r.credit) })).filter((r) => Math.abs(r.balance) >= 0.01);
    const total = round2(list.reduce((a, r) => a + r.balance, 0));
    const accName = accs.find((a) => a.code === prefix)?.name ?? CLASS_NAMES[prefix[0]] ?? '';
    return {
      ...base,
      period: `A ${fmtDate(p.to)} · ${prefix} ${accName}`,
      columns: [{ key: 'doc', label: 'Documento' }, { key: 'name', label: 'Tercero' }, { key: 'debit', label: 'Débitos', money: true }, { key: 'credit', label: 'Créditos', money: true }, { key: 'balance', label: 'Saldo', money: true }],
      rows: [
        ...list.map((r) => ({ cells: { doc: r.third_doc ?? '', name: r.third_name ?? '(sin tercero)', debit: r.debit, credit: r.credit, balance: r.balance } })),
        { cells: { doc: '', name: 'Total', debit: null, credit: null, balance: total }, strong: true },
      ],
      notes,
    };
  }
  if (id === 'cartera_edades' || id === 'cxp_edades') {
    const docs = id === 'cartera_edades'
      ? await query<{ number: string; name: string; doc: string; issue: string; due: string; total: number; paid: number }>(
        `SELECT number, customer->>'name' AS name, customer->>'doc' AS doc, issue_date AS issue, due_date AS due, total::float AS total, paid::float AS paid
         FROM sales_invoices WHERE user_id = $1 AND status <> 'Anulada' AND total > paid AND issue_date <= $2 ORDER BY due_date`, [uid, p.to])
      : await query<{ number: string; name: string; doc: string; issue: string; due: string; total: number; paid: number }>(
        `SELECT COALESCE(NULLIF(p.number, ''), 'Compra ' || p.id) AS number, t.name, t.doc, p.doc_date AS issue, p.due_date AS due, p.total::float AS total, p.paid::float AS paid
         FROM acc_purchases p LEFT JOIN acc_thirds t ON t.id = p.third_id
         WHERE p.user_id = $1 AND p.status <> 'Anulada' AND p.total > p.paid AND p.doc_date <= $2 ORDER BY p.due_date`, [uid, p.to]);
    const keys = Object.keys(AGING_LABELS) as AgingBucket[];
    const totals = Object.fromEntries(keys.map((k) => [k, 0])) as Record<AgingBucket, number>;
    const rows: ReportRow[] = docs.map((d) => {
      const pending = round2(d.total - d.paid);
      const a = agingBucket(d.due, p.to);
      totals[a.bucket] += pending;
      return { cells: { number: d.number, name: d.name ?? '', doc: d.doc ?? '', issue: fmtDate(d.issue), due: fmtDate(d.due), days: a.days, ...Object.fromEntries(keys.map((k) => [k, k === a.bucket ? pending : null])) } };
    });
    const grand = round2(keys.reduce((a, k) => a + totals[k], 0));
    rows.push({ cells: { number: '', name: 'Totales', doc: '', issue: '', due: '', days: null, ...Object.fromEntries(keys.map((k) => [k, round2(totals[k])])) }, strong: true });
    const overdue = round2(grand - totals.por_vencer);
    notes.push(`Total pendiente: ${grand.toLocaleString('es-CO')} · vencido: ${overdue.toLocaleString('es-CO')}.`);
    return {
      ...base,
      period: `A ${fmtDate(p.to)}`,
      columns: [
        { key: 'number', label: 'Documento' }, { key: 'name', label: id === 'cartera_edades' ? 'Cliente' : 'Proveedor' }, { key: 'doc', label: 'NIT / CC' },
        { key: 'issue', label: 'Fecha' }, { key: 'due', label: 'Vence' }, { key: 'days', label: 'Días vencida' },
        ...keys.map((k) => ({ key: k, label: AGING_LABELS[k], money: true })),
      ],
      rows, notes,
    };
  }
  throw new Error('Informe no válido.');
}
