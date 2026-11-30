// «Exportar para facturación electrónica»: arma, a partir de una factura simple ya emitida, los datos que pide
// el Facturador Gratuito de la DIAN (portal web sin API), en el orden de sus secciones, para copiarlos a mano.
// Los códigos (tipo de documento, forma y medio de pago, unidad de medida) son los del Anexo Técnico de la
// factura electrónica; el portal los muestra en listas desplegables con su nombre.

import type { SalesInvoice } from './sales-invoice';

export type DianField = { label: string; value: string; hint?: string };
export type DianSection = { title: string; fields: DianField[] };
export type DianItem = {
  n: number;
  code: string;
  description: string;
  unit: string;
  qty: number;
  unitPrice: number;
  discountPct: number;
  ivaPct: number;
  lineBase: number; // cantidad × valor unitario − descuento
  lineIva: number;
  lineTotal: number;
};
export type DianExport = { sections: DianSection[]; items: DianItem[]; totals: DianField[] };

export const FINAL_CONSUMER_DOC = '222222222222';
const MISSING = '';

/** Dígito de verificación del NIT (módulo 11 de la DIAN). */
export function nitDv(nit: string): string {
  const digits = String(nit).replace(/\D/g, '');
  if (!digits) return '';
  const weights = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];
  let sum = 0;
  const rev = digits.split('').reverse();
  for (let i = 0; i < rev.length && i < weights.length; i++) sum += Number(rev[i]) * weights[i];
  const r = sum % 11;
  return String(r > 1 ? 11 - r : r);
}

/**
 * Separa el documento del cliente y adivina su tipo. "900123456-7" o un número de 9 dígitos que empieza
 * por 8 o 9 se toma como NIT; lo demás como cédula de ciudadanía. Siempre se puede cambiar en el portal.
 */
export function splitDoc(raw: string): { type: string; number: string; dv: string; person: string } {
  const s = String(raw ?? '').trim();
  const m = s.match(/^([\d.\s]+)-\s*(\d)$/);
  const number = (m ? m[1] : s).replace(/[^\dA-Za-z]/g, '');
  if (number === FINAL_CONSUMER_DOC) return { type: '13 - Cédula de ciudadanía', number, dv: '', person: 'Persona natural (consumidor final)' };
  const looksNit = Boolean(m) || /^[89]\d{8}$/.test(number);
  if (looksNit) return { type: '31 - NIT', number, dv: m ? m[2] : nitDv(number), person: 'Persona jurídica' };
  if (/[A-Za-z]/.test(number)) return { type: '41 - Pasaporte', number, dv: '', person: 'Persona natural' };
  return { type: '13 - Cédula de ciudadanía', number, dv: '', person: 'Persona natural' };
}

export function paymentFormCode(form: string) {
  return form === 'Crédito' ? '2 - Crédito' : '1 - Contado';
}

export function paymentMeansCode(means: string) {
  switch (means) {
    case 'Efectivo':
      return '10 - Efectivo';
    case 'Transferencia':
      return '47 - Transferencia débito bancaria';
    case 'Nequi / Daviplata':
      return '47 - Transferencia débito bancaria';
    case 'Tarjeta':
      return '48 - Tarjeta crédito / 49 - Tarjeta débito';
    default:
      return 'ZZZ - Acuerdo mutuo';
  }
}

const unitFor = (kind: string) => (kind === 'Servicio' ? '94 - Unidad (servicio)' : '94 - Unidad');
const d10 = (v: unknown) => String(v ?? '').slice(0, 10);
const round = (x: number) => Math.round(x);

export function buildDianExport(inv: SalesInvoice): DianExport {
  const doc = splitDoc(inv.customer.doc);
  const discountPct = Number(inv.discount_pct) || 0;
  const ivaPct = Number(inv.iva_pct) || 0;
  const items: DianItem[] = inv.items
    .filter((i) => String(i.name).trim())
    .map((i, k) => {
      const gross = Number(i.qty) * Number(i.price);
      const lineBase = round(gross * (1 - discountPct / 100));
      const lineIva = round((lineBase * ivaPct) / 100);
      return {
        n: k + 1,
        code: String(k + 1),
        description: [i.name, i.desc].map((x) => String(x ?? '').trim()).filter(Boolean).join(' - '),
        unit: unitFor(i.kind),
        qty: Number(i.qty),
        unitPrice: round(Number(i.price)),
        discountPct,
        ivaPct,
        lineBase,
        lineIva,
        lineTotal: lineBase + lineIva,
      };
    });

  const credit = inv.payment_form === 'Crédito';
  const sections: DianSection[] = [
    {
      title: 'Datos del documento',
      fields: [
        { label: 'Fecha de emisión', value: d10(inv.issue_date) },
        { label: 'Forma de pago', value: paymentFormCode(inv.payment_form) },
        { label: 'Medio de pago', value: paymentMeansCode(inv.payment_means), hint: inv.payment_means === 'Tarjeta' ? 'Elige crédito o débito según la tarjeta.' : undefined },
        ...(credit ? [{ label: 'Fecha de vencimiento', value: d10(inv.due_date) }] : []),
        { label: 'Moneda', value: 'COP - Peso colombiano' },
        { label: 'Referencia interna (tu factura simple)', value: inv.number, hint: 'Opcional: ponla en Notas para relacionar las dos facturas.' },
      ],
    },
    {
      title: 'Datos del adquiriente / comprador',
      fields: [
        { label: 'Tipo de persona', value: doc.person },
        { label: 'Tipo de documento', value: doc.type },
        { label: 'Número de documento', value: doc.number },
        ...(doc.dv ? [{ label: 'DV', value: doc.dv, hint: 'Calculado del NIT; confírmalo en el RUT del cliente.' }] : []),
        { label: 'Nombre o razón social', value: inv.customer.name },
        { label: 'Correo electrónico', value: inv.customer.email || MISSING, hint: inv.customer.email ? undefined : 'La DIAN envía la factura a este correo. Pídeselo al cliente.' },
        { label: 'Teléfono', value: inv.customer.phone || MISSING },
        { label: 'Dirección', value: inv.customer.address || MISSING },
        { label: 'Departamento / municipio', value: MISSING, hint: 'La factura simple no lo guarda: elígelo en el portal.' },
        { label: 'Responsabilidad fiscal', value: 'R-99-PN - No aplica / otros', hint: 'Si el cliente es gran contribuyente o autorretenedor, usa la de su RUT.' },
      ],
    },
  ];

  const totals: DianField[] = [
    { label: 'Subtotal (antes de descuento)', value: String(round(Number(inv.subtotal))) },
    ...(Number(inv.discount) > 0 ? [{ label: `Descuento (${discountPct} %)`, value: String(round(Number(inv.discount))) }] : []),
    { label: 'Base gravable', value: String(round(Number(inv.subtotal) - Number(inv.discount))) },
    { label: ivaPct > 0 ? `IVA (${ivaPct} %)` : 'IVA', value: String(round(Number(inv.iva))) },
    { label: 'Total a pagar', value: String(round(Number(inv.total))) },
  ];
  if (inv.notes?.trim()) totals.push({ label: 'Notas / observaciones', value: inv.notes.trim() });

  return { sections, items, totals };
}

const cop = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;

/** Una línea de producto en texto, campo por campo, para copiar de una vez. */
export function itemText(i: DianItem) {
  return [
    `Ítem ${i.n}`,
    `Código: ${i.code}`,
    `Descripción: ${i.description}`,
    `Unidad de medida: ${i.unit}`,
    `Cantidad: ${i.qty}`,
    `Valor unitario: ${i.unitPrice}`,
    `Descuento: ${i.discountPct} %`,
    `IVA: ${i.ivaPct} %`,
    `Total línea: ${cop(i.lineTotal)}`,
  ].join('\n');
}

/** Todo junto, en el orden del portal, para pegarlo en una nota o tenerlo al lado mientras se llena el formulario. */
export function dianExportText(e: DianExport) {
  const out: string[] = [];
  for (const s of e.sections) {
    out.push(`== ${s.title} ==`);
    for (const f of s.fields) out.push(`${f.label}: ${f.value || '(completar)'}`);
    out.push('');
  }
  out.push('== Detalle de productos / servicios ==');
  for (const i of e.items) out.push(itemText(i), '');
  out.push('== Datos totales ==');
  for (const f of e.totals) out.push(`${f.label}: ${f.value}`);
  return out.join('\n').trim();
}
