// PDF de tablas sin dependencias: hoja A4 horizontal, Helvetica, encabezado repetido en cada página.
// Sirve para el paquete del contador (informes contables en un solo PDF).

export type PdfTable = {
  title: string;
  subtitle?: string;
  columns: { label: string; money?: boolean }[];
  rows: (string | number | null | undefined)[][];
  strong?: number[]; // índices de filas en negrita (totales)
  notes?: string[];
};

const W = 842;
const H = 595;
const M = 32;
const SIZE = 7.5;
const LINE = 11;

// WinAnsi: Latin-1 directo y unos pocos símbolos de Windows-1252.
const CP1252: Record<string, number> = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };
export function winAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (CP1252[ch]) out.push(CP1252[ch]);
    else if (c === 0x2192) out.push(...[0x2d, 0x3e]); // → como ->
    else if (c < 256 && !(c >= 0x80 && c < 0xa0)) out.push(c);
    else out.push(0x3f);
  }
  return out;
}
const pdfStr = (s: string) => {
  const bytes = winAnsi(s);
  let out = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b < 32 || b > 126) out += `\\${b.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(b);
  }
  return `${out})`;
};

const moneyFmt = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
const cellText = (v: unknown, money?: boolean) => (v == null || v === '' ? '' : typeof v === 'number' ? (money ? moneyFmt.format(v) : String(v)) : String(v));
// Ancho aproximado de Helvetica (en ems): suficiente para recortar textos largos.
const approxWidth = (s: string, size: number) => [...s].reduce((a, ch) => a + (/[il.,:;'|!]/.test(ch) ? 0.28 : /[mwMW@]/.test(ch) ? 0.85 : /[A-Z0-9]/.test(ch) ? 0.64 : 0.52), 0) * size;
function fit(s: string, width: number, size: number) {
  if (approxWidth(s, size) <= width) return s;
  let t = s;
  while (t.length > 1 && approxWidth(`${t}…`, size) > width) t = t.slice(0, -1);
  return `${t}…`;
}

/** Arma un PDF con una o varias tablas; cada tabla empieza en página nueva. */
export function buildPdf(docTitle: string, tables: PdfTable[]): Uint8Array {
  const pages: string[] = [];
  for (const t of tables) {
    const n = Math.max(t.columns.length, 1);
    const all = [t.columns.map((c) => c.label), ...t.rows.map((r) => r.map((v, i) => cellText(v, t.columns[i]?.money)))];
    const want = t.columns.map((_, i) => Math.min(40, Math.max(6, ...all.map((r) => (r[i] ?? '').length))));
    const sum = want.reduce((a, b) => a + b, 0) || n;
    const widths = want.map((w) => ((W - 2 * M) * w) / sum);
    let ops: string[] = [];
    let y = 0;
    let pageNo = 0;
    const startPage = () => {
      pageNo++;
      ops = [];
      y = H - M;
      ops.push(`BT /F2 12 Tf ${M} ${y} Td ${pdfStr(t.title)} Tj ET`);
      const right = `${docTitle} · pág. ${pageNo}`;
      ops.push(`BT /F1 8 Tf ${(W - M - approxWidth(right, 8)).toFixed(1)} ${y} Td ${pdfStr(right)} Tj ET`);
      y -= 14;
      if (t.subtitle) { ops.push(`BT /F1 8.5 Tf ${M} ${y} Td ${pdfStr(t.subtitle)} Tj ET`); y -= 14; }
      header();
    };
    const row = (cells: string[], bold: boolean) => {
      let x = M;
      cells.forEach((c, i) => {
        const w = widths[i] ?? 40;
        const s = fit(c, w - 4, SIZE);
        const right = t.columns[i]?.money;
        const tx = right ? x + w - 2 - approxWidth(s, SIZE) : x + 2;
        if (s) ops.push(`BT /${bold ? 'F2' : 'F1'} ${SIZE} Tf ${tx.toFixed(1)} ${y.toFixed(1)} Td ${pdfStr(s)} Tj ET`);
        x += w;
      });
      y -= LINE;
    };
    const header = () => {
      ops.push(`0.93 g ${M} ${(y - 3).toFixed(1)} ${W - 2 * M} ${LINE} re f 0 g`);
      row(t.columns.map((c) => c.label), true);
      ops.push(`0.8 G 0.5 w ${M} ${(y + LINE - 3).toFixed(1)} m ${W - M} ${(y + LINE - 3).toFixed(1)} l S`);
    };
    const flush = () => pages.push(ops.join('\n'));
    startPage();
    const strong = new Set(t.strong ?? []);
    t.rows.forEach((r, i) => {
      if (y < M + LINE) { flush(); startPage(); }
      row(r.map((v, j) => cellText(v, t.columns[j]?.money)), strong.has(i));
    });
    if (!t.rows.length) row(['Sin movimientos en el periodo.'], false);
    for (const note of t.notes ?? []) {
      if (y < M + LINE) { flush(); startPage(); }
      ops.push(`BT /F1 7.5 Tf ${M} ${y.toFixed(1)} Td ${pdfStr(note)} Tj ET`);
      y -= LINE;
    }
    flush();
  }
  if (!pages.length) pages.push(`BT /F1 10 Tf ${M} ${H - M} Td ${pdfStr(docTitle)} Tj ET`);

  // Objetos: 1 catálogo, 2 páginas, 3 y 4 fuentes, luego (página, contenido) por cada hoja.
  const objs: string[] = [];
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ');
  objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  pages.forEach((content, i) => {
    const p = 5 + i * 2;
    objs[p] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${p + 1} 0 R >>`;
    objs[p + 1] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
  });
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  for (let i = 1; i < objs.length; i++) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Todo es ASCII (los acentos van como \ooo), así que cada carácter es un byte.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
