'use client';
import { useState } from 'react';
import { api } from '@/lib/client';
import { parseTable } from '@/lib/acc/io';
import { downloadXlsx } from '@/lib/acc/download';
import Link from 'next/link';

type Kind = 'terceros' | 'productos' | 'insumos' | 'gastos' | 'ventas' | 'asientos' | 'cuentas';
const KINDS: Record<Kind, { title: string; hint: string; headers: string[]; example: (string | number)[][] }> = {
  terceros: {
    title: 'Clientes y proveedores',
    hint: 'Un solo directorio: cada persona queda en el cotizador, la facturación y la contabilidad. Si el documento (o, sin documento, el nombre) ya existe, se actualizan sus datos.',
    headers: ['Tipo documento', 'Documento', 'Nombre', 'Tipo', 'Persona', 'Teléfono', 'Correo', 'Dirección', 'Ciudad'],
    example: [
      ['NIT', '900123456', 'Proveedor de Empaques SAS', 'Proveedor', 'Jurídica', '3001234567', 'ventas@empaques.co', 'Cra 10 # 20-30', 'Bogotá'],
      ['CC', '1020304050', 'Laura Gómez', 'Cliente', 'Natural', '3109876543', 'laura@correo.com', '', 'Medellín'],
    ],
  },
  productos: {
    title: 'Productos y servicios',
    hint: 'Llegan a la calculadora avanzada. Si traen «Cantidad en inventario», se crean en el inventario con su saldo inicial y su comprobante (solo si aún no tienen movimientos). Si el nombre ya existe, se actualiza.',
    headers: ['Nombre', 'Tipo', 'Categoría', 'Precio de venta', 'Unidades al mes', 'Otros costos variables', 'IVA %', 'Precio competencia', 'Cantidad en inventario', 'Costo unitario'],
    example: [
      ['Vela aromática 200 g', 'Producto', 'Velas', 35000, 40, 1500, 0, 38000, 25, 12500],
      ['Decoración de evento', 'Servicio', 'Eventos', 450000, 4, 0, 0, '', '', ''],
    ],
  },
  insumos: {
    title: 'Insumos y materiales',
    hint: 'Llegan a la calculadora con su proveedor (si el proveedor no existe, se crea en el directorio). Si el nombre ya existe, se actualiza el precio.',
    headers: ['Nombre', 'Categoría', 'Proveedor', 'Presentación', 'Cantidad', 'Unidad', 'Precio', 'IVA %', 'Merma %', 'Enlace', 'Fecha precio'],
    example: [['Cera de soya', 'Materia prima', 'Distribuidora Ceras', 'Bolsa 5 kg', 5000, 'g', 95000, 19, 3, '', '2026-12-01']],
  },
  gastos: {
    title: 'Gastos fijos',
    hint: 'Arriendo, servicios, internet… Llegan a la calculadora. Frecuencia: Mensual, Bimestral, Trimestral, Semestral, Anual, Quincenal o Semanal. Si el nombre ya existe, se actualiza el valor.',
    headers: ['Nombre', 'Categoría', 'Valor', 'Frecuencia', 'Obligatorio'],
    example: [['Arriendo local', 'Local', 800000, 'Mensual', 'Sí'], ['Dominio web', 'Tecnología', 90000, 'Anual', 'No']],
  },
  ventas: {
    title: 'Ventas históricas',
    hint: 'Ventas de antes de usar la app (por ejemplo, tu Excel de ingresos). Cada fila se contabiliza como comprobante FV sin crear facturas, así tu numeración no cambia. Pagada «No» la deja en cartera del cliente. Subir el mismo archivo otra vez no duplica nada.',
    headers: ['Fecha', 'Número', 'Cliente', 'Documento cliente', 'Concepto', 'Tipo', 'Subtotal', 'IVA', 'Total', 'Medio de pago', 'Pagada'],
    example: [
      ['2026-10-05', 'A20', 'Laura Gómez', '1020304050', 'Kit velas x3', 'Producto', 95000, 0, 95000, 'Transferencia', 'Sí'],
      ['2026-10-12', 'A21', 'Eventos del Valle SAS', '901222333', 'Decoración boda', 'Servicio', 1200000, 0, 1200000, 'Transferencia', 'No'],
    ],
  },
  asientos: {
    title: 'Asientos contables',
    hint: 'Una fila por línea. Las filas con el mismo comprobante y número forman un asiento, y cada asiento debe cuadrar. Sirve para traer movimientos de Siigo, Alegra, World Office o de tu Excel. Un asiento que ya se importó no se vuelve a crear.',
    headers: ['Fecha', 'Comprobante', 'Número', 'Cuenta', 'Tercero', 'Centro de costo', 'Descripción', 'Débito', 'Crédito'],
    example: [
      ['2026-01-01', 'AP', 1, '110505', '', '', 'Saldos iniciales', 500000, 0],
      ['2026-01-01', 'AP', 1, '111005', '', '', 'Saldos iniciales', 2300000, 0],
      ['2026-01-01', 'AP', 1, '313005', '', '', 'Saldos iniciales', 0, 2800000],
      ['2026-01-15', 'CE', 1, '512010', '', '', 'Arriendo enero', 800000, 0],
      ['2026-01-15', 'CE', 1, '111005', '', '', 'Arriendo enero', 0, 800000],
    ],
  },
  cuentas: {
    title: 'Plan de cuentas',
    hint: 'Agrega o renombra cuentas. Si el código ya existe, se actualiza el nombre. Los códigos de 6 o más dígitos quedan como auxiliares.',
    headers: ['Código', 'Nombre', 'Naturaleza'],
    example: [['51359501', 'Hosting y dominio', 'Débito'], ['41359501', 'Ventas tienda en línea', 'Crédito']],
  },
};

type Preview = { total: number; nuevos: number; actualizados: number; omitidos: number; preview: Record<string, unknown>[]; errors: string[] };

export default function Importar() {
  const [kind, setKind] = useState<Kind>('terceros');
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
      const r = await api<Preview>('/api/contabilidad/importar', { method: 'POST', body: { tipo: kind, tabla: table } });
      setResult(`Listo: ${r.nuevos} nuevo(s)${r.actualizados ? `, ${r.actualizados} actualizado(s)` : ''}${r.omitidos ? ` y ${r.omitidos} que ya estaban (no se duplicaron)` : ''}.`);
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
        <p className="muted">Sube un Excel (.xlsx) o CSV. Las columnas se reconocen por su nombre, en cualquier orden. Primero verás una revisión y nada se guarda hasta que confirmes. Subir el mismo archivo dos veces no duplica nada.</p>
      </div>
      <p className="small">Los extractos del banco se importan en <Link href="/app/contabilidad/bancos">Bancos</Link>. Para sacar información, mira <Link href="/app/contabilidad/exportar">Exportar y copias</Link>.</p>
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
          <p>
            Se encontraron <strong>{preview.total}</strong> {kind === 'asientos' ? 'asiento(s)' : kind === 'ventas' ? 'venta(s)' : 'registro(s)'}:{' '}
            <strong>{preview.nuevos}</strong> nuevo(s)
            {preview.actualizados > 0 && <>, <strong>{preview.actualizados}</strong> ya existen y se actualizarán</>}
            {preview.omitidos > 0 && <>, <strong>{preview.omitidos}</strong> ya se habían importado y se saltan</>}
            {preview.errors.length ? `. Hay ${preview.errors.length} aviso(s) abajo; esas filas no se guardan` : ''}.
          </p>
          <div className="table-wrap">
            <table>
              <tbody>
                {preview.preview.map((r, i) => (
                  <tr key={i}>
                    {kind === 'asientos'
                      ? [<td key="a">{String(r.date)}</td>, <td key="b">{String(r.type)}</td>, <td key="c" style={{ whiteSpace: 'normal' }}>{String(r.description || '')}</td>, <td key="d">{(r.lines as unknown[]).length} líneas</td>]
                      : Object.entries(r).filter(([k]) => k !== 'key').map(([, v], j) => <td key={j}>{typeof v === 'boolean' ? (v ? 'Sí' : 'No') : String(v ?? '')}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="shrink" disabled={busy || (preview.nuevos + preview.actualizados) === 0} onClick={run}>Confirmar e importar</button>
            <button type="button" className="ghost shrink" onClick={() => { setPreview(null); setTable(null); }}>Cancelar</button>
          </div>
        </section>
      )}
    </>
  );
}
