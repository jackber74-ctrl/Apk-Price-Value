// Retenciones (ReteFuente, ReteIVA, ReteICA) para compras y gastos. Cuentas puras, sin base de datos.
// Tarifas y bases por defecto: tabla de retención en la fuente vigente desde el 1 de julio de 2026
// (Decreto 572 de 2025, UVT 2026 = $52.374). Cada persona puede cambiarlas en Automatización.
import { round2 } from './core';

export type PersonType = 'juridica' | 'natural_declarante' | 'natural_no_declarante';
export const PERSON_TYPES: Record<PersonType, string> = {
  juridica: 'Persona jurídica',
  natural_declarante: 'Persona natural declarante',
  natural_no_declarante: 'Persona natural no declarante',
};

export type WhConcept = {
  key: string;
  label: string;
  base_uvt: number; // base mínima en UVT (0 = desde $0)
  rate: number; // % general (declarantes y personas jurídicas)
  rate_no_decl: number; // % persona natural no declarante
  rate_juridica?: number; // % si la tarifa de persona jurídica es distinta (honorarios)
  account: string; // cuenta 2365 donde queda la retención
  payable: 'proveedores' | 'acreedores'; // a quién se le debe
};

export const WH_CONCEPTS: WhConcept[] = [
  { key: 'compras', label: 'Compras generales', base_uvt: 10, rate: 2.5, rate_no_decl: 3.5, account: '236540', payable: 'proveedores' },
  { key: 'servicios', label: 'Servicios generales', base_uvt: 2, rate: 4, rate_no_decl: 6, account: '236525', payable: 'acreedores' },
  { key: 'honorarios', label: 'Honorarios y comisiones', base_uvt: 0, rate: 10, rate_no_decl: 10, rate_juridica: 11, account: '236515', payable: 'acreedores' },
  { key: 'arriendo_inmuebles', label: 'Arrendamiento de inmuebles', base_uvt: 10, rate: 3.5, rate_no_decl: 3.5, account: '236530', payable: 'acreedores' },
  { key: 'arriendo_muebles', label: 'Arrendamiento de muebles', base_uvt: 0, rate: 4, rate_no_decl: 4, account: '236530', payable: 'acreedores' },
  { key: 'transporte_carga', label: 'Transporte de carga', base_uvt: 2, rate: 1, rate_no_decl: 1, account: '236525', payable: 'acreedores' },
  { key: 'hoteles', label: 'Hoteles y restaurantes', base_uvt: 2, rate: 3.5, rate_no_decl: 3.5, account: '236525', payable: 'acreedores' },
  { key: 'ninguna', label: 'Sin retención', base_uvt: 0, rate: 0, rate_no_decl: 0, account: '', payable: 'proveedores' },
];

export type TaxSettings = {
  uvt: number;
  agente_retenedor: boolean; // ¿la persona debe practicar retención en la fuente?
  reteiva_pct: number; // % del IVA (normalmente 15 %)
  reteica_por_mil: number; // tarifa de ICA del municipio, por mil
  proveedores: string;
  acreedores: string;
  iva_descontable: string;
  reteiva_account: string;
  reteica_account: string;
  overrides: Record<string, { rate?: number; rate_no_decl?: number; base_uvt?: number }>;
};
export const DEFAULT_TAX: TaxSettings = {
  uvt: 52374,
  agente_retenedor: false,
  reteiva_pct: 15,
  reteica_por_mil: 0,
  proveedores: '220505',
  acreedores: '233595',
  iva_descontable: '240810',
  reteiva_account: '236705',
  reteica_account: '236805',
  overrides: {},
};

const num = (v: unknown, d = 0) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(x) ? x : d;
};
const code = (v: unknown, d: string) => String(v ?? '').replace(/\D/g, '').slice(0, 12) || d;

export function cleanTax(raw: unknown): TaxSettings {
  const o = (raw ?? {}) as Record<string, unknown>;
  const ov = (o.overrides ?? {}) as Record<string, Record<string, unknown>>;
  const overrides: TaxSettings['overrides'] = {};
  for (const c of WH_CONCEPTS) {
    const x = ov[c.key];
    if (!x) continue;
    const r: { rate?: number; rate_no_decl?: number; base_uvt?: number } = {};
    if (x.rate !== undefined && x.rate !== '') r.rate = Math.min(Math.max(num(x.rate), 0), 100);
    if (x.rate_no_decl !== undefined && x.rate_no_decl !== '') r.rate_no_decl = Math.min(Math.max(num(x.rate_no_decl), 0), 100);
    if (x.base_uvt !== undefined && x.base_uvt !== '') r.base_uvt = Math.max(num(x.base_uvt), 0);
    if (Object.keys(r).length) overrides[c.key] = r;
  }
  return {
    uvt: Math.max(num(o.uvt, DEFAULT_TAX.uvt), 1),
    agente_retenedor: o.agente_retenedor === true,
    reteiva_pct: Math.min(Math.max(num(o.reteiva_pct, DEFAULT_TAX.reteiva_pct), 0), 100),
    reteica_por_mil: Math.min(Math.max(num(o.reteica_por_mil, 0), 0), 100),
    proveedores: code(o.proveedores, DEFAULT_TAX.proveedores),
    acreedores: code(o.acreedores, DEFAULT_TAX.acreedores),
    iva_descontable: code(o.iva_descontable, DEFAULT_TAX.iva_descontable),
    reteiva_account: code(o.reteiva_account, DEFAULT_TAX.reteiva_account),
    reteica_account: code(o.reteica_account, DEFAULT_TAX.reteica_account),
    overrides,
  };
}

export function concept(key: string, t: TaxSettings): WhConcept {
  const c = WH_CONCEPTS.find((x) => x.key === key) ?? WH_CONCEPTS[WH_CONCEPTS.length - 1];
  return { ...c, ...(t.overrides[c.key] ?? {}) };
}

/** Concepto de retención sugerido según la cuenta del gasto. */
export function suggestConcept(account: string): string {
  if (/^(14|62|71|1520|1524|1528|1540)/.test(account)) return 'compras';
  if (/^(5110|511025|511030|511095)/.test(account)) return 'honorarios';
  if (/^5120/.test(account)) return 'arriendo_inmuebles';
  if (/^(513550|523550)/.test(account)) return 'transporte_carga';
  if (/^5155/.test(account)) return 'hoteles';
  if (/^(5135|5145|5235|7305|7405|5195)/.test(account)) return 'servicios';
  if (/^(5105|5205|5115|5160|5305|5315)/.test(account)) return 'ninguna';
  return 'compras';
}

export function rateFor(c: WhConcept, person: PersonType) {
  if (person === 'juridica' && c.rate_juridica !== undefined) return c.rate_juridica;
  if (person === 'natural_no_declarante') return c.rate_no_decl;
  return c.rate;
}

export type PurchaseLine = { account: string; description: string; base: number; iva_pct: number; concept: string; item_id?: number | null; qty?: number };
export type PurchaseCalc = {
  subtotal: number;
  iva: number;
  retefuente: { concept: string; label: string; account: string; base: number; rate: number; amount: number }[];
  retefuenteTotal: number;
  reteiva: number;
  reteica: number;
  total: number; // a pagar al proveedor
  payable: 'proveedores' | 'acreedores';
};

/**
 * Calcula IVA y retenciones de una compra. La base mínima se compara con el total de la base de cada concepto
 * en la factura (no línea por línea), como lo pide la norma.
 */
export function purchaseTotals(lines: PurchaseLine[], t: TaxSettings, person: PersonType, flags: { retefuente: boolean; reteiva: boolean; reteica: boolean }): PurchaseCalc {
  const subtotal = round2(lines.reduce((a, l) => a + num(l.base), 0));
  const iva = round2(lines.reduce((a, l) => a + Math.round(num(l.base) * (num(l.iva_pct) / 100)), 0));
  const byConcept = new Map<string, number>();
  for (const l of lines) byConcept.set(l.concept, (byConcept.get(l.concept) ?? 0) + num(l.base));
  const retefuente: PurchaseCalc['retefuente'] = [];
  if (flags.retefuente) {
    for (const [key, base] of byConcept) {
      const c = concept(key, t);
      const rate = rateFor(c, person);
      if (!rate || !c.account || base < c.base_uvt * t.uvt) continue;
      retefuente.push({ concept: c.key, label: c.label, account: c.account, base: round2(base), rate, amount: Math.round((base * rate) / 100) });
    }
  }
  const retefuenteTotal = round2(retefuente.reduce((a, r) => a + r.amount, 0));
  const reteiva = flags.reteiva ? Math.round((iva * t.reteiva_pct) / 100) : 0;
  const reteica = flags.reteica && t.reteica_por_mil > 0 ? Math.round((subtotal * t.reteica_por_mil) / 1000) : 0;
  // Si todo es compra de bienes, se le debe a proveedores; si hay servicios, honorarios o arriendos, a acreedores.
  const keys = [...byConcept.keys()];
  const payable = keys.some((k) => concept(k, t).payable === 'acreedores') && !keys.includes('compras') ? 'acreedores' : 'proveedores';
  return { subtotal, iva, retefuente, retefuenteTotal, reteiva, reteica, total: round2(subtotal + iva - retefuenteTotal - reteiva - reteica), payable };
}

export type AgingBucket = 'por_vencer' | 'd1_30' | 'd31_60' | 'd61_90' | 'd90';
export const AGING_LABELS: Record<AgingBucket, string> = {
  por_vencer: 'Por vencer', d1_30: '1 a 30 días', d31_60: '31 a 60 días', d61_90: '61 a 90 días', d90: 'Más de 90 días',
};
/** Días de vencida y franja de edad de una cuenta a una fecha. */
export function agingBucket(due: string, at: string): { days: number; bucket: AgingBucket } {
  const days = Math.floor((Date.parse(`${at}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86400000);
  const bucket: AgingBucket = days <= 0 ? 'por_vencer' : days <= 30 ? 'd1_30' : days <= 60 ? 'd31_60' : days <= 90 ? 'd61_90' : 'd90';
  return { days: Math.max(days, 0), bucket };
}
