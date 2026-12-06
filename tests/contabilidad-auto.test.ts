import { describe, expect, it } from 'vitest';
import { closingLines, dueDates, generateCalendar, nextDate } from '../src/lib/acc/auto-core';
import { entryProblem, pucBase, sumLines } from '../src/lib/acc/core';
import { scheduleDue } from '../src/lib/acc/auto';

const accounts = new Map(pucBase().map((a) => [a.code, a]));

describe('recurrentes', () => {
  it('avanza fechas respetando fin de mes', () => {
    expect(nextDate('2026-01-31', 'mensual')).toBe('2026-02-28');
    expect(nextDate('2026-12-15', 'mensual')).toBe('2027-01-15');
    expect(nextDate('2026-12-01', 'semanal')).toBe('2026-12-08');
    expect(nextDate('2026-11-30', 'trimestral')).toBe('2027-02-28');
  });
  it('pone al día las fechas atrasadas, con tope y fecha final', () => {
    expect(dueDates('2026-09-05', 'mensual', '2026-12-06', null)).toEqual({ dates: ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'], next: '2027-01-05' });
    expect(dueDates('2026-09-05', 'mensual', '2026-12-06', '2026-10-31').dates).toEqual(['2026-09-05', '2026-10-05']);
    expect(dueDates('2020-01-01', 'semanal', '2026-12-06', null).dates).toHaveLength(24);
  });
});

describe('calendario tributario', () => {
  it('genera retención mensual, IVA bimestral, ICA anual y renta', () => {
    const c = generateCalendar({ year: 2027, iva: 'bimestral', retefuente: true, ica: 'anual', renta: 'natural', due_day: 31 });
    expect(c.filter((o) => o.kind === 'retefuente')).toHaveLength(12);
    const iva = c.filter((o) => o.kind === 'iva');
    expect(iva).toHaveLength(6);
    expect(iva[0]).toMatchObject({ period_from: '2027-01-01', period_to: '2027-02-28', due_date: '2027-03-28' });
    expect(iva[5].due_date).toBe('2028-01-28');
    expect(c.find((o) => o.kind === 'renta')?.due_date).toBe('2028-08-28');
  });
  it('cuatrimestral y sin retención', () => {
    const c = generateCalendar({ year: 2027, iva: 'cuatrimestral', retefuente: false, ica: 'no', renta: 'no', due_day: 10 });
    expect(c.map((o) => o.period_to)).toEqual(['2027-04-30', '2027-08-31', '2027-12-31']);
  });
});

describe('cierre del ejercicio', () => {
  it('deja en cero los resultados y lleva la utilidad al patrimonio', () => {
    const lines = closingLines([
      { account_code: '413595', debit: 0, credit: 500_000 },
      { account_code: '512010', debit: 200_000, credit: 0 },
      { account_code: '111005', debit: 999, credit: 0 },
    ], 2026);
    expect(lines.find((l) => l.account_code === '360505')?.credit).toBe(300_000);
    expect(lines.some((l) => l.account_code === '111005')).toBe(false);
    expect(sumLines(lines).debit).toBe(sumLines(lines).credit);
    expect(entryProblem(lines, accounts)).toBeNull();
  });
  it('pérdida va a 361005', () => {
    const lines = closingLines([{ account_code: '512010', debit: 100, credit: 0 }], 2026);
    expect(lines[1]).toMatchObject({ account_code: '361005', debit: 100 });
  });
});

describe('informes por correo', () => {
  const s = { id: 1, email: 'a@b.co', reports: 'resultados', frequency: 'mensual', reminders: true, active: true, last_sent: null };
  it('mensual el día 1, semanal los lunes, una vez por día', () => {
    expect(scheduleDue(s, '2027-01-01')).toBe(true);
    expect(scheduleDue(s, '2027-01-02')).toBe(false);
    expect(scheduleDue({ ...s, frequency: 'semanal' }, '2026-12-07')).toBe(true);
    expect(scheduleDue({ ...s, last_sent: '2027-01-01' }, '2027-01-01')).toBe(false);
  });
});
