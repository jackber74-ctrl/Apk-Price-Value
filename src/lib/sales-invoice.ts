// Facturación simple: factura de venta en papel o PDF (no es la factura electrónica de la DIAN).
// Aquí solo hay cuentas y validaciones puras, para usarlas en el navegador y en el servidor.

import { estimateTotals, type EstimateItem } from './estimate';
import { RANGE_MAX, parseRangeNumber } from './numbering';

export type Regime = 'no_responsable' | 'responsable';
export const REGIMES: Record<Regime, string> = {
  no_responsable: 'No responsable de IVA',
  responsable: 'Responsable de IVA',
};
export const PAYMENT_FORMS = ['Contado', 'Crédito'] as const;
export const PAYMENT_MEANS = ['Efectivo', 'Transferencia', 'Tarjeta', 'Nequi / Daviplata', 'Otro'] as const;
export const INVOICE_STATUSES = ['Emitida', 'Pagada', 'Anulada'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** Configuración de facturación de cada persona (se guarda en users.inv_*). */
export type InvoiceConfig = {
  /** Índice del siguiente número del rango: 0 = A0000, 26 = A0026 (ver numbering.ts). */
  next: number;
  regime: Regime;
  iva_rate: number; // % por defecto cuando es responsable de IVA
  resolution: string; // texto de la resolución de numeración de la DIAN, si la tiene
  footer: string; // texto libre al pie (cuentas bancarias, garantía…)
};

export type InvoiceParty = { name: string; doc: string; phone: string; email: string; address: string };
export type InvoiceSeller = InvoiceParty & { regime: Regime; resolution: string; footer: string };

export type SalesInvoice = {
  id: number;
  estimate_id: number | null;
  customer_id: number | null;
  customer: InvoiceParty;
  seller: InvoiceSeller;
  prefix: string;
  seq: number;
  number: string;
  issue_date: string;
  due_date: string;
  payment_form: string;
  payment_means: string;
  items: EstimateItem[];
  discount_pct: number;
  iva_pct: number;
  subtotal: number;
  discount: number;
  iva: number;
  total: number;
  paid: number;
  notes: string;
  status: InvoiceStatus;
  void_reason: string;
  dian_number?: string; // número de la factura electrónica hecha en el Facturador Gratuito de la DIAN
  dian_cufe?: string;
  dian_date?: string | null;
  created_at: string;
};

const n = (v: unknown) => {
  const x = typeof v === 'string' ? parseFloat(v.replace(',', '.')) : Number(v);
  return Number.isFinite(x) ? x : 0;
};
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** Formato anterior (prefijo pegado al número, "A26"). Solo lo tienen las facturas emitidas antes del rango A0000. */
export function formatInvoiceNumber(prefix: string, seq: number) {
  return `${cleanPrefix(prefix)}${Math.max(1, Math.floor(seq))}`;
}

/** Prefijo en mayúsculas, solo letras y números, máximo 6 (como los de la DIAN). */
export function cleanPrefix(v: unknown) {
  return String(v ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function cleanConfig(b: Record<string, unknown>): InvoiceConfig {
  const next = parseRangeNumber(b.next);
  return {
    next: next != null && next < RANGE_MAX ? next : 0,
    regime: b.regime === 'responsable' ? 'responsable' : 'no_responsable',
    iva_rate: Math.min(Math.max(n(b.iva_rate), 0), 100),
    resolution: text(b.resolution, 500),
    footer: text(b.footer, 1000),
  };
}

/** Deja solo líneas válidas, con cantidades y precios numéricos y no negativos. */
export function cleanItems(raw: unknown): EstimateItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 200).map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const quote = parseInt(String(o.quote_id), 10);
    return {
      id: text(o.id, 20) || `l${i + 1}`,
      name: text(o.name, 300),
      desc: text(o.desc, 1000),
      kind: o.kind === 'Servicio' ? 'Servicio' : 'Producto',
      qty: Math.max(n(o.qty), 0),
      price: Math.max(n(o.price), 0),
      quote_id: Number.isFinite(quote) ? quote : null,
    };
  });
}

/**
 * Totales de la factura. Si el negocio no es responsable de IVA, la factura no puede cobrar IVA
 * (Art. 437 E.T.), así que se fuerza a 0 aunque llegue otro valor.
 */
export function invoiceTotals(items: EstimateItem[], discountPct: number, ivaPct: number, regime: Regime) {
  const iva = regime === 'responsable' ? Math.min(Math.max(n(ivaPct), 0), 100) : 0;
  const t = estimateTotals(items, discountPct, iva);
  const round = (x: number) => Math.round(x);
  const subtotal = round(t.subtotal);
  const discount = round(t.discount);
  const ivaValue = round(t.iva);
  return { subtotal, discount, base: subtotal - discount, iva: ivaValue, total: subtotal - discount + ivaValue, iva_pct: iva };
}

/** Lo pagado nunca es negativo ni mayor que el total. Sin valor: de contado se paga todo, a crédito nada. */
export function paidAmount(v: unknown, total: number, form: string) {
  if (v === '' || v == null) return form === 'Contado' ? total : 0;
  return Math.min(Math.max(Math.round(n(v)), 0), total);
}

/** Fecha AAAA-MM-DD más N días. */
export function addDays(date: string, days: number) {
  const d = new Date(`${String(date).slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + Math.floor(n(days)));
  return d.toISOString().slice(0, 10);
}

export const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '').slice(0, 10)) && !Number.isNaN(Date.parse(String(v).slice(0, 10)));

/** Revisa lo mínimo para que la factura sea válida antes de emitirla. Devuelve el error o null. */
export function invoiceProblem(d: { customer: InvoiceParty; items: EstimateItem[]; seller: { name: string; doc: string } }) {
  if (!d.seller.name.trim() || !d.seller.doc.trim()) return 'Antes de facturar, escribe el nombre y el NIT o la cédula de tu negocio en Mi cuenta.';
  if (!d.customer.name.trim()) return 'Escribe el nombre o la razón social del cliente.';
  if (!d.customer.doc.trim()) return 'Escribe el NIT o la cédula del cliente (si es consumidor final, usa 222222222222).';
  const lines = d.items.filter((i) => i.name.trim());
  if (!lines.length) return 'Agrega al menos un producto o servicio.';
  if (lines.some((i) => i.qty <= 0)) return 'Hay líneas con cantidad en cero.';
  return null;
}

// ---------- Valor en letras ("Son: ciento veinte mil pesos m/cte") ----------
const UNITS = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco',
  'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

function below1000(x: number): string {
  if (x === 0) return '';
  if (x === 100) return 'cien';
  const h = Math.floor(x / 100);
  const r = x % 100;
  let rest = '';
  if (r < 30) rest = UNITS[r];
  else rest = TENS[Math.floor(r / 10)] + (r % 10 ? ` y ${UNITS[r % 10]}` : '');
  return [HUNDREDS[h], rest].filter(Boolean).join(' ');
}

/** "uno" pasa a "un" delante de mil, millón y pesos ("veintiún mil", "un millón"). */
const apocope = (s: string) => s.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');

export function numberToWords(value: number): string {
  let x = Math.floor(Math.abs(n(value)));
  if (x === 0) return 'cero';
  const parts: string[] = [];
  const millions = Math.floor(x / 1_000_000);
  x %= 1_000_000;
  if (millions) {
    if (millions === 1) parts.push('un millón');
    else parts.push(`${apocope(numberToWords(millions))} millones`);
  }
  const thousands = Math.floor(x / 1000);
  const rest = x % 1000;
  if (thousands) parts.push(thousands === 1 ? 'mil' : `${apocope(below1000(thousands))} mil`);
  if (rest) parts.push(below1000(rest));
  return parts.join(' ');
}

/** "ciento veinte mil pesos m/cte". Para millones exactos: "un millón de pesos m/cte". */
export function amountInWords(value: number) {
  const x = Math.round(Math.abs(n(value)));
  let words = apocope(numberToWords(x));
  if (x >= 1_000_000 && x % 1_000_000 === 0) words += ' de';
  return `${words} ${x === 1 ? 'peso' : 'pesos'} m/cte`;
}
