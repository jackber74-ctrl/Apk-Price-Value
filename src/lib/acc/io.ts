// Importar y exportar: CSV y Excel (.xlsx) sin dependencias pesadas. Funciona en el navegador y en el servidor.
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { parseCop } from '../format';
import { cleanCode, round2 } from './core';

export type Cell = string | number | null | undefined;
export type Sheet = { name: string; headers: string[]; rows: Cell[][] };

// ---------- Leer ----------
/** Lee un CSV con ; , o tabulador como separador (lo detecta solo) y comillas dobles. */
export function parseCsv(input: string): string[][] {
  const textIn = input.replace(/^﻿/, '');
  const firstLine = textIn.split(/\r?\n/, 1)[0] ?? '';
  const counts = [';', ',', '\t'].map((d) => [d, firstLine.split(d).length] as const);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < textIn.length; i++) {
    const ch = textIn[i];
    if (quoted) {
      if (ch === '"' && textIn[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && textIn[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
const colIndex = (ref: string) => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
  return [...letters].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
};

/** Lee la primera hoja de un .xlsx como filas de texto (las fechas de Excel quedan como número de serie). */
export function parseXlsx(data: Uint8Array): string[][] {
  const files = unzipSync(data);
  const get = (p: string) => (files[p] ? strFromU8(files[p]) : '');
  const shared: string[] = [];
  for (const si of get('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) ?? []) {
    shared.push(decodeXml((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<t[^>]*>|<\/t>/g, '')).join('')));
  }
  // Primera hoja según el libro (no siempre es sheet1.xml).
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const rid = /<sheet [^>]*r:id="([^"]+)"/.exec(get('xl/workbook.xml'))?.[1];
  if (rid) {
    const target = new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(get('xl/_rels/workbook.xml.rels'))?.[1]
      ?? new RegExp(`<Relationship [^>]*Target="([^"]+)"[^>]*Id="${rid}"`).exec(get('xl/_rels/workbook.xml.rels'))?.[1];
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  }
  const xml = get(sheetPath) || get('xl/worksheets/sheet1.xml');
  const rows: string[][] = [];
  for (const rowXml of xml.match(/<row[^>]*>[\s\S]*?<\/row>|<row[^>]*\/>/g) ?? []) {
    const row: string[] = [];
    for (const c of rowXml.match(/<c [^>]*\/>|<c [^>]*>[\s\S]*?<\/c>/g) ?? []) {
      const attrs = /<c ([^>]*?)\/?>/.exec(c)?.[1] ?? '';
      const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1] ?? '';
      const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
      const v = /<v>([\s\S]*?)<\/v>/.exec(c)?.[1] ?? '';
      let value = '';
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = decodeXml((c.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<t[^>]*>|<\/t>/g, '')).join(''));
      else value = decodeXml(v);
      const idx = ref ? colIndex(ref) : row.length;
      while (row.length < idx) row.push('');
      row[idx] = value;
    }
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => String(c).trim() !== ''));
}

/** Lee un archivo subido: .xlsx o texto CSV. */
export function parseTable(name: string, data: Uint8Array): string[][] {
  if (/\.xlsx$/i.test(name) || (data[0] === 0x50 && data[1] === 0x4b)) return parseXlsx(data);
  return parseCsv(new TextDecoder('utf-8').decode(data));
}

// ---------- Escribir ----------
const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const colName = (i: number) => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};
const sheetName = (s: string, i: number) => (s.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Hoja${i + 1}`);

/** Arma un .xlsx con una o varias hojas. Los números quedan como números (se pueden sumar en Excel). */
export function buildXlsx(sheets: Sheet[]): Uint8Array {
  const sheetXml = (s: Sheet) => {
    const all: Cell[][] = [s.headers, ...s.rows];
    const widths = s.headers.map((_, c) => Math.min(60, Math.max(8, ...all.map((r) => String(r[c] ?? '').length + 2))));
    const rowsXml = all.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
      const ref = `${colName(ci)}${ri + 1}`;
      const style = ri === 0 ? ' s="1"' : typeof v === 'number' ? ' s="2"' : '';
      if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
      if (v == null || v === '') return '';
      return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${escXml(String(v))}</t></is></c>`;
    }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${rowsXml}</sheetData></worksheet>`;
  };
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${escXml(sheetName(s.name, i))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.##"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" applyFont="1"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`),
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s)); });
  return zipSync(files, { level: 6 });
}

export function buildCsv(s: Sheet) {
  const esc = (v: Cell) => {
    const t = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v);
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return '﻿' + [s.headers, ...s.rows].map((r) => r.map(esc).join(';')).join('\r\n');
}

// ---------- Interpretar columnas ----------
export const normHeader = (s: string) =>
  String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Busca la columna cuyo encabezado coincide con alguno de los nombres (sin tildes ni mayúsculas). */
export function findCol(headers: string[], names: string[]) {
  const h = headers.map(normHeader);
  for (const n of names) {
    const i = h.indexOf(n);
    if (i >= 0) return i;
  }
  for (const n of names) {
    const i = h.findIndex((x) => x.startsWith(n) || x.includes(` ${n}`));
    if (i >= 0) return i;
  }
  return -1;
}

/** Fecha en AAAA-MM-DD a partir de 2026-01-31, 31/01/2026, 31-01-26 o número de serie de Excel. */
export function parseDate(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  // Con o sin hora al final: 05/12/2026, 05-12-26, 05/12/2026 14:30.
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]\.?\s?m\.?)?)?$/i.exec(s);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  // AAAAMMDD, como en los archivos planos de Bancolombia.
  m = /^(20\d{2})(\d{2})(\d{2})$/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  // 5 dic 2026, 05-dic-2026, 5 de diciembre de 2026 (Nequi, Daviplata).
  m = /^(\d{1,2})(?:\s+de)?[\s/.-]+([a-záéíóú]{3,})\.?(?:\s+de)?[\s/.-]+(\d{2,4})/i.exec(s);
  if (m) {
    const mo = MONTHS.findIndex((x) => m![2].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').startsWith(x)) + 1;
    if (mo > 0) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], mo, +m[1]);
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    return d.toISOString().slice(0, 10);
  }
  return null;
}
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function iso(y: number, mo: number, d: number) {
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 1900 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return null;
  return dt.toISOString().slice(0, 10);
}

/** Valor en pesos: acepta 1.250.000, 1250000,50, $ 43.500, -20.000 o (20.000). */
export function parseAmount(v: unknown): number {
  const s = String(v ?? '').trim();
  if (!s) return 0;
  const neg = /^-|^\(.*\)$|-$/.test(s);
  // Número "de máquina" (Excel guarda 1250000.5): no tocar el punto decimal.
  // Pero 800.000 o 1.250.000 son miles al estilo colombiano.
  const machine = /^-?\d+(\.\d+)?$/.test(s) && !/^-?\d{1,3}(\.\d{3})+$/.test(s);
  const x = machine ? Math.abs(parseFloat(s)) : parseCop(s) ?? 0;
  return round2(neg ? -x : x);
}

export type ImportResult<T> = { rows: T[]; errors: string[] };

export function mapAccounts(table: string[][]): ImportResult<{ code: string; name: string; nature?: 'D' | 'C' }> {
  const [head = [], ...body] = table;
  const cCode = findCol(head, ['codigo', 'cuenta', 'code', 'cod']);
  const cName = findCol(head, ['nombre', 'descripcion', 'nombre cuenta', 'name']);
  const cNat = findCol(head, ['naturaleza', 'nat']);
  const errors: string[] = [];
  if (cCode < 0 || cName < 0) return { rows: [], errors: ['El archivo debe tener columnas «Código» y «Nombre».'] };
  const rows = body.flatMap((r, i) => {
    const code = cleanCode(r[cCode]);
    const name = String(r[cName] ?? '').trim();
    if (!code || !name) { errors.push(`Fila ${i + 2}: falta el código o el nombre.`); return []; }
    const n = normHeader(r[cNat] ?? '');
    const nature = n.startsWith('d') ? ('D' as const) : n.startsWith('c') ? ('C' as const) : undefined;
    return [{ code, name, nature }];
  });
  return { rows, errors };
}

export type ThirdImport = { doc_type: string; doc: string; name: string; kind: string; person_type: string; email: string; phone: string; address: string; city: string };
export function mapThirds(table: string[][]): ImportResult<ThirdImport> {
  const [head = [], ...body] = table;
  const c = {
    doc_type: findCol(head, ['tipo documento', 'tipo doc', 'tipo de documento']),
    doc: findCol(head, ['documento', 'nit', 'cedula', 'identificacion', 'numero documento', 'doc']),
    name: findCol(head, ['nombre', 'razon social', 'nombre o razon social', 'name']),
    kind: findCol(head, ['tipo tercero', 'tipo', 'clase']),
    email: findCol(head, ['correo', 'email', 'e mail', 'correo electronico']),
    phone: findCol(head, ['telefono', 'celular', 'movil', 'whatsapp']),
    address: findCol(head, ['direccion']),
    city: findCol(head, ['ciudad', 'municipio']),
    person: findCol(head, ['persona', 'tipo persona', 'tipo de persona', 'regimen']),
  };
  if (c.name < 0) return { rows: [], errors: ['El archivo debe tener una columna «Nombre» o «Razón social».'] };
  const errors: string[] = [];
  const get = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? '').trim() : '');
  const rows = body.flatMap((r, i) => {
    const name = get(r, c.name);
    if (!name) { errors.push(`Fila ${i + 2}: falta el nombre.`); return []; }
    const k = normHeader(get(r, c.kind));
    const kind = k.startsWith('prov') ? 'Proveedor' : k.startsWith('emp') ? 'Empleado' : k.startsWith('otro') || k.startsWith('ent') ? 'Otro' : 'Cliente';
    const pt = normHeader(get(r, c.person));
    const person_type = pt.includes('jur') ? 'juridica' : pt.includes('no decl') ? 'natural_no_declarante' : 'natural_declarante';
    return [{
      person_type,
      doc_type: get(r, c.doc_type).toUpperCase().slice(0, 10) || 'CC', doc: get(r, c.doc).replace(/\s/g, '').slice(0, 40), name: name.slice(0, 200), kind,
      email: get(r, c.email).slice(0, 120), phone: get(r, c.phone).slice(0, 40), address: get(r, c.address).slice(0, 200), city: get(r, c.city).slice(0, 80),
    }];
  });
  return { rows, errors };
}

export type EntryImportLine = { account_code: string; third_doc: string; cost_center: string; description: string; debit: number; credit: number };
export type EntryImport = { key: string; type: string; date: string; description: string; lines: EntryImportLine[] };

/**
 * Asientos: una fila por línea. Las filas con el mismo comprobante + número (o, si no hay número, la misma fecha y
 * descripción) forman un asiento. Acepta débito y crédito en columnas separadas o una columna «Valor» con signo.
 */
export function mapEntries(table: string[][]): ImportResult<EntryImport> {
  const [head = [], ...body] = table;
  const c = {
    date: findCol(head, ['fecha', 'date']),
    type: findCol(head, ['comprobante', 'tipo comprobante', 'tipo']),
    number: findCol(head, ['numero', 'consecutivo', 'no', 'num', 'asiento']),
    account: findCol(head, ['cuenta', 'codigo cuenta', 'codigo', 'account']),
    third: findCol(head, ['tercero', 'nit', 'documento tercero', 'identificacion']),
    cc: findCol(head, ['centro de costo', 'centro costo', 'cc']),
    desc: findCol(head, ['descripcion', 'detalle', 'concepto', 'glosa']),
    debit: findCol(head, ['debito', 'debe', 'debitos']),
    credit: findCol(head, ['credito', 'haber', 'creditos']),
    value: findCol(head, ['valor', 'monto', 'importe']),
  };
  if (c.date < 0 || c.account < 0 || ((c.debit < 0 || c.credit < 0) && c.value < 0))
    return { rows: [], errors: ['El archivo debe tener columnas «Fecha», «Cuenta» y «Débito»/«Crédito» (o «Valor» con signo).'] };
  const errors: string[] = [];
  const groups = new Map<string, EntryImport>();
  const get = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? '').trim() : '');
  body.forEach((r, i) => {
    const date = parseDate(get(r, c.date));
    const account_code = cleanCode(get(r, c.account));
    if (!date) { errors.push(`Fila ${i + 2}: fecha no válida.`); return; }
    if (!account_code) { errors.push(`Fila ${i + 2}: falta la cuenta.`); return; }
    let debit = c.debit >= 0 ? Math.abs(parseAmount(get(r, c.debit))) : 0;
    let credit = c.credit >= 0 ? Math.abs(parseAmount(get(r, c.credit))) : 0;
    if (c.debit < 0 || c.credit < 0) {
      const v = parseAmount(get(r, c.value));
      debit = v > 0 ? v : 0;
      credit = v < 0 ? -v : 0;
    }
    const type = get(r, c.type).toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) || 'CC';
    const description = get(r, c.desc).slice(0, 300);
    const key = get(r, c.number) ? `${type}|${get(r, c.number)}` : `${type}|${date}|${description}`;
    const g = groups.get(key) ?? { key, type, date, description, lines: [] };
    g.lines.push({ account_code, third_doc: get(r, c.third).replace(/\s/g, ''), cost_center: get(r, c.cc), description, debit, credit });
    groups.set(key, g);
  });
  return { rows: [...groups.values()], errors };
}
