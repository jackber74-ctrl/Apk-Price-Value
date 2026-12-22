import { describe, expect, it } from 'vitest';
import { fspRate, payrollLines, payslip, sundayRate, weeklyHours, yearValues } from '../src/lib/nomina-core';

const emp = { id: 1, name: 'Ana', doc: '123', salary: 1_750_905, arl_class: 1 };

describe('nómina', () => {
  it('liquida un salario mínimo de 2026 con auxilio, aportes y provisiones', () => {
    const s = payslip(emp, { days: 30 }, '2026-11-30', { exonerated: true });
    expect(s.basic).toBe(1_750_905);
    expect(s.transport).toBe(249_095);
    expect(s.ibc).toBe(1_750_905);
    expect(s.health).toBe(70_100); // 4 % redondeado a 100
    expect(s.pension).toBe(70_100);
    expect(s.net).toBe(1_750_905 + 249_095 - 140_200);
    expect(s.er_health).toBe(0); // exonerado
    expect(s.er_pension).toBe(210_200);
    expect(s.ccf).toBe(70_100);
    expect(s.cesantias).toBe(Math.round(2_000_000 / 12));
  });
  it('sin exoneración cobra salud del empleador, SENA e ICBF', () => {
    const s = payslip(emp, { days: 30 }, '2026-11-30', { exonerated: false });
    expect(s.er_health).toBe(148_900);
    expect(s.sena).toBe(35_100);
    expect(s.icbf).toBe(52_600);
  });
  it('quincena: proporcional a 15 días', () => {
    const s = payslip(emp, { days: 15 }, '2026-11-15', { exonerated: true });
    expect(s.basic).toBe(875_453);
    expect(s.transport).toBe(124_548);
  });
  it('horas extra con la jornada de 42 horas y sin auxilio por encima de 2 mínimos', () => {
    const s = payslip({ ...emp, salary: 4_200_000 }, { days: 30, hed: 10 }, '2026-11-30', { exonerated: true });
    expect(s.overtime).toBe(Math.round((4_200_000 / 210) * 12.5));
    expect(s.transport).toBe(0);
  });
  it('fondo de solidaridad desde 4 mínimos', () => {
    expect(fspRate(4 * 1_750_905, 1_750_905)).toBe(0.01);
    expect(fspRate(3.9 * 1_750_905, 1_750_905)).toBe(0);
    expect(fspRate(21 * 1_750_905, 1_750_905)).toBe(0.02);
  });
  it('jornada, recargo dominical y valores por año', () => {
    expect(weeklyHours('2026-07-20')).toBe(42);
    expect(weeklyHours('2026-01-10')).toBe(44);
    expect(sundayRate('2026-08-01')).toBe(0.9);
    expect(yearValues(2027).smmlv).toBe(1_927_746);
    expect(yearValues(2030).smmlv).toBe(1_927_746);
  });
  it('el asiento cuadra', () => {
    const slips = [payslip(emp, { days: 30, hed: 4, loans: 50_000 }, '2026-11-30', { exonerated: false }), payslip({ ...emp, id: 2, salary: 3_000_000 }, { days: 30 }, '2026-11-30', { exonerated: true })];
    const lines = payrollLines(slips);
    const deb = lines.reduce((a, l) => a + l.debit, 0);
    const cre = lines.reduce((a, l) => a + l.credit, 0);
    expect(deb).toBe(cre);
  });
});
