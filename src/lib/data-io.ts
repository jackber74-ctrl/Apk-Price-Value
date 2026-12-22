// Importar datos del negocio (productos, insumos, gastos fijos, ventas históricas) desde Excel o CSV.
// Solo interpreta filas; guardar lo hace src/lib/data-import.ts. Funciona en el navegador y en el servidor.
import { findCol, normHeader, parseAmount, parseDate, type ImportResult } from './acc/io';
import { FREQUENCY_MONTHS } from './pricing';

const get = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? '').trim() : '');
/** 19, 19 %, 0,19 o 0.19 → 0.19 */
export function parseRate(v: unknown): number {
  const s = String(v ?? '').replace('%', '').replace(',', '.').trim();
  const x = parseFloat(s);
  if (!Number.isFinite(x) || x < 0) return 0;
  return x > 1 ? Math.round(x * 100) / 10000 : x;
}
const yes = (v: string) => /^(s|si|sí|x|1|true|verdadero|y|yes)$/i.test(v.trim());
const no = (v: string) => /^(n|no|0|false|falso)$/i.test(v.trim());

export type ProductImport = {
  name: string; kind: 'Producto' | 'Servicio'; category: string; current_price: number | null; units_month: number; other_var_cost: number;
  iva_pct: number | null; competitor_price: number | null; stock: number; unit_cost: number;
};
export function mapProducts(table: string[][]): ImportResult<ProductImport> {
  const [head = [], ...body] = table;
  const c = {
    name: findCol(head, ['nombre', 'producto', 'servicio', 'descripcion']),
    kind: findCol(head, ['tipo']),
    category: findCol(head, ['categoria', 'linea', 'grupo']),
    price: findCol(head, ['precio de venta', 'precio venta', 'precio actual', 'precio']),
    units: findCol(head, ['unidades al mes', 'unidades mes', 'ventas al mes']),
    other: findCol(head, ['otros costos variables', 'otros costos', 'costo variable']),
    iva: findCol(head, ['iva']),
    comp: findCol(head, ['precio competencia', 'competencia']),
    stock: findCol(head, ['cantidad en inventario', 'inventario', 'existencias', 'stock', 'cantidad']),
    cost: findCol(head, ['costo unitario', 'costo unidad', 'costo']),
  };
  if (c.name < 0) return { rows: [], errors: ['El archivo debe tener una columna «Nombre» o «Producto».'] };
  const errors: string[] = [];
  const seen = new Set<string>();
  const rows = body.flatMap((r, i) => {
    const name = get(r, c.name).slice(0, 200);
    if (!name) { errors.push(`Fila ${i + 2}: falta el nombre.`); return []; }
    const key = normHeader(name);
    if (seen.has(key)) { errors.push(`Fila ${i + 2}: «${name}» está repetido en el archivo.`); return []; }
    seen.add(key);
    const opt = (col: number) => (get(r, col) ? Math.abs(parseAmount(get(r, col))) : null);
    return [{
      name, kind: normHeader(get(r, c.kind)).startsWith('serv') ? 'Servicio' as const : 'Producto' as const, category: get(r, c.category).slice(0, 80),
      current_price: opt(c.price), units_month: Math.abs(parseAmount(get(r, c.units))), other_var_cost: Math.abs(parseAmount(get(r, c.other))),
      iva_pct: get(r, c.iva) ? parseRate(get(r, c.iva)) : null, competitor_price: opt(c.comp),
      stock: Math.abs(parseAmount(get(r, c.stock))), unit_cost: Math.abs(parseAmount(get(r, c.cost))),
    }];
  });
  return { rows, errors };
}

export type SupplyImport = {
  name: string; category: string; supplier: string; presentation: string; qty: number; unit: string; price: number; iva_pct: number; waste_pct: number; url: string; price_date: string | null;
};
export function mapSupplies(table: string[][]): ImportResult<SupplyImport> {
  const [head = [], ...body] = table;
  const c = {
    name: findCol(head, ['nombre', 'insumo', 'material', 'descripcion']),
    category: findCol(head, ['categoria', 'grupo']),
    supplier: findCol(head, ['proveedor']),
    presentation: findCol(head, ['presentacion', 'empaque']),
    qty: findCol(head, ['cantidad por presentacion', 'cantidad', 'contenido']),
    unit: findCol(head, ['unidad', 'unidad de medida']),
    price: findCol(head, ['precio', 'valor', 'costo']),
    iva: findCol(head, ['iva']),
    waste: findCol(head, ['merma', 'desperdicio']),
    url: findCol(head, ['enlace', 'url', 'link']),
    date: findCol(head, ['fecha precio', 'fecha']),
  };
  if (c.name < 0 || c.price < 0) return { rows: [], errors: ['El archivo debe tener columnas «Nombre» y «Precio».'] };
  const errors: string[] = [];
  const seen = new Set<string>();
  const rows = body.flatMap((r, i) => {
    const name = get(r, c.name).slice(0, 200);
    if (!name) { errors.push(`Fila ${i + 2}: falta el nombre.`); return []; }
    const key = normHeader(name);
    if (seen.has(key)) { errors.push(`Fila ${i + 2}: «${name}» está repetido en el archivo.`); return []; }
    seen.add(key);
    const qty = Math.abs(parseAmount(get(r, c.qty)));
    return [{
      name, category: get(r, c.category).slice(0, 80), supplier: get(r, c.supplier).slice(0, 200), presentation: get(r, c.presentation).slice(0, 80),
      qty: qty > 0 ? qty : 1, unit: get(r, c.unit).slice(0, 20) || 'und', price: Math.abs(parseAmount(get(r, c.price))),
      iva_pct: parseRate(get(r, c.iva)), waste_pct: Math.min(parseRate(get(r, c.waste)), 0.99), url: get(r, c.url).slice(0, 500), price_date: parseDate(get(r, c.date)),
    }];
  });
  return { rows, errors };
}

export type FixedImport = { name: string; category: string; amount: number; frequency: string; mandatory: boolean };
export function mapFixedCosts(table: string[][]): ImportResult<FixedImport> {
  const [head = [], ...body] = table;
  const c = {
    name: findCol(head, ['nombre', 'gasto', 'concepto', 'descripcion']),
    category: findCol(head, ['categoria', 'tipo']),
    amount: findCol(head, ['valor', 'monto', 'costo', 'precio']),
    freq: findCol(head, ['frecuencia', 'periodicidad', 'cada']),
    mandatory: findCol(head, ['obligatorio', 'siempre']),
  };
  if (c.name < 0 || c.amount < 0) return { rows: [], errors: ['El archivo debe tener columnas «Nombre» y «Valor».'] };
  const freqs = Object.keys(FREQUENCY_MONTHS);
  const errors: string[] = [];
  const seen = new Set<string>();
  const rows = body.flatMap((r, i) => {
    const name = get(r, c.name).slice(0, 200);
    if (!name) { errors.push(`Fila ${i + 2}: falta el nombre.`); return []; }
    const key = normHeader(name);
    if (seen.has(key)) { errors.push(`Fila ${i + 2}: «${name}» está repetido en el archivo.`); return []; }
    seen.add(key);
    const f = normHeader(get(r, c.freq));
    const frequency = freqs.find((x) => normHeader(x) === f || (f && normHeader(x).startsWith(f.slice(0, 4)))) ?? 'Mensual';
    return [{ name, category: get(r, c.category).slice(0, 80), amount: Math.abs(parseAmount(get(r, c.amount))), frequency, mandatory: yes(get(r, c.mandatory)) }];
  });
  return { rows, errors };
}

export const PAYMENT_MEANS = ['Efectivo', 'Transferencia', 'Tarjeta', 'Nequi / Daviplata', 'Otro'];
export type SaleImport = {
  key: string; date: string; number: string; customer: string; customer_doc: string; concept: string; kind: 'Producto' | 'Servicio';
  base: number; iva: number; total: number; means: string; paid: boolean;
};
/**
 * Ventas históricas (antes de usar la app): una fila por venta. Se contabilizan como comprobante FV, sin crear
 * facturas en la app (así no se mueve tu numeración). Acepta «Total» con o sin «IVA», o «Subtotal» + «IVA».
 */
export function mapSales(table: string[][]): ImportResult<SaleImport> {
  const [head = [], ...body] = table;
  const c = {
    date: findCol(head, ['fecha']),
    number: findCol(head, ['numero', 'factura', 'consecutivo', 'documento venta', 'no']),
    customer: findCol(head, ['cliente', 'nombre cliente', 'comprador']),
    doc: findCol(head, ['documento cliente', 'nit', 'cedula', 'identificacion']),
    concept: findCol(head, ['concepto', 'descripcion', 'producto', 'detalle']),
    kind: findCol(head, ['tipo']),
    base: findCol(head, ['subtotal', 'base', 'valor antes de iva']),
    iva: findCol(head, ['iva']),
    total: findCol(head, ['total', 'valor', 'monto']),
    means: findCol(head, ['medio de pago', 'medio', 'forma de pago']),
    paid: findCol(head, ['pagada', 'pagado', 'cobrada']),
  };
  if (c.date < 0 || (c.total < 0 && c.base < 0)) return { rows: [], errors: ['El archivo debe tener columnas «Fecha» y «Total» (o «Subtotal»).'] };
  const errors: string[] = [];
  const keys = new Set<string>();
  const rows = body.flatMap((r, i) => {
    const date = parseDate(get(r, c.date));
    if (!date) { errors.push(`Fila ${i + 2}: fecha no válida.`); return []; }
    const iva = Math.abs(parseAmount(get(r, c.iva)));
    let base = Math.abs(parseAmount(get(r, c.base)));
    let total = Math.abs(parseAmount(get(r, c.total)));
    if (!base && total) base = Math.round((total - iva) * 100) / 100;
    if (!total) total = Math.round((base + iva) * 100) / 100;
    if (total <= 0 || base < 0) { errors.push(`Fila ${i + 2}: el valor debe ser mayor que cero.`); return []; }
    if (Math.abs(base + iva - total) >= 1) { errors.push(`Fila ${i + 2}: subtotal + IVA no da el total.`); return []; }
    const m = normHeader(get(r, c.means));
    const means = PAYMENT_MEANS.find((x) => normHeader(x).startsWith(m.slice(0, 5)) && m) ?? (m.includes('nequi') || m.includes('davi') ? 'Nequi / Daviplata' : 'Efectivo');
    const p = get(r, c.paid);
    const number = get(r, c.number).slice(0, 40);
    const customer = get(r, c.customer).slice(0, 200);
    const concept = get(r, c.concept).slice(0, 200);
    // Huella de la venta: con número, el número; si no, fecha + cliente + valor + concepto.
    const key = number ? `n:${normHeader(number)}` : `d:${date}|${normHeader(customer)}|${total}|${normHeader(concept)}`;
    if (keys.has(key)) { errors.push(`Fila ${i + 2}: la venta está repetida en el archivo.`); return []; }
    keys.add(key);
    return [{
      key, date, number, customer, customer_doc: get(r, c.doc).replace(/[\s.]/g, '').slice(0, 40), concept,
      kind: normHeader(get(r, c.kind)).startsWith('serv') ? 'Servicio' as const : 'Producto' as const,
      base, iva, total, means, paid: p ? !no(p) : true,
    }];
  });
  return { rows, errors };
}
