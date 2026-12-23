import { describe, expect, it } from 'vitest';
import {
  RISK_QUESTIONS, compoundGrowth, debtCapacity, emergencyFund, loanFromPayment, loanPayment, loanSummary,
  monthlyFromEA, monthsToGoal, riskProfile, savingsForGoal,
} from '../src/lib/finanzas';

describe('tasas y crédito', () => {
  it('convierte EA a mensual', () => {
    expect(monthlyFromEA(0.12)).toBeCloseTo(0.009489, 5);
    expect(monthlyFromEA(0)).toBe(0);
  });
  it('cuota francesa y su inversa', () => {
    const p = loanPayment(10_000_000, 0.015, 24);
    expect(p).toBeCloseTo(499_241, 0);
    expect(loanFromPayment(p, 0.015, 24)).toBeCloseTo(10_000_000, 0);
    expect(loanPayment(1_200_000, 0, 12)).toBe(100_000);
  });
  it('la tabla deja el saldo en cero y los abonos acortan el plazo', () => {
    const s = loanSummary(5_000_000, 0.25, 36);
    expect(s.rows.length).toBe(36);
    expect(s.rows.at(-1)!.balance).toBeLessThan(1);
    expect(s.totalPaid - s.totalInterest).toBeCloseTo(5_000_000, 0);
    const extra = loanSummary(5_000_000, 0.25, 36, 100_000);
    expect(extra.monthsUsed).toBeLessThan(36);
    expect(extra.totalInterest).toBeLessThan(s.totalInterest);
  });
});

describe('ahorro', () => {
  it('interés compuesto sin tasa es solo la suma de aportes', () => {
    const g = compoundGrowth(1_000_000, 100_000, 0, 2);
    expect(g.final).toBeCloseTo(3_400_000, 0);
    expect(g.rows.length).toBe(2);
  });
  it('con tasa el saldo supera lo aportado', () => {
    const g = compoundGrowth(0, 500_000, 0.1, 10);
    expect(g.contributed).toBe(60_000_000);
    expect(g.final).toBeGreaterThan(g.contributed);
  });
  it('ahorro mensual para meta y meses para lograrla son coherentes', () => {
    const m = savingsForGoal(12_000_000, 0, 0.09, 24);
    expect(m).toBeLessThan(500_000);
    expect(monthsToGoal(12_000_000, 0, m + 1, 0.09)).toBe(24);
    expect(savingsForGoal(1_000, 5_000, 0.09, 12)).toBe(0);
  });
  it('fondo de emergencia según estabilidad y dependientes', () => {
    const f = emergencyFund(2_000_000, 'variable', 1, 3_000_000, 12);
    expect(f.months).toBe(7);
    expect(f.target).toBe(14_000_000);
    expect(f.gap).toBe(11_000_000);
    expect(f.coverage).toBe(1.5);
  });
});

describe('endeudamiento', () => {
  it('clasifica la relación deuda-ingreso', () => {
    expect(debtCapacity({ income: 4_000_000, expenses: 1_500_000, payments: 600_000 }).level).toBe('saludable');
    expect(debtCapacity({ income: 4_000_000, expenses: 1_500_000, payments: 1_100_000 }).level).toBe('aceptable');
    expect(debtCapacity({ income: 4_000_000, expenses: 1_500_000, payments: 2_000_000 }).level).toBe('critico');
  });
  it('la cuota nueva respeta el tope y lo que sobra', () => {
    const d = debtCapacity({ income: 4_000_000, expenses: 1_500_000, payments: 600_000 });
    expect(d.maxNewPayment).toBe(600_000); // tope 30 % (1.200.000) menos cuotas actuales
    const tight = debtCapacity({ income: 4_000_000, expenses: 3_200_000, payments: 600_000 });
    expect(tight.maxNewPayment).toBe(100_000);
    expect(debtCapacity({ income: 3_000_000, expenses: 2_000_000, payments: 1_500_000 }).maxNewPayment).toBe(0);
  });
});

describe('perfil de riesgo', () => {
  const all = (p: number) => Object.fromEntries(RISK_QUESTIONS.map((q) => [q.id, p]));
  it('extremos', () => {
    expect(riskProfile(all(1)).id).toBe('conservador');
    expect(riskProfile(all(4)).id).toBe('arriesgado');
  });
  it('sin fondo de emergencia no pasa de moderado', () => {
    const r = riskProfile({ ...all(4), colchon: 1 });
    expect(r.id).toBe('moderado');
    expect(r.capped).toBe(true);
  });
  it('incompleto no da puntaje', () => {
    expect(Number.isNaN(riskProfile({ plazo: 3 }).score)).toBe(true);
  });
});
