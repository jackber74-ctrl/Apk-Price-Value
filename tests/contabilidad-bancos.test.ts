import { describe, expect, it } from 'vitest';
import { findMatch, keywordOf, pickInvoice, lineHash, mapStatement, ruleMatches, similarity, type Rule } from '../src/lib/acc/bank-core';

describe('extractos', () => {
  it('lee débitos y créditos separados y salta filas de título', () => {
    const r = mapStatement([
      ['Bancolombia - Extracto'], [''],
      ['Fecha', 'Descripción', 'Referencia', 'Débitos', 'Créditos'],
      ['01/12/2026', 'PAGO PSE CLARO', '991', '89.900', ''],
      ['02/12/2026', 'TRANSFERENCIA DE ANA PEREZ', '', '', '120.000'],
      ['SALDO FINAL', '', '', '', ''],
    ]);
    expect(r.rows).toEqual([
      { line_date: '2026-12-01', description: 'PAGO PSE CLARO', reference: '991', amount: -89_900 },
      { line_date: '2026-12-02', description: 'TRANSFERENCIA DE ANA PEREZ', reference: '', amount: 120_000 },
    ]);
  });
  it('lee una columna de valor con signo', () => {
    expect(mapStatement([['Fecha', 'Concepto', 'Valor'], ['2026-12-03', 'Comisión', '-5.000']]).rows[0].amount).toBe(-5_000);
  });
  it('huellas distintas para movimientos iguales el mismo día', () => {
    const l = { line_date: '2026-12-01', description: 'x', reference: '', amount: 1 };
    expect(lineHash('111005', l, 1)).not.toBe(lineHash('111005', l, 2));
  });
});

describe('reglas y sugerencias', () => {
  const rule: Rule = { id: 1, name: 'Claro', match_text: 'claro|movistar', direction: 'salida', min_amount: null, max_amount: null, account_code: '513535', third_id: null, cost_center_id: null, auto: true, active: true };
  it('coincide por palabra, sin tildes ni mayúsculas, respetando la dirección', () => {
    expect(ruleMatches(rule, { description: 'PAGO PSE CLARO', amount: -10 })).toBe(true);
    expect(ruleMatches(rule, { description: 'PAGO PSE CLARO', amount: 10 })).toBe(false);
    expect(ruleMatches({ ...rule, match_text: 'cafetería' }, { description: 'CAFETERIA LA 80', amount: -1 })).toBe(true);
    expect(ruleMatches({ ...rule, max_amount: 5 }, { description: 'claro', amount: -10 })).toBe(false);
  });
  it('propone una palabra clave útil', () => {
    expect(keywordOf('PAGO PSE CLARO 123456')).toBe('claro');
    expect(keywordOf('COMPRA EN RAPPI*RESTAURANTE')).toBe('rappi');
  });
  it('parecido entre descripciones', () => {
    expect(similarity('PAGO ARRIENDO LOCAL DIC', 'PAGO ARRIENDO LOCAL NOV')).toBeGreaterThan(0.6);
    expect(similarity('NEQUI ANA', 'CLARO')).toBe(0);
  });
  it('encuentra en libros el mismo valor con fecha cercana', () => {
    const cands = [
      { id: 7, entry_date: '2026-12-05', debit: 120_000, credit: 0, number: 'RC1', description: 'Pago factura A26' },
      { id: 8, entry_date: '2026-11-01', debit: 120_000, credit: 0, number: 'RC0', description: 'viejo' },
    ];
    expect(findMatch({ line_date: '2026-12-06', description: '', reference: '', amount: 120_000 }, cands, new Set())?.id).toBe(7);
    expect(findMatch({ line_date: '2026-12-06', description: '', reference: '', amount: -120_000 }, cands, new Set())).toBeNull();
    expect(findMatch({ line_date: '2026-12-06', description: '', reference: '', amount: 120_000 }, cands, new Set([7]))).toBeNull();
  });
});

describe('pago de factura desde el banco', () => {
  const invs = [
    { id: 1, number: 'A0030', customer: 'Laura Gómez', issue_date: '2026-12-01', balance: 70000 },
    { id: 2, number: 'A0031', customer: 'Pedro Pérez', issue_date: '2026-12-02', balance: 70000 },
    { id: 3, number: 'A0032', customer: 'Eventos SAS', issue_date: '2026-12-03', balance: 120000 },
  ];
  it('elige la factura que el banco nombra', () => {
    expect(pickInvoice({ line_date: '2026-12-05', description: 'TRANSF DE LAURA GOMEZ', amount: 70000 }, invs)).toMatchObject({ invoice: { id: 1 }, sure: true });
    expect(pickInvoice({ line_date: '2026-12-05', description: 'PAGO FACT A0031', amount: 70000 }, invs)).toMatchObject({ invoice: { id: 2 }, sure: true });
  });
  it('con un solo saldo igual la sugiere, pero no está segura', () => {
    expect(pickInvoice({ line_date: '2026-12-05', description: 'ABONO PSE', amount: 120000 }, invs)).toMatchObject({ invoice: { id: 3 }, sure: false });
  });
  it('no sugiere si hay dos iguales sin nombre, si es salida o si el pago es anterior a la factura', () => {
    expect(pickInvoice({ line_date: '2026-12-05', description: 'ABONO', amount: 70000 }, invs)).toBeNull();
    expect(pickInvoice({ line_date: '2026-12-05', description: 'Laura', amount: -70000 }, invs)).toBeNull();
    expect(pickInvoice({ line_date: '2026-12-02', description: 'EVENTOS', amount: 120000 }, invs)).toBeNull();
  });
});

describe('formatos de extracto de bancos y billeteras', () => {
  it('Bancolombia plano sin encabezado (AAAAMMDD, valor y saldo)', async () => {
    const { mapStatement } = await import('@/lib/acc/bank-core');
    const r = mapStatement([
      ['1234567890', '001', '20261201', '-45000.00', 'PAGO PSE CLARO', '1955000.00'],
      ['1234567890', '001', '20261203', '120000.00', 'TRANSFERENCIA DE LUCIA GOMEZ', '2075000.00'],
    ]);
    expect(r.rows).toEqual([
      { line_date: '2026-12-01', description: 'PAGO PSE CLARO', reference: '', amount: -45000 },
      { line_date: '2026-12-03', description: 'TRANSFERENCIA DE LUCIA GOMEZ', reference: '', amount: 120000 },
    ]);
  });
  it('Nequi con mes en letras y hora', async () => {
    const { mapStatement } = await import('@/lib/acc/bank-core');
    const r = mapStatement([
      ['Fecha del movimiento', 'Descripción', 'Valor'],
      ['5 dic 2026', 'Recibiste de ANA RUIZ', '$ 80.000'],
      ['06/12/2026 14:30', 'Pagaste en TIENDA', '-$ 12.500'],
    ]);
    expect(r.rows.map((x) => [x.line_date, x.amount])).toEqual([['2026-12-05', 80000], ['2026-12-06', -12500]]);
  });
});
