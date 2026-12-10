import { describe, expect, it } from 'vitest';
import {
  balanceSheet, cashFlow, cleanSettings, entryProblem, incomeStatement, invoiceLines, netIncome, parentCodes, paymentLines, pucBase, reverseLines, sumLines, trialBalance,
  type LineInput,
} from '../src/lib/acc/core';
import { buildXlsx, mapEntries, mapThirds, parseAmount, parseCsv, parseDate, parseXlsx } from '../src/lib/acc/io';

const accounts = pucBase();
const map = new Map(accounts.map((a) => [a.code, a]));
const L = (account_code: string, debit: number, credit: number, third_id: number | null = null): LineInput => ({ account_code, debit, credit, third_id, cost_center_id: null, description: '' });

describe('PUC base', () => {
  it('no repite códigos y cada cuenta tiene su padre', () => {
    const codes = accounts.map((a) => a.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) for (const p of parentCodes(c)) expect(map.has(p), `${c} sin padre ${p}`).toBe(true);
  });
  it('naturalezas por clase y excepciones', () => {
    expect(map.get('110505')!.nature).toBe('D');
    expect(map.get('220505')!.nature).toBe('C');
    expect(map.get('159205')!.nature).toBe('C');
    expect(map.get('240810')!.nature).toBe('D');
    expect(map.get('1105')!.postable).toBe(false);
    expect(map.get('130505')!.needs_third).toBe(true);
  });
});

describe('partida doble', () => {
  it('acepta un asiento que cuadra', () => {
    expect(entryProblem([L('519595', 100, 0), L('110505', 0, 100)], map)).toBeNull();
  });
  it('rechaza lo que no cuadra, cuentas de resumen y faltas de tercero', () => {
    expect(entryProblem([L('519595', 100, 0), L('110505', 0, 90)], map)).toMatch(/No cuadra/);
    expect(entryProblem([L('5195', 100, 0), L('110505', 0, 100)], map)).toMatch(/resumen/);
    expect(entryProblem([L('130505', 100, 0), L('413595', 0, 100)], map)).toMatch(/tercero/);
    expect(entryProblem([L('999999', 100, 0), L('110505', 0, 100)], map)).toMatch(/no existe/);
    expect(entryProblem([L('110505', 100, 0)], map)).toMatch(/dos líneas/);
  });
});

// Un año pequeño: aporte 1.000.000, venta 500.000 + IVA a crédito, cobro, gasto 200.000, compra de equipo 300.000.
const year = [
  L('111005', 1_000_000, 0), L('313005', 0, 1_000_000),
  L('130505', 595_000, 0), L('413595', 0, 500_000), L('240805', 0, 95_000),
  L('111005', 595_000, 0), L('130505', 0, 595_000),
  L('512010', 200_000, 0), L('111005', 0, 200_000),
  L('152805', 300_000, 0), L('111005', 0, 300_000),
];

describe('informes', () => {
  it('balance de prueba con sumas iguales y saldos por nivel', () => {
    const rows = trialBalance(accounts, [], year, 4);
    const top = rows.filter((r) => r.level === 1);
    expect(sumLines(top).debit).toBe(sumLines(top).credit);
    expect(rows.find((r) => r.code === '11')!.closing).toBe(1_095_000);
    expect(rows.find((r) => r.code === '1')!.closing).toBe(1_395_000);
  });
  it('estado de resultados', () => {
    const is = incomeStatement(accounts, year);
    expect(is.results.bruta).toBe(500_000);
    expect(is.results.neta).toBe(300_000);
    expect(netIncome(year)).toBe(300_000);
  });
  it('balance general cuadra con la utilidad del ejercicio', () => {
    const bs = balanceSheet(accounts, year, [], year);
    expect(bs.sections[0].total).toBe(1_395_000);
    expect(bs.sections[1].total).toBe(95_000);
    expect(bs.sections[2].total).toBe(1_300_000);
    expect(bs.balanced).toBe(true);
  });
  it('flujo de efectivo por actividades', () => {
    const entries = [
      { id: 1, entry_date: '2026-01-01', lines: year.slice(0, 2) },
      { id: 2, entry_date: '2026-01-02', lines: year.slice(5, 7) },
      { id: 3, entry_date: '2026-01-03', lines: year.slice(7, 9) },
      { id: 4, entry_date: '2026-01-04', lines: year.slice(9, 11) },
    ];
    const cf = cashFlow(entries, accounts, 0);
    const g = Object.fromEntries(cf.groups.map((x) => [x.key, x.net]));
    expect(g).toEqual({ operacion: 395_000, inversion: -300_000, financiacion: 1_000_000 });
    expect(cf.closing).toBe(1_095_000);
  });
});

describe('facturas → asientos', () => {
  const s = cleanSettings({});
  const inv = { number: 'A26', subtotal: 120_000, discount: 20_000, iva: 0, total: 100_000, payment_means: 'Nequi / Daviplata', items: [{ kind: 'Producto', qty: 1, price: 90_000 }, { kind: 'Servicio', qty: 1, price: 30_000 }] };
  it('separa productos y servicios después del descuento y cuadra', () => {
    const lines = invoiceLines(inv, s, 7);
    expect(lines.find((l) => l.account_code === '413595')!.credit).toBe(75_000);
    expect(lines.find((l) => l.account_code === '415595')!.credit).toBe(25_000);
    expect(entryProblem(lines, map)).toBeNull();
  });
  it('pagos y reversos usan el medio de pago', () => {
    const p = paymentLines('A26', 40_000, 'Nequi / Daviplata', s, 7);
    expect(p[0]).toMatchObject({ account_code: '112010', debit: 40_000 });
    expect(entryProblem(p, map)).toBeNull();
    const r = paymentLines('A26', -10_000, 'Efectivo', s, 7);
    expect(r[1]).toMatchObject({ account_code: '110505', credit: 10_000 });
    expect(entryProblem(reverseLines(invoiceLines(inv, s, 7)), map)).toBeNull();
  });
});

describe('importar y exportar', () => {
  it('lee CSV con punto y coma y comillas', () => {
    expect(parseCsv('a;b\n"x;1";"di ""hola"""\n')).toEqual([['a', 'b'], ['x;1', 'di "hola"']]);
  });
  it('fechas y valores colombianos', () => {
    expect(parseDate('31/01/2026')).toBe('2026-01-31');
    expect(parseDate('2026-02-30')).toBeNull();
    expect(parseDate('46023')).toBe('2026-01-01');
    expect(parseAmount('1.250.000')).toBe(1_250_000);
    expect(parseAmount('$ 43.500,50')).toBe(43_500.5);
    expect(parseAmount('1250000.5')).toBe(1_250_000.5);
    expect(parseAmount('(20.000)')).toBe(-20_000);
  });
  it('agrupa asientos por comprobante y número', () => {
    const t = [
      ['Fecha', 'Comprobante', 'Número', 'Cuenta', 'Descripción', 'Débito', 'Crédito'],
      ['2026-01-15', 'CE', '1', '512010', 'Arriendo', '800.000', ''],
      ['2026-01-15', 'CE', '1', '111005', 'Arriendo', '', '800.000'],
      ['fecha mala', 'CE', '2', '111005', '', '1', ''],
    ];
    const r = mapEntries(t);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].lines.map((l) => [l.debit, l.credit])).toEqual([[800_000, 0], [0, 800_000]]);
    expect(r.errors[0]).toMatch(/Fila 4/);
  });
  it('reconoce columnas de terceros sin importar tildes', () => {
    const r = mapThirds([['Razón social', 'NIT', 'Tipo', 'Teléfono'], ['Empaques SAS', '900 123 456', 'proveedor', '300']]);
    expect(r.rows[0]).toMatchObject({ name: 'Empaques SAS', doc: '900123456', kind: 'Proveedor', phone: '300' });
  });
  it('un .xlsx escrito se puede volver a leer', () => {
    const data = buildXlsx([{ name: 'Prueba', headers: ['Código', 'Nombre & más', 'Valor'], rows: [['110505', 'Caja <general>', 1500.5]] }]);
    expect(parseXlsx(data)).toEqual([['Código', 'Nombre & más', 'Valor'], ['110505', 'Caja <general>', '1500.5']]);
  });
});
