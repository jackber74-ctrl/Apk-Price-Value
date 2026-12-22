// Exportaciones: paquete para el contador (Excel + PDF en un .zip) y movimientos en formatos para otros programas.
import { strToU8, zipSync } from 'fflate';
import { query } from '../db';
import { buildPdf, type PdfTable } from '../pdf';
import { round2 } from './core';
import { buildCsv, buildXlsx, type Sheet } from './io';
import { buildReport, type Report } from './reports';
import { journal, movements, syncInvoices } from './server';

const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const params = (from: string, to: string, prefix = '') => ({ from, to, level: 4, prefix, costCenter: null, third: null });

export const reportSheet = (r: Report, name = r.title): Sheet => ({ name, headers: r.columns.map((c) => c.label), rows: r.rows.map((row) => r.columns.map((c) => row.cells[c.key] ?? null)) });
const reportPdf = (r: Report, title = r.title): PdfTable => ({
  title, subtitle: r.period, columns: r.columns.map((c) => ({ label: c.label, money: c.money })),
  rows: r.rows.map((row) => r.columns.map((c) => row.cells[c.key] ?? null)), strong: r.rows.flatMap((row, i) => (row.strong ? [i] : [])), notes: r.notes,
});
const sheetPdf = (s: Sheet, subtitle: string, money: number[]): PdfTable => ({
  title: s.name, subtitle, columns: s.headers.map((label, i) => ({ label, money: money.includes(i) })), rows: s.rows,
});

/** Auxiliar de todas las cuentas: une el auxiliar de cada clase (1 a 9). */
async function fullLedger(uid: number, from: string, to: string): Promise<Report> {
  const parts: Report[] = [];
  for (const cls of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) parts.push(await buildReport(uid, 'auxiliar', params(from, to, cls)));
  const first = parts[0];
  return { ...first, title: 'Auxiliares por cuenta', period: `Del ${fmtDate(from)} al ${fmtDate(to)}`, rows: parts.flatMap((p) => p.rows), notes: [] };
}

async function salesSheet(uid: number, from: string, to: string): Promise<Sheet> {
  const rows = await query<{ number: string; issue_date: string; name: string; doc: string; subtotal: number; discount: number; iva: number; total: number; paid: number; status: string; payment_means: string; dian_number: string }>(
    `SELECT number, issue_date::text AS issue_date, customer->>'name' AS name, customer->>'doc' AS doc, subtotal, discount, iva, total, paid, status, payment_means, dian_number
     FROM sales_invoices WHERE user_id = $1 AND issue_date BETWEEN $2 AND $3 ORDER BY issue_date, id`, [uid, from, to]);
  const hist = await query<{ number: string; entry_date: string; description: string; name: string | null; doc: string | null; total: number }>(
    `SELECT e.type || e.seq AS number, e.entry_date::text AS entry_date, e.description, t.name, t.doc, e.total FROM acc_entries e LEFT JOIN acc_thirds t ON t.id = e.third_id
     WHERE e.user_id = $1 AND e.source = 'venta-importada' AND e.status = 'Contabilizado' AND e.entry_date BETWEEN $2 AND $3 ORDER BY e.entry_date, e.id`, [uid, from, to]);
  return {
    name: 'Ventas',
    headers: ['Fecha', 'Factura', 'Cliente', 'NIT / CC', 'Subtotal', 'Descuento', 'IVA', 'Total', 'Pagado', 'Medio de pago', 'Estado', 'Factura DIAN'],
    rows: [
      ...rows.map((r) => [r.issue_date, r.number, r.name ?? '', r.doc ?? '', Number(r.subtotal), Number(r.discount), Number(r.iva), Number(r.total), Number(r.paid), r.payment_means, r.status, r.dian_number]),
      ...hist.map((h) => [h.entry_date, h.number, h.name ?? '', h.doc ?? '', null, null, null, Number(h.total), null, '', 'Venta histórica importada', '']),
    ],
  };
}

async function purchaseSheets(uid: number, from: string, to: string): Promise<Sheet[]> {
  const rows = await query<{ doc_date: string; number: string; name: string | null; doc: string | null; subtotal: number; iva: number; retefuente: number; reteiva: number; reteica: number; total: number; paid: number; status: string }>(
    `SELECT p.doc_date::text AS doc_date, p.number, t.name, t.doc, p.subtotal, p.iva, p.retefuente, p.reteiva, p.reteica, p.total, p.paid, p.status
     FROM acc_purchases p LEFT JOIN acc_thirds t ON t.id = p.third_id WHERE p.user_id = $1 AND p.doc_date BETWEEN $2 AND $3 ORDER BY p.doc_date, p.id`, [uid, from, to]);
  const live = rows.filter((r) => r.status !== 'Anulada');
  // Retenciones practicadas, agrupadas por proveedor (soporte para certificados y el formulario 350).
  const byThird = new Map<string, { name: string; doc: string; base: number; rf: number; ri: number; rc: number }>();
  for (const r of live) {
    if (!(Number(r.retefuente) || Number(r.reteiva) || Number(r.reteica))) continue;
    const k = r.doc || r.name || '';
    const cur = byThird.get(k) ?? { name: r.name ?? '', doc: r.doc ?? '', base: 0, rf: 0, ri: 0, rc: 0 };
    cur.base += Number(r.subtotal); cur.rf += Number(r.retefuente); cur.ri += Number(r.reteiva); cur.rc += Number(r.reteica);
    byThird.set(k, cur);
  }
  return [
    {
      name: 'Compras',
      headers: ['Fecha', 'Factura proveedor', 'Proveedor', 'NIT / CC', 'Subtotal', 'IVA', 'ReteFuente', 'ReteIVA', 'ReteICA', 'Total a pagar', 'Pagado', 'Estado'],
      rows: rows.map((r) => [r.doc_date, r.number, r.name ?? '', r.doc ?? '', Number(r.subtotal), Number(r.iva), Number(r.retefuente), Number(r.reteiva), Number(r.reteica), Number(r.total), Number(r.paid), r.status]),
    },
    {
      name: 'Retenciones',
      headers: ['Proveedor', 'NIT / CC', 'Base', 'ReteFuente', 'ReteIVA', 'ReteICA', 'Total retenido'],
      rows: [...byThird.values()].map((t) => [t.name, t.doc, round2(t.base), round2(t.rf), round2(t.ri), round2(t.rc), round2(t.rf + t.ri + t.rc)]),
    },
  ];
}

/** IVA generado y descontable mes a mes (ayuda para el formulario 300). */
async function ivaSheet(uid: number, from: string, to: string): Promise<Sheet> {
  const rows: (string | number)[][] = [];
  let d = new Date(`${from.slice(0, 7)}-01T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  while (d <= end) {
    const mFrom = d.toISOString().slice(0, 10) < from ? from : d.toISOString().slice(0, 10);
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const mTo = last > to ? to : last;
    const m = await movements(uid, { from: mFrom, to: mTo });
    const credit = (re: RegExp) => round2(m.filter((x) => re.test(x.account_code)).reduce((a, x) => a + x.credit - x.debit, 0));
    const gen = credit(/^2408(05|15)/);
    const desc = round2(-credit(/^240810/));
    rows.push([mFrom.slice(0, 7), gen, desc, round2(gen - desc), credit(/^236[578]/), round2(-credit(/^1355/))]);
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 12));
  }
  return { name: 'IVA y retenciones', headers: ['Mes', 'IVA generado', 'IVA descontable', 'Saldo IVA', 'Retenciones por pagar', 'Retenciones que te practicaron'], rows };
}

/** Paquete para el contador: un Excel con todos los libros e informes, el mismo contenido en PDF y una nota. */
export async function accountantPackage(uid: number, from: string, to: string) {
  await syncInvoices(uid).catch(() => null);
  const ids = ['general', 'resultados', 'flujo', 'prueba', 'mayor', 'diario'] as const;
  const reports: Report[] = [];
  for (const id of ids) reports.push(await buildReport(uid, id, params(from, to)));
  reports.push(await fullLedger(uid, from, to));
  reports.push(await buildReport(uid, 'terceros', params(from, to, '1305')));
  const prov = await buildReport(uid, 'terceros', params(from, to, '2205'));
  reports.push({ ...prov, title: 'Saldos por tercero (proveedores)' });
  reports.push(await buildReport(uid, 'cartera_edades', params(from, to)));
  reports.push(await buildReport(uid, 'cxp_edades', params(from, to)));
  reports.push(await buildReport(uid, 'inventario', params(from, to)));
  const extra = [await salesSheet(uid, from, to), ...(await purchaseSheets(uid, from, to)), await ivaSheet(uid, from, to)];
  const names = ['Balance general', 'Estado de resultados', 'Flujo de efectivo', 'Balance de prueba', 'Libro mayor', 'Libro diario', 'Auxiliares', 'Cartera por tercero', 'Proveedores por tercero', 'Cartera por edades', 'CxP por edades', 'Inventario'];
  const sheets: Sheet[] = [...reports.map((r, i) => reportSheet(r, names[i])), ...extra];
  const period = `Del ${fmtDate(from)} al ${fmtDate(to)}`;
  const xlsx = buildXlsx(sheets);
  const pdf = buildPdf(`Paquete contable ${from} a ${to}`, [
    ...reports.map((r) => reportPdf(r)),
    sheetPdf(extra[0], period, [4, 5, 6, 7, 8]),
    sheetPdf(extra[1], period, [4, 5, 6, 7, 8, 9, 10]),
    sheetPdf(extra[2], period, [2, 3, 4, 5, 6]),
    sheetPdf(extra[3], period, [1, 2, 3, 4, 5]),
  ]);
  const readme = [
    `Paquete contable de Apk Price Value · ${period}`,
    '',
    'Contenido:',
    '- Paquete contable.xlsx: una hoja por informe (balance general, estado de resultados, flujo de efectivo, balance de prueba,',
    '  libro mayor, libro diario, auxiliares, saldos por tercero, cartera y cuentas por pagar por edades, inventario valorizado,',
    '  ventas, compras, retenciones por proveedor e IVA mes a mes).',
    '- Paquete contable.pdf: los mismos informes listos para imprimir o archivar.',
    '- Libro diario.csv: todas las líneas del periodo (separado por punto y coma), para importarlo en otro programa.',
    '',
    'Las cuentas siguen el PUC colombiano. Las cifras de impuestos son una ayuda: revísalas antes de declarar.',
  ].join('\r\n');
  const diario = sheets[5];
  const zip = zipSync({
    'Paquete contable.xlsx': xlsx,
    'Paquete contable.pdf': pdf,
    'Libro diario.csv': strToU8(buildCsv(diario)),
    'LEEME.txt': strToU8(readme),
  }, { level: 6 });
  return zip;
}

// ---------- Formatos para otros programas contables ----------
export const SOFTWARE = {
  siigo: { label: 'Siigo Nube', hint: 'Columnas de la plantilla «Comprobantes contables» de Siigo Nube. En Siigo el tipo de comprobante es un código numérico: cambia la primera columna por el código que tengas creado allá.' },
  worldoffice: { label: 'World Office', hint: 'Columnas del importador de documentos contables de World Office (encabezado y movimiento en la misma fila).' },
  alegra: { label: 'Alegra', hint: 'Columnas de la importación de comprobantes contables (asientos) de Alegra.' },
  apv: { label: 'Formato estándar', hint: 'El mismo formato de la plantilla de importación de esta app: sirve para cualquier programa o para volver a importarlo aquí.' },
} as const;
export type Software = keyof typeof SOFTWARE;

/** Movimientos del periodo en las columnas que pide cada programa. Cada fila es una línea del comprobante. */
export async function softwareSheet(uid: number, software: Software, from: string, to: string): Promise<Sheet> {
  await syncInvoices(uid).catch(() => null);
  const lines = await journal(uid, { from, to, limit: 50000 });
  const split = (n: string) => { const m = /^([A-Z]+)(\d+)$/.exec(n); return m ? { type: m[1], seq: Number(m[2]) } : { type: n, seq: 0 }; };
  const desc = (l: (typeof lines)[number]) => (l.description || l.entry_description || '').slice(0, 200);
  if (software === 'siigo') {
    return {
      name: 'Siigo',
      headers: ['Tipo de comprobante', 'Consecutivo', 'Fecha de elaboración', 'Código cuenta contable', 'Identificación tercero', 'Sucursal', 'Descripción', 'Código centro/subcentro de costos', 'Débito', 'Crédito', 'Observaciones'],
      rows: lines.map((l) => { const n = split(l.number); return [n.type, n.seq, fmtDate(l.entry_date), l.account_code, l.third_doc ?? '', 0, desc(l), l.cost_center_name ?? '', l.debit || 0, l.credit || 0, l.entry_description.slice(0, 200)]; }),
    };
  }
  if (software === 'worldoffice') {
    return {
      name: 'World Office',
      headers: ['Tipo documento', 'Prefijo', 'Número documento', 'Fecha', 'Tercero', 'Nota', 'Cuenta contable', 'Tercero movimiento', 'Nota movimiento', 'Débito', 'Crédito', 'Centro de costos'],
      rows: lines.map((l) => { const n = split(l.number); return [n.type, n.type, n.seq, fmtDate(l.entry_date), l.third_doc ?? '', l.entry_description.slice(0, 200), l.account_code, l.third_doc ?? '', desc(l), l.debit || 0, l.credit || 0, l.cost_center_name ?? '']; }),
    };
  }
  if (software === 'alegra') {
    return {
      name: 'Alegra',
      headers: ['Fecha', 'Tipo de comprobante', 'Número', 'Observaciones', 'Código cuenta contable', 'Identificación tercero', 'Nombre tercero', 'Descripción', 'Débito', 'Crédito', 'Centro de costo'],
      rows: lines.map((l) => { const n = split(l.number); return [l.entry_date, n.type, n.seq, l.entry_description.slice(0, 200), l.account_code, l.third_doc ?? '', l.third_name ?? '', desc(l), l.debit || 0, l.credit || 0, l.cost_center_name ?? '']; }),
    };
  }
  return {
    name: 'Asientos',
    headers: ['Fecha', 'Comprobante', 'Número', 'Cuenta', 'Tercero', 'Centro de costo', 'Descripción', 'Débito', 'Crédito'],
    rows: lines.map((l) => { const n = split(l.number); return [l.entry_date, n.type, n.seq, l.account_code, l.third_doc ?? '', l.cost_center_name ?? '', desc(l), l.debit || 0, l.credit || 0]; }),
  };
}
