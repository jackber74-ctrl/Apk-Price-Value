'use client';
// Descargas desde el navegador: Excel (.xlsx), CSV y PDF (con la ventana de impresión).
import { buildCsv, buildXlsx, type Sheet } from './io';

function save(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').trim();

export function downloadXlsx(name: string, sheets: Sheet[]) {
  const data = buildXlsx(sheets);
  save(`${safe(name)}.xlsx`, new Blob([data as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
}
export function downloadCsvSheet(name: string, sheet: Sheet) {
  save(`${safe(name)}.csv`, new Blob([buildCsv(sheet)], { type: 'text/csv;charset=utf-8' }));
}
/** Abre la ventana de imprimir; ahí se elige «Guardar como PDF». El archivo toma el nombre del informe. */
export function printPdf(name: string) {
  const old = document.title;
  document.title = safe(name);
  window.print();
  document.title = old;
}
