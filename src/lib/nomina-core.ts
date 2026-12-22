// Nómina Colombia: liquidación de un período por empleado (cálculo puro, sin base de datos).
// Valores y porcentajes de ley; revísalos cada año con tu contador (salario mínimo, auxilio, jornada, recargos).

export type YearValues = { smmlv: number; aux: number; source: string };
/** Salario mínimo y auxilio de transporte por año. */
export const YEAR_VALUES: Record<number, YearValues> = {
  2025: { smmlv: 1_423_500, aux: 200_000, source: 'Decretos 2292 y 2293 de 2024' },
  2026: { smmlv: 1_750_905, aux: 249_095, source: 'Decretos 1469 y 1470 de 2025 (ajuste transitorio Decreto 0159 de 2026)' },
  2027: { smmlv: 1_927_746, aux: 294_254, source: 'Acuerdo de concertación del 15 de diciembre de 2026: confirma el decreto' },
};
export function yearValues(year: number, override?: Partial<YearValues>): YearValues {
  const known = YEAR_VALUES[year] ?? YEAR_VALUES[Math.max(...Object.keys(YEAR_VALUES).map(Number).filter((y) => y <= year))] ?? YEAR_VALUES[2026];
  return { ...known, ...Object.fromEntries(Object.entries(override ?? {}).filter(([, v]) => Number(v) > 0)) } as YearValues;
}

/** Jornada máxima semanal (Ley 2101 de 2021): 44 h desde jul-2025, 42 h desde jul-2026. */
export function weeklyHours(date: string) {
  if (date >= '2026-07-15') return 42;
  if (date >= '2025-07-15') return 44;
  return 46;
}
/** Recargo dominical y festivo (Ley 2466 de 2025): 80 % desde jul-2025, 90 % desde jul-2026, 100 % desde jul-2027. */
export function sundayRate(date: string) {
  if (date >= '2027-07-01') return 1;
  if (date >= '2026-07-01') return 0.9;
  if (date >= '2025-07-01') return 0.8;
  return 0.75;
}

/** Tarifas ARL por clase de riesgo (Decreto 1772 de 1994), en %. */
export const ARL_RATES: Record<number, number> = { 1: 0.522, 2: 1.044, 3: 2.436, 4: 4.35, 5: 6.96 };

export type PayrollSettings = {
  /** Exonerado de salud del empleador, SENA e ICBF (art. 114-1 E.T.) para quienes ganan menos de 10 mínimos. */
  exonerated: boolean;
  smmlv?: number;
  aux?: number;
};
export const DEFAULT_PAYROLL: PayrollSettings = { exonerated: true };

export type EmployeeBase = { id: number; name: string; doc: string; salary: number; arl_class: number; integral?: boolean };
/** Novedades del período (todo opcional salvo los días). */
export type Novelties = {
  days: number;
  hed?: number; // horas extra diurnas (×1,25)
  hen?: number; // horas extra nocturnas (×1,75)
  hedf?: number; // extra diurna dominical o festiva (×2,00)
  henf?: number; // extra nocturna dominical o festiva (×2,50)
  rn?: number; // horas con recargo nocturno (+35 %)
  rdf?: number; // horas ordinarias en domingo o festivo (+recargo dominical)
  commissions?: number;
  bonus?: number; // bonificación que es salario
  bonus_ns?: number; // bonificación no salarial (no suma a aportes ni prestaciones)
  loans?: number; // cuota de préstamo al empleado
  other_ded?: number; // otros descuentos (libranzas, embargos, anticipos)
};

export type Payslip = {
  employee_id: number; name: string; doc: string; days: number;
  basic: number; overtime: number; commissions: number; bonus: number; bonus_ns: number; transport: number; earned: number;
  ibc: number; health: number; pension: number; fsp: number; loans: number; other_ded: number; deductions: number; net: number;
  er_health: number; er_pension: number; arl: number; ccf: number; icbf: number; sena: number; employer: number;
  cesantias: number; intereses: number; prima: number; vacaciones: number; provisions: number;
  cost: number;
};

const r = (n: number) => Math.round(n);
/** Los aportes de la PILA se redondean al múltiplo de 100 siguiente. */
const r100 = (n: number) => (n > 0 ? Math.ceil(Math.round(n) / 100) * 100 : 0);
const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** Fondo de solidaridad pensional según el IBC mensual en salarios mínimos. */
export function fspRate(ibcMonthly: number, smmlv: number) {
  const n = ibcMonthly / smmlv;
  if (n < 4) return 0;
  if (n < 16) return 0.01;
  if (n < 17) return 0.012;
  if (n < 18) return 0.014;
  if (n < 19) return 0.016;
  if (n < 20) return 0.018;
  return 0.02;
}

/** Liquida a un empleado en un período (date = fecha de corte, para la jornada y los recargos vigentes). */
export function payslip(e: EmployeeBase, nov: Novelties, date: string, s: PayrollSettings): Payslip {
  const y = yearValues(Number(date.slice(0, 4)), { smmlv: s.smmlv, aux: s.aux });
  const days = Math.min(Math.max(Math.round(num(nov.days)), 0), 30);
  const salary = num(e.salary);
  const hourly = salary / ((weeklyHours(date) / 6) * 30);
  const basic = r((salary * days) / 30);
  const overtime = r(hourly * (num(nov.hed) * 1.25 + num(nov.hen) * 1.75 + num(nov.hedf) * 2 + num(nov.henf) * 2.5 + num(nov.rn) * 0.35 + num(nov.rdf) * sundayRate(date)));
  const commissions = r(num(nov.commissions));
  const bonus = r(num(nov.bonus));
  const bonus_ns = r(num(nov.bonus_ns));
  const salarial = basic + overtime + commissions + bonus;
  // Auxilio de transporte: a quien devenga hasta 2 salarios mínimos (no aplica al salario integral).
  const transport = !e.integral && salary <= 2 * y.smmlv ? r((y.aux * days) / 30) : 0;
  const earned = salarial + transport + bonus_ns;

  // IBC: lo salarial (70 % si es salario integral), mínimo un salario mínimo proporcional, máximo 25.
  const base = e.integral ? salarial * 0.7 : salarial;
  const ibc = days ? r(Math.min(Math.max(base, (y.smmlv * days) / 30), (25 * y.smmlv * days) / 30)) : 0;
  const health = r100(ibc * 0.04);
  const pension = r100(ibc * 0.04);
  const fsp = r100(ibc * fspRate(days ? (ibc * 30) / days : 0, y.smmlv));
  const loans = r(num(nov.loans));
  const other_ded = r(num(nov.other_ded));
  const deductions = health + pension + fsp + loans + other_ded;
  const net = earned - deductions;

  const exo = s.exonerated && salary < 10 * y.smmlv && !e.integral;
  const er_health = exo ? 0 : r100(ibc * 0.085);
  const er_pension = r100(ibc * 0.12);
  const arl = r100((ibc * (ARL_RATES[e.arl_class] ?? ARL_RATES[1])) / 100);
  const ccf = r100(ibc * 0.04);
  const icbf = exo ? 0 : r100(ibc * 0.03);
  const sena = exo ? 0 : r100(ibc * 0.02);
  const employer = er_health + er_pension + arl + ccf + icbf + sena;

  // Prestaciones (provisión del período): el salario integral ya las incluye, salvo vacaciones.
  const prestBase = salarial + transport;
  const cesantias = e.integral ? 0 : r(prestBase / 12);
  const intereses = e.integral ? 0 : r(cesantias * 0.12);
  const prima = e.integral ? 0 : r(prestBase / 12);
  const vacaciones = r((basic * 15) / 360);
  const provisions = cesantias + intereses + prima + vacaciones;

  return {
    employee_id: e.id, name: e.name, doc: e.doc, days,
    basic, overtime, commissions, bonus, bonus_ns, transport, earned,
    ibc, health, pension, fsp, loans, other_ded, deductions, net,
    er_health, er_pension, arl, ccf, icbf, sena, employer,
    cesantias, intereses, prima, vacaciones, provisions,
    cost: earned + employer + provisions,
  };
}

export const PAYSLIP_KEYS = ['basic', 'overtime', 'commissions', 'bonus', 'bonus_ns', 'transport', 'earned', 'health', 'pension', 'fsp', 'loans', 'other_ded', 'deductions', 'net',
  'er_health', 'er_pension', 'arl', 'ccf', 'icbf', 'sena', 'employer', 'cesantias', 'intereses', 'prima', 'vacaciones', 'provisions', 'cost'] as const;
export type Totals = Record<(typeof PAYSLIP_KEYS)[number], number>;
export function totals(slips: Payslip[]): Totals {
  return Object.fromEntries(PAYSLIP_KEYS.map((k) => [k, slips.reduce((a, s) => a + s[k], 0)])) as Totals;
}

export type PayLine = { account_code: string; debit: number; credit: number; employee_id: number | null; entity?: 'eps' | 'afp' | 'arl' | 'ccf'; description: string };
/** Asiento de la nómina: gasto por concepto, aportes y provisiones contra sus pasivos (un renglón por empleado donde va su tercero). */
export function payrollLines(slips: Payslip[]): PayLine[] {
  const out: PayLine[] = [];
  const d = (code: string, v: number, description: string, employee_id: number | null = null) => v > 0 && out.push({ account_code: code, debit: v, credit: 0, employee_id, description });
  const c = (code: string, v: number, description: string, employee_id: number | null, entity?: PayLine['entity']) => v > 0 && out.push({ account_code: code, debit: 0, credit: v, employee_id, entity, description });
  const t = totals(slips);
  d('510506', t.basic, 'Sueldos');
  d('510515', t.overtime, 'Horas extras y recargos');
  d('510518', t.commissions, 'Comisiones');
  d('510548', t.bonus + t.bonus_ns, 'Bonificaciones');
  d('510527', t.transport, 'Auxilio de transporte');
  d('510569', t.er_health, 'Aporte salud empleador');
  d('510570', t.er_pension, 'Aporte pensión empleador');
  d('510568', t.arl, 'ARL');
  d('510572', t.ccf, 'Caja de compensación');
  d('510575', t.icbf, 'ICBF');
  d('510578', t.sena, 'SENA');
  d('510530', t.cesantias, 'Provisión cesantías');
  d('510533', t.intereses, 'Provisión intereses sobre cesantías');
  d('510536', t.prima, 'Provisión prima de servicios');
  d('510539', t.vacaciones, 'Provisión vacaciones');
  for (const s of slips) {
    c('250505', s.net, `Neto a pagar ${s.name}`, s.employee_id);
    c('237005', s.health + s.er_health, `Salud ${s.name}`, s.employee_id, 'eps');
    c('238030', s.pension + s.er_pension + s.fsp, `Pensión ${s.name}`, s.employee_id, 'afp');
    c('237006', s.arl, `ARL ${s.name}`, s.employee_id, 'arl');
    c('237010', s.ccf + s.icbf + s.sena, `Parafiscales ${s.name}`, s.employee_id, 'ccf');
    c('136595', s.loans, `Cuota préstamo ${s.name}`, s.employee_id);
    c('238095', s.other_ded, `Otros descuentos ${s.name}`, s.employee_id);
    c('251010', s.cesantias, `Cesantías ${s.name}`, s.employee_id);
    c('251505', s.intereses, `Intereses cesantías ${s.name}`, s.employee_id);
    c('252005', s.prima, `Prima ${s.name}`, s.employee_id);
    c('252505', s.vacaciones, `Vacaciones ${s.name}`, s.employee_id);
  }
  return out;
}

/** Resumen para pagar la planilla PILA: cuánto va a cada entidad. */
export function pilaSummary(slips: (Payslip & { eps?: string; afp?: string; arl_name?: string; ccf_name?: string })[]) {
  const by = new Map<string, { entity: string; kind: string; value: number }>();
  const add = (kind: string, entity: string | undefined, v: number) => {
    if (!v) return;
    const k = `${kind}|${entity || 'Sin definir'}`;
    const cur = by.get(k) ?? { entity: entity || 'Sin definir', kind, value: 0 };
    cur.value += v;
    by.set(k, cur);
  };
  for (const s of slips) {
    add('Salud (EPS)', s.eps, s.health + s.er_health);
    add('Pensión (AFP)', s.afp, s.pension + s.er_pension + s.fsp);
    add('Riesgos laborales (ARL)', s.arl_name, s.arl);
    add('Caja de compensación', s.ccf_name, s.ccf);
    add('ICBF', 'ICBF', s.icbf);
    add('SENA', 'SENA', s.sena);
  }
  return [...by.values()];
}
