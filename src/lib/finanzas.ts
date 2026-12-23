/**
 * Herramientas financieras personales y del negocio.
 * Cálculos orientativos: no son asesoría financiera.
 * Las tasas se reciben como efectiva anual (EA), la forma en que se anuncian en Colombia.
 */

/** Convierte una tasa efectiva anual (0,12 = 12 % EA) a tasa mensual equivalente. */
export function monthlyFromEA(ea: number): number {
  if (!Number.isFinite(ea) || ea <= -1) return 0;
  return Math.pow(1 + ea, 1 / 12) - 1;
}

/** Cuota fija mensual (sistema francés) para un préstamo. */
export function loanPayment(principal: number, monthlyRate: number, months: number): number {
  if (!(principal > 0) || !(months > 0)) return 0;
  if (!(monthlyRate > 0)) return principal / months;
  const f = Math.pow(1 + monthlyRate, months);
  return (principal * monthlyRate * f) / (f - 1);
}

/** Monto máximo que se puede pedir prestado con una cuota dada. */
export function loanFromPayment(payment: number, monthlyRate: number, months: number): number {
  if (!(payment > 0) || !(months > 0)) return 0;
  if (!(monthlyRate > 0)) return payment * months;
  return (payment * (1 - Math.pow(1 + monthlyRate, -months))) / monthlyRate;
}

export type AmortRow = { month: number; payment: number; interest: number; capital: number; balance: number };

export function amortization(principal: number, monthlyRate: number, months: number, extraMonthly = 0): AmortRow[] {
  const base = loanPayment(principal, monthlyRate, months);
  const rows: AmortRow[] = [];
  let balance = principal;
  for (let m = 1; m <= months && balance > 0.5; m++) {
    const interest = balance * Math.max(0, monthlyRate);
    let capital = base - interest + Math.max(0, extraMonthly);
    if (capital > balance) capital = balance;
    balance -= capital;
    rows.push({ month: m, payment: interest + capital, interest, capital, balance: Math.max(0, balance) });
  }
  return rows;
}

export function loanSummary(principal: number, ea: number, months: number, extraMonthly = 0) {
  const r = monthlyFromEA(ea);
  const payment = loanPayment(principal, r, months);
  const rows = amortization(principal, r, months, extraMonthly);
  const totalPaid = rows.reduce((s, x) => s + x.payment, 0);
  const totalInterest = rows.reduce((s, x) => s + x.interest, 0);
  return { monthlyRate: r, payment, rows, totalPaid, totalInterest, monthsUsed: rows.length };
}

/* ---------- Interés compuesto ---------- */

export type GrowthRow = { year: number; contributed: number; interest: number; balance: number };

export function compoundGrowth(initial: number, monthly: number, ea: number, years: number) {
  const r = monthlyFromEA(ea);
  const months = Math.max(0, Math.round(years * 12));
  let balance = Math.max(0, initial);
  let contributed = balance;
  const rows: GrowthRow[] = [];
  for (let m = 1; m <= months; m++) {
    balance = balance * (1 + r) + Math.max(0, monthly);
    contributed += Math.max(0, monthly);
    if (m % 12 === 0 || m === months) {
      rows.push({ year: Math.ceil(m / 12), contributed, interest: balance - contributed, balance });
    }
  }
  return { final: balance, contributed, interest: balance - contributed, rows };
}

/** Ahorro mensual necesario para llegar a una meta. */
export function savingsForGoal(goal: number, initial: number, ea: number, months: number): number {
  if (!(months > 0)) return Math.max(0, goal - initial);
  const r = monthlyFromEA(ea);
  const fvInitial = Math.max(0, initial) * Math.pow(1 + r, months);
  const missing = goal - fvInitial;
  if (missing <= 0) return 0;
  if (!(r > 0)) return missing / months;
  return (missing * r) / (Math.pow(1 + r, months) - 1);
}

/** Meses para llegar a una meta ahorrando una cuota fija (Infinity si nunca llega). */
export function monthsToGoal(goal: number, initial: number, monthly: number, ea: number, cap = 1200): number {
  const r = monthlyFromEA(ea);
  let b = Math.max(0, initial);
  if (b >= goal) return 0;
  for (let m = 1; m <= cap; m++) {
    b = b * (1 + r) + Math.max(0, monthly);
    if (b >= goal) return m;
  }
  return Infinity;
}

/* ---------- Fondo de emergencia ---------- */

export type Stability = 'estable' | 'variable' | 'independiente';
export const STABILITY_MONTHS: Record<Stability, number> = { estable: 3, variable: 6, independiente: 9 };

export function emergencyFund(monthlyEssentials: number, stability: Stability, dependents: number, saved: number, monthsToBuild: number) {
  const months = STABILITY_MONTHS[stability] + (dependents > 0 ? Math.min(3, dependents) : 0);
  const target = Math.max(0, monthlyEssentials) * months;
  const gap = Math.max(0, target - Math.max(0, saved));
  const monthly = monthsToBuild > 0 ? gap / monthsToBuild : gap;
  const coverage = monthlyEssentials > 0 ? Math.max(0, saved) / monthlyEssentials : 0;
  return { months, target, gap, monthly, coverage, progress: target > 0 ? Math.min(1, Math.max(0, saved) / target) : 0 };
}

/* ---------- Capacidad de endeudamiento ---------- */

export type DebtLevel = 'saludable' | 'aceptable' | 'alto' | 'critico';

export const DEBT_LEVELS: Record<DebtLevel, { label: string; text: string }> = {
  saludable: { label: 'Saludable', text: 'Tus deudas ocupan una parte pequeña de tus ingresos. Tienes margen para imprevistos.' },
  aceptable: { label: 'Aceptable', text: 'Estás en el límite recomendado. Antes de pedir otro crédito, revisa si de verdad lo necesitas.' },
  alto: { label: 'Alto', text: 'Gran parte de tu ingreso se va en cuotas. Lo prudente es no tomar deudas nuevas y abonar a las más caras.' },
  critico: { label: 'Crítico', text: 'Las cuotas superan lo que tu ingreso puede sostener. Busca reorganizar o refinanciar tus deudas cuanto antes.' },
};

export function debtLevel(ratio: number): DebtLevel {
  if (ratio <= 0.2) return 'saludable';
  if (ratio <= 0.3) return 'aceptable';
  if (ratio <= 0.4) return 'alto';
  return 'critico';
}

export type DebtInput = {
  income: number;        // ingreso mensual neto (personal o del negocio)
  expenses: number;      // gastos fijos mensuales sin contar cuotas de deuda
  payments: number;      // cuotas mensuales de deudas actuales
  totalDebt?: number;    // saldo total de deudas (opcional)
  limit?: number;        // tope de cuotas sobre el ingreso (por defecto 30 %)
  ea?: number;           // tasa EA para estimar el monto que se podría pedir
  months?: number;       // plazo en meses para esa estimación
};

export function debtCapacity(i: DebtInput) {
  const income = Math.max(0, i.income);
  const limit = i.limit ?? 0.3;
  const ratio = income > 0 ? Math.max(0, i.payments) / income : Infinity;
  const free = income - Math.max(0, i.expenses) - Math.max(0, i.payments);
  const byRatio = income * limit - Math.max(0, i.payments);
  // La cuota nueva no puede pasar el tope recomendado ni comerse más de la mitad de lo que sobra.
  const maxNewPayment = Math.max(0, Math.min(byRatio, free * 0.5));
  const months = i.months ?? 36;
  const maxLoan = loanFromPayment(maxNewPayment, monthlyFromEA(i.ea ?? 0.25), months);
  const debtToAnnualIncome = income > 0 && i.totalDebt ? i.totalDebt / (income * 12) : 0;
  const level = income > 0 ? debtLevel(ratio) : 'critico';
  return { ratio, level, free, maxNewPayment, maxLoan, months, debtToAnnualIncome };
}

/* ---------- Perfil de riesgo del inversionista ---------- */

export type RiskOption = { text: string; points: number };
export type RiskQuestion = { id: string; text: string; options: RiskOption[] };

export const RISK_QUESTIONS: RiskQuestion[] = [
  {
    id: 'plazo', text: '¿En cuánto tiempo crees que vas a necesitar este dinero?',
    options: [
      { text: 'En menos de 1 año', points: 1 },
      { text: 'Entre 1 y 3 años', points: 2 },
      { text: 'Entre 3 y 7 años', points: 3 },
      { text: 'En más de 7 años', points: 4 },
    ],
  },
  {
    id: 'objetivo', text: '¿Qué buscas principalmente con tu inversión?',
    options: [
      { text: 'Que no pierda valor, aunque gane poco', points: 1 },
      { text: 'Un rendimiento estable y algo por encima de la inflación', points: 2 },
      { text: 'Hacer crecer el capital con algunas subidas y bajadas', points: 3 },
      { text: 'El mayor crecimiento posible, aunque haya años malos', points: 4 },
    ],
  },
  {
    id: 'caida', text: 'Si tu inversión de $10.000.000 baja a $8.000.000 en un mes, ¿qué harías?',
    options: [
      { text: 'Retiro todo para no perder más', points: 1 },
      { text: 'Retiro una parte', points: 2 },
      { text: 'Espero a que se recupere', points: 3 },
      { text: 'Aprovecho y meto más dinero', points: 4 },
    ],
  },
  {
    id: 'experiencia', text: '¿Qué experiencia tienes invirtiendo?',
    options: [
      { text: 'Ninguna, solo cuenta de ahorros', points: 1 },
      { text: 'CDT o fondos de inversión colectiva', points: 2 },
      { text: 'Fondos de acciones, ETF o finca raíz', points: 3 },
      { text: 'Acciones, divisas o criptoactivos directamente', points: 4 },
    ],
  },
  {
    id: 'porcion', text: '¿Qué parte de tus ahorros totales representa esta inversión?',
    options: [
      { text: 'Más de la mitad', points: 1 },
      { text: 'Entre el 25 % y el 50 %', points: 2 },
      { text: 'Entre el 10 % y el 25 %', points: 3 },
      { text: 'Menos del 10 %', points: 4 },
    ],
  },
  {
    id: 'colchon', text: '¿Tienes un fondo de emergencia aparte de este dinero?',
    options: [
      { text: 'No tengo', points: 1 },
      { text: 'Me alcanza para menos de 3 meses', points: 2 },
      { text: 'Para 3 a 6 meses', points: 3 },
      { text: 'Para más de 6 meses', points: 4 },
    ],
  },
  {
    id: 'ingresos', text: '¿Cómo ves tus ingresos en los próximos años?',
    options: [
      { text: 'Inciertos, pueden bajar', points: 1 },
      { text: 'Más o menos iguales', points: 2 },
      { text: 'Estables y con tendencia a subir', points: 3 },
      { text: 'Crecientes y con varias fuentes', points: 4 },
    ],
  },
  {
    id: 'eleccion', text: '¿Cuál de estas opciones escogerías para un año?',
    options: [
      { text: 'Ganar seguro un 8 %', points: 1 },
      { text: 'Entre +3 % y +14 %', points: 2 },
      { text: 'Entre −5 % y +22 %', points: 3 },
      { text: 'Entre −15 % y +35 %', points: 4 },
    ],
  },
];

export type RiskProfileId = 'conservador' | 'moderado' | 'balanceado' | 'arriesgado';

export const RISK_PROFILES: Record<RiskProfileId, {
  label: string; text: string; mix: { liquidez: number; rentaFija: number; rentaVariable: number }; examples: string;
}> = {
  conservador: {
    label: 'Conservador',
    text: 'Para ti lo más importante es proteger tu dinero. Prefieres ganar menos con tal de no ver pérdidas.',
    mix: { liquidez: 30, rentaFija: 60, rentaVariable: 10 },
    examples: 'Cuentas de ahorro de alto rendimiento, CDT, fondos de inversión colectiva a la vista o de renta fija.',
  },
  moderado: {
    label: 'Moderado',
    text: 'Aceptas pequeñas variaciones a cambio de un rendimiento algo mayor, pero sin sobresaltos fuertes.',
    mix: { liquidez: 15, rentaFija: 60, rentaVariable: 25 },
    examples: 'CDT escalonados, fondos de renta fija de mediano plazo y una porción pequeña en fondos de acciones.',
  },
  balanceado: {
    label: 'Balanceado',
    text: 'Buscas hacer crecer tu capital y entiendes que en algunos periodos habrá caídas que luego se recuperan.',
    mix: { liquidez: 10, rentaFija: 45, rentaVariable: 45 },
    examples: 'Combinación de renta fija con fondos de acciones o ETF diversificados, a varios años.',
  },
  arriesgado: {
    label: 'Arriesgado',
    text: 'Priorizas el crecimiento a largo plazo y toleras caídas importantes sin cambiar tu plan.',
    mix: { liquidez: 5, rentaFija: 25, rentaVariable: 70 },
    examples: 'ETF globales, acciones, finca raíz o negocios propios, siempre con horizonte largo y diversificación.',
  },
};

export function riskProfile(answers: Record<string, number>) {
  const pts = RISK_QUESTIONS.map((q) => answers[q.id]).filter((x): x is number => typeof x === 'number');
  const total = pts.reduce((s, x) => s + x, 0);
  const max = RISK_QUESTIONS.length * 4;
  const min = RISK_QUESTIONS.length;
  const score = pts.length === RISK_QUESTIONS.length ? (total - min) / (max - min) : NaN; // 0 a 1
  let id: RiskProfileId = 'conservador';
  if (score > 0.25) id = 'moderado';
  if (score > 0.5) id = 'balanceado';
  if (score > 0.75) id = 'arriesgado';
  // Sin colchón o con plazo muy corto, el perfil no pasa de moderado.
  const capped = (answers.colchon === 1 || answers.plazo === 1) && (id === 'balanceado' || id === 'arriesgado');
  if (capped) id = 'moderado';
  return { answered: pts.length, total, score, id, capped, ...RISK_PROFILES[id] };
}
