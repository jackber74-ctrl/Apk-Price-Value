'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import { parseTable } from '@/lib/acc/io';
import { downloadXlsx } from '@/lib/acc/download';

type Kind = 'asientos' | 'terceros' | 'cuentas';
const KINDS: Record<Kind, { title: string; hint: string; headers: string[]; example: (string | number)[][] }> = {
  asientos: {
    title: 'Asientos contables',
    hint: 'Una fila por línea. Las filas con el mismo comprobante y número forman un asiento, y cada asiento debe cuadrar. Sirve para traer movimientos de Siigo, Alegra, World Office o de tu Excel.',
    headers: ['Fecha', 'Comprobante', 'Número', 'Cuenta', 'Tercero', 'Centro de costo', 'Descripción', 'Débito', 'Crédito'],
    example: [
      ['2026-01-01', 'AP', 1, '110505', '', '', 'Saldos iniciales', 500000, 0],
      ['2026-01-01', 'AP', 1, '111005', '', '', 'Saldos iniciales', 2300000, 0],
      ['2026-01-01', 'AP', 1, '313005', '', '', 'Saldos iniciales', 0, 2800000],
      ['2026-01-15', 'CE', 1, '512010', '', '', 'Arriendo enero', 800000, 0],
      ['2026-01-15', 'CE', 1, '111005', '', '', 'Arriendo enero', 0, 800000],
    ],
  },
  terceros: {
    title: 'Terceros',
    hint: 'Clientes, proveedores y empleados. Si el documento ya existe, se actualizan sus datos.',
    headers: ['Tipo documento', 'Documento', 'Nombre', 'Tipo', 'Persona', 'Teléfono', 'Correo', 'Dirección', 'Ciudad'],
    example: [['NIT', '900123456', 'Proveedor de Empaques SAS', 'Proveedor', 'Jurídica', '3001234567', 'ventas@empaques.co', 'Cra 10 # 20-30', 'Bogotá']],
  },
  cuentas: {
    title: 'Plan de cuentas',
    hint: 'Agrega o renombra cuentas. Si el código ya existe, se actualiza el nombre. Los códigos de 6 o más dígitos quedan como auxiliares.',
    headers: ['Código', 'Nombre', 'Naturaleza'],
    example: [['51359501', 'Hosting y dominio', 'Débito'], ['41359501', 'Ventas tienda en línea', 'Crédito']],
  },
};

type Preview = { total: number; preview: Record<string, unknown>[]; errors: string[] };

export default function Importar() {
  const [kind, setKind] = useState<Kind>('asientos');
  const [table, setTable] = useState<string[][] | null>(null);
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  async function onFile(f: File | undefined) {
    setPreview(null); setResult(''); setErrors([]);
    if (!f) return;
    try {
      const t = parseTable(f.name, new Uint8Array(await f.arrayBuffer()));
      setTable(t);
      setFileName(f.name);
      setBusy(true);
      setPreview(await api<Preview>('/api/contabilidad/importar', { method: 'POST', body: { tipo: kind, tabla: t, probar: true } }));
    } catch (e) {
      setErrors([(e as Error).message || 'No se pudo leer el archivo. Usa Excel (.xlsx) o CSV.']);
    } finally {
      setBusy(false);
    }
  }
  async function run() {
    if (!table) return;
    setBusy(true);
    try {
      const r = await api<{ created?: number; updated?: number; errors: string[] }>('/api/contabilidad/importar', { method: 'POST', body: { tipo: kind, tabla: table } });
      setResult(`Listo: ${r.created ?? 0} creado(s)${r.updated ? ` y ${r.updated} actualizado(s)` : ''}.`);
      setErrors(r.errors);
      setPreview(null);
      setTable(null);
    } catch (e) {
      setErrors([(e as Error).message]);
    } finally {
      setBusy(false);
    }
  }
  const k = KINDS[kind];
  return (
    <>
      <div className="page-head">
        <h1>Importar</h1>
        <p className="muted">Sube un Excel (.xlsx) o CSV. Las columnas se reconocen por su nombre, en cualquier orden. Primero verás una revisión y nada se guarda hasta que confirmes.</p>
      </div>
      <div className="chips" style={{ marginBottom: 12 }}>
        {(Object.keys(KINDS) as Kind[]).map((x) => (
          <button key={x} type="button" className={`chip ${kind === x ? 'on' : ''}`} onClick={() => { setKind(x); setPreview(null); setTable(null); setResult(''); setErrors([]); }}>{KINDS[x].title}</button>
        ))}
      </div>
      <section className="card">
        <h2>{k.title}</h2>
        <p className="muted small">{k.hint}</p>
        <p className="small">Columnas: {k.headers.join(' · ')}</p>
        <div className="row">
          <button type="button" className="ghost shrink" onClick={() => downloadXlsx(`Plantilla ${k.title}`, [{ name: k.title, headers: k.headers, rows: k.example }])}>Descargar plantilla de Excel</button>
          <label className="btn shrink" style={{ margin: 0, color: 'var(--accent-ink)' }}>
            Elegir archivo
            <input type="file" accept=".xlsx,.csv,.txt" style={{ display: 'none' }} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {fileName && <span className="muted small shrink">{fileName}</span>}
        </div>
      </section>
      {busy && <p className="muted">Revisando…</p>}
      {result && <div className="alert">{result}</div>}
      {errors.length > 0 && (
        <div className="alert bad">
          <strong>{errors.length} aviso(s):</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{errors.slice(0, 30).map((e) => <li key={e}>{e}</li>)}</ul>
          {errors.length > 30 && <p className="small">…y {errors.length - 30} más.</p>}
        </div>
      )}
      {preview && (
        <section className="card">
          <h2>Revisión</h2>
          <p>Se encontraron <strong>{preview.total}</strong> {kind === 'asientos' ? 'asiento(s)' : 'registro(s)'}{preview.errors.length ? ` y ${preview.errors.length} fila(s) con problemas que se omitirán` : ''}.</p>
          <div className="table-wrap">
            <table>
              <tbody>
                {preview.preview.map((r, i) => (
                  <tr key={i}>
                    {kind === 'asientos'
                      ? [<td key="a">{String(r.date)}</td>, <td key="b">{String(r.type)}</td>, <td key="c" style={{ whiteSpace: 'normal' }}>{String(r.description || '')}</td>, <td key="d">{(r.lines as unknown[]).length} líneas</td>]
                      : Object.values(r).map((v, j) => <td key={j}>{String(v ?? '')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="shrink" disabled={busy || preview.total === 0} onClick={run}>Importar {preview.total}</button>
            <button type="button" className="ghost shrink" onClick={() => { setPreview(null); setTable(null); }}>Cancelar</button>
          </div>
        </section>
      )}
    </>
  );
}
