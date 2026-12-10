// Automatización: fechas de recurrentes, generador de vencimientos y cierre del ejercicio. Cuentas puras.
import { round2, type LineInput, type Movement } from './core';

export const FREQUENCIES: Record<string, string> = {
  semanal: 'Cada semana', quincenal: 'Cada 15 días', mensual: 'Cada mes', bimestral: 'Cada 2 meses',
  trimestral: 'Cada 3 meses', semestral: 'Cada 6 meses', anual: 'Cada año',
};
const MONTHS: Record<string, number> = { mensual: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };

/** Siguiente fecha según la frecuencia. Los meses conservan el día (31 → último día del mes). */
export function nextDate(date: string, frequency: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  if (frequency === 'semanal') d.setUTCDate(d.getUTCDate() + 7);
  else if (frequency === 'quincenal') d.setUTCDate(d.getUTCDate() + 15);
  else {
    const day = d.getUTCDate();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + (MONTHS[frequency] ?? 1));
    const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(day, last));
  }
  return d.toISOString().slice(0, 10);
}

/** Fechas pendientes hasta hoy (como máximo 24, para no llenar de golpe si estuvo apagada mucho tiempo). */
export function dueDates(next: string, frequency: string, today: string, end: string | null) {
  const out: string[] = [];
  let d = next;
  while (d <= today && (!end || d <= end) && out.length < 24) {
    out.push(d);
    d = nextDate(d, frequency);
  }
  return { dates: out, next: d };
}

export type CalendarConfig = {
  year: number;
  iva: 'bimestral' | 'cuatrimestral' | 'no';
  retefuente: boolean;
  ica: 'bimestral' | 'anual' | 'no';
  renta: 'natural' | 'juridica' | 'no';
  due_day: number; // día del mes siguiente en que suele vencer (según el último dígito del NIT)
};
export type ObligationDraft = { kind: string; name: string; period_from: string; period_to: string; due_date: string; notes: string };

const pad = (n: number) => String(n).padStart(2, '0');
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Día dado del mes siguiente al periodo (ajustado si el mes es más corto). */
function dueAfter(y: number, m: number, day: number) {
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(day, lastDay(ny, nm)))}`;
}

/**
 * Arma los vencimientos del año. Las fechas son estimadas con el día que la persona indique: la DIAN publica cada año
 * el calendario exacto según el último dígito del NIT, así que la app pide confirmarlas.
 */
export function generateCalendar(c: CalendarConfig): ObligationDraft[] {
  const y = c.year;
  const day = Math.min(Math.max(Math.floor(c.due_day) || 15, 1), 28);
  const note = 'Fecha estimada: confírmala en el calendario tributario de la DIAN según el último dígito de tu NIT.';
  const out: ObligationDraft[] = [];
  if (c.retefuente) {
    for (let m = 1; m <= 12; m++) {
      out.push({ kind: 'retefuente', name: `Retención en la fuente ${MONTH_NAMES[m - 1]} (formulario 350)`, period_from: `${y}-${pad(m)}-01`, period_to: `${y}-${pad(m)}-${pad(lastDay(y, m))}`, due_date: dueAfter(y, m, day), notes: note });
    }
  }
  if (c.iva !== 'no') {
    const step = c.iva === 'bimestral' ? 2 : 4;
    for (let m = 1; m <= 12; m += step) {
      const end = m + step - 1;
      out.push({ kind: 'iva', name: `IVA ${MONTH_NAMES[m - 1]} a ${MONTH_NAMES[end - 1]} (formulario 300)`, period_from: `${y}-${pad(m)}-01`, period_to: `${y}-${pad(end)}-${pad(lastDay(y, end))}`, due_date: dueAfter(y, end, day), notes: note });
    }
  }
  if (c.ica !== 'no') {
    if (c.ica === 'bimestral') {
      for (let m = 1; m <= 12; m += 2) {
        out.push({ kind: 'ica', name: `ICA ${MONTH_NAMES[m - 1]} a ${MONTH_NAMES[m]}`, period_from: `${y}-${pad(m)}-01`, period_to: `${y}-${pad(m + 1)}-${pad(lastDay(y, m + 1))}`, due_date: dueAfter(y, m + 1, day), notes: 'Fecha estimada: confírmala con el calendario de tu municipio.' });
      }
    } else {
      out.push({ kind: 'ica', name: `ICA anual ${y}`, period_from: `${y}-01-01`, period_to: `${y}-12-31`, due_date: `${y + 1}-03-${pad(day)}`, notes: 'Fecha estimada: confírmala con el calendario de tu municipio.' });
    }
  }
  if (c.renta !== 'no') {
    out.push({
      kind: 'renta', name: `Declaración de renta ${y}${c.renta === 'natural' ? ' (persona natural, formulario 210)' : ' (persona jurídica, formulario 110)'}`,
      period_from: `${y}-01-01`, period_to: `${y}-12-31`, due_date: c.renta === 'natural' ? `${y + 1}-08-${pad(day)}` : `${y + 1}-05-${pad(day)}`, notes: note,
    });
  }
  return out;
}

/**
 * Cierre del ejercicio: deja en cero las cuentas de resultado (4 a 7) y lleva la diferencia a utilidad (360505)
 * o pérdida (361005) del ejercicio.
 */
export function closingLines(rows: Movement[], year: number): LineInput[] {
  const desc = `Cierre del ejercicio ${year}`;
  const lines: LineInput[] = [];
  let net = 0;
  for (const r of rows.filter((x) => /^[4-7]/.test(x.account_code)).sort((a, b) => a.account_code.localeCompare(b.account_code))) {
    const bal = round2(r.debit - r.credit);
    if (Math.abs(bal) < 0.01) continue;
    net = round2(net - bal);
    lines.push({ account_code: r.account_code, third_id: null, cost_center_id: null, description: desc, debit: bal < 0 ? -bal : 0, credit: bal > 0 ? bal : 0 });
  }
  if (Math.abs(net) >= 0.01) {
    lines.push(net > 0
      ? { account_code: '360505', third_id: null, cost_center_id: null, description: desc, debit: 0, credit: net }
      : { account_code: '361005', third_id: null, cost_center_id: null, description: desc, debit: -net, credit: 0 });
  }
  return lines;
}
