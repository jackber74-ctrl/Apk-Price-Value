// Planes, precios (COP) y qué incluye cada uno. Lo comparten el servidor (para bloquear) y las pantallas (para mostrar).

export type PlanId = 'free' | 'pro' | 'plus' | 'max';
export type Period = 'monthly' | 'semester' | 'annual';
/** save = guardar y cotizador · search = buscador de proveedores · advanced = modo avanzado completo */
export type Feature = 'save' | 'search' | 'advanced';

/** Todos los planes, de menor a mayor. 'plus' (antes «Pro+») ya no se ofrece: quien lo tenga vigente usa Negocio. */
export const PLAN_ORDER: PlanId[] = ['free', 'pro', 'plus', 'max'];
/** Planes que se muestran y se venden. */
export const OFFERED_PLANS: PlanId[] = ['free', 'pro', 'max'];
export const PERIODS: Period[] = ['monthly', 'semester', 'annual'];
export const PERIOD_MONTHS: Record<Period, number> = { monthly: 1, semester: 6, annual: 12 };
export const PERIOD_LABEL: Record<Period, string> = { monthly: 'Mensual', semester: 'Semestral', annual: 'Anual' };
export const PERIOD_UNIT: Record<Period, string> = { monthly: 'mes', semester: 'semestre', annual: 'año' };

export type PlanInfo = { id: PlanId; name: string; tagline: string; includes: string[] };

const NEGOCIO_INCLUDES = [
  'Todo lo de Emprendedor',
  'Modo avanzado: recetas, mano de obra con prestaciones, equipos y reparto de gastos fijos',
  'Alertas de margen cuando sube un insumo, con el precio nuevo sugerido',
  'Buscador y comparador de proveedores en línea',
  'Contabilidad: PUC, compras con retenciones, bancos, inventario, impuestos e informes',
  'Las actualizaciones futuras',
];

export const PLANS: Record<PlanId, PlanInfo> = {
  free: {
    id: 'free', name: 'Gratis', tagline: 'Para sacar un precio rápido',
    includes: ['Calculadora de costo y precio de cualquier producto o servicio', 'Precio por canal con canales de ejemplo', 'Herramientas financieras', 'Sin guardar datos'],
  },
  pro: {
    id: 'pro', name: 'Emprendedor', tagline: 'Cobra bien y cotiza',
    includes: [
      'Todo lo de Gratis',
      'Guardar cálculos, insumos y gastos fijos',
      'Tus canales de venta con sus comisiones (datáfono, Mercado Libre, domicilios…)',
      'Cotizaciones con tu logo y factura de venta simple',
      'Exportar para el Facturador Gratuito DIAN',
    ],
  },
  // Plan anterior («Pro+»): ya no se vende; quien lo tenga vigente recibe todo lo de Negocio.
  plus: { id: 'plus', name: 'Negocio', tagline: 'Todo para manejar tu negocio', includes: NEGOCIO_INCLUDES },
  max: { id: 'max', name: 'Negocio', tagline: 'Todo para manejar tu negocio', includes: NEGOCIO_INCLUDES },
};

/** Precio en pesos colombianos por periodo completo. */
export const PRICES: Record<Exclude<PlanId, 'free'>, Record<Period, number>> = {
  pro: { monthly: 14900, semester: 74900, annual: 129900 },
  plus: { monthly: 34900, semester: 174900, annual: 299900 },
  max: { monthly: 34900, semester: 174900, annual: 299900 },
};

export const FEATURE_MIN: Record<Feature, PlanId> = { save: 'pro', search: 'max', advanced: 'max' };

export const planLevel = (p: PlanId) => PLAN_ORDER.indexOf(p);
export const planHas = (plan: PlanId, feature: Feature) => planLevel(plan) >= planLevel(FEATURE_MIN[feature]);
export const isPlanId = (v: unknown): v is PlanId => PLAN_ORDER.includes(v as PlanId);
export const isPeriod = (v: unknown): v is Period => PERIODS.includes(v as Period);

/** Lo que cuesta el periodo y cuánto se ahorra frente a pagar mes a mes. */
export function pricing(plan: Exclude<PlanId, 'free'>, period: Period) {
  const price = PRICES[plan][period];
  const full = PRICES[plan].monthly * PERIOD_MONTHS[period];
  const saved = full - price;
  return { price, full, saved, pct: full > 0 ? Math.round((saved / full) * 100) : 0, perMonth: price / PERIOD_MONTHS[period] };
}

/** Mayor ahorro porcentual que ofrece un periodo entre los planes de pago (para la barra del selector). */
export function bestSaving(period: Period) {
  return Math.max(...OFFERED_PLANS.filter((p): p is Exclude<PlanId, 'free'> => p !== 'free').map((p) => pricing(p, period).pct));
}

export type PlanRow = { plan: string | null; plan_lifetime: boolean | null; plan_expires_at: string | Date | null };

/** Plan que vale hoy: de por vida es el máximo; uno de pago vencido vuelve a Free. */
export function effectivePlan(row: PlanRow | undefined, now = new Date()): PlanId {
  if (!row) return 'free';
  if (row.plan_lifetime) return 'max';
  const plan = isPlanId(row.plan) ? row.plan : 'free';
  if (plan === 'free') return 'free';
  if (!row.plan_expires_at || new Date(row.plan_expires_at).getTime() < now.getTime()) return 'free';
  // El plan anterior «Pro+» ya no existe: mientras esté vigente, tiene todo lo de Negocio.
  return plan === 'plus' ? 'max' : plan;
}

/** Pesos colombianos por dólar. Solo se usa si la pasarela cobra en dólares (PAY_CURRENCY=USD). */
export const USD_COP = 3700;

/** Precio del periodo en pesos. */
export const priceCop = (plan: Exclude<PlanId, 'free'>, period: Period) => PRICES[plan][period];

/** Lo mismo que pricing(): los precios ya están en pesos. */
export const pricingCop = (plan: Exclude<PlanId, 'free'>, period: Period) => pricing(plan, period);

/** $25.900 (separador de miles con punto, sin decimales). */
export const cop = (v: number) => `$${String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

export const usd = (v: number) => `US$${Number.isInteger(v) ? v : v.toFixed(2).replace('.', ',')}`;
