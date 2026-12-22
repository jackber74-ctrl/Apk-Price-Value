'use client';
import { useState } from 'react';
import Link from 'next/link';
import BackupPanel from '@/components/BackupPanel';
import AccountantAccess from '@/components/AccountantAccess';
import { downloadFrom } from '@/lib/download-url';

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const FORMATS = [
  { id: 'siigo', label: 'Siigo Nube', hint: 'Columnas de la plantilla de comprobantes contables. En Siigo el tipo de comprobante es un código numérico: cambia la primera columna por el que tengas creado allá.' },
  { id: 'worldoffice', label: 'World Office', hint: 'Encabezado y movimiento del documento contable en la misma fila.' },
  { id: 'alegra', label: 'Alegra', hint: 'Columnas de la importación de comprobantes contables.' },
  { id: 'apv', label: 'Formato estándar', hint: 'El de la plantilla de importación de esta app: sirve para cualquier programa o para volver a importarlo aquí.' },
];

export default function Exportar() {
  const year = today().slice(0, 4);
  const [range, setRange] = useState({ desde: `${year}-01-01`, hasta: today() });
  const [fmt, setFmt] = useState('siigo');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const q = `desde=${range.desde}&hasta=${range.hasta}`;

  async function get(key: string, url: string, name: string) {
    setBusy(key); setError('');
    try {
      await downloadFrom(url, name);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }
  const f = FORMATS.find((x) => x.id === fmt)!;
  return (
    <>
      <div className="page-head">
        <h1>Exportar y copias</h1>
        <p className="muted">Todo lo que necesita tu contador en un archivo, tus movimientos listos para otro programa contable y una copia completa de tu cuenta. Para traer datos, usa <Link href="/app/contabilidad/importar">Importar</Link>.</p>
      </div>
      {error && <div className="alert bad">{error}</div>}
      <section className="card">
        <h2>Periodo</h2>
        <div className="row">
          <div className="field"><label htmlFor="d1">Desde</label><input id="d1" type="date" value={range.desde} onChange={(e) => setRange({ ...range, desde: e.target.value })} /></div>
          <div className="field"><label htmlFor="d2">Hasta</label><input id="d2" type="date" value={range.hasta} onChange={(e) => setRange({ ...range, hasta: e.target.value })} /></div>
          <div className="chips shrink" style={{ alignSelf: 'end' }}>
            <button type="button" className="chip" onClick={() => setRange({ desde: `${year}-01-01`, hasta: today() })}>Este año</button>
            <button type="button" className="chip" onClick={() => setRange({ desde: `${Number(year) - 1}-01-01`, hasta: `${Number(year) - 1}-12-31` })}>Año pasado</button>
            <button type="button" className="chip" onClick={() => { const t = today(); setRange({ desde: `${t.slice(0, 7)}-01`, hasta: t }); }}>Este mes</button>
          </div>
        </div>
      </section>

      <section className="card">
        <h2>Paquete para el contador</h2>
        <p className="muted small">
          Un .zip con un Excel (una hoja por informe) y el mismo contenido en PDF: balance general, estado de resultados, flujo de efectivo, balance de prueba,
          libro mayor, libro diario, auxiliares, saldos por tercero, cartera y cuentas por pagar por edades, inventario, ventas, compras, retenciones por proveedor
          e IVA mes a mes. Incluye el libro diario en CSV.
        </p>
        <button type="button" disabled={!!busy} onClick={() => get('pack', `/api/contabilidad/exportar?tipo=contador&${q}`, 'paquete-contador.zip')}>
          {busy === 'pack' ? 'Preparando…' : 'Descargar paquete (.zip)'}
        </button>
      </section>

      <AccountantAccess />

      <section className="card">
        <h2>Información exógena (medios magnéticos)</h2>
        <p className="muted small">
          Borrador de los formatos 1001 (pagos y retenciones), 1007 (ingresos), 1008 (cuentas por cobrar) y 1009 (cuentas por pagar) por tercero, armado desde tu contabilidad.
          Revísalo con tu contador y pásalo por el prevalidador de la DIAN antes de presentar: conceptos y cuantías menores cambian cada año.
        </p>
        <div className="row">
          {[Number(year) - 1, Number(year)].map((y) => (
            <button key={y} type="button" className={`shrink ${y === Number(year) ? 'ghost' : ''}`} disabled={!!busy} onClick={() => get(`ex${y}`, `/api/contabilidad/exportar?tipo=exogena&anio=${y}`, `exogena-${y}.xlsx`)}>
              {busy === `ex${y}` ? 'Preparando…' : `Año gravable ${y}`}
            </button>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Para otro programa contable</h2>
        <p className="muted small">Todos los comprobantes del periodo, una fila por línea, con las columnas que pide cada programa.</p>
        <div className="chips" style={{ marginBottom: 8 }}>
          {FORMATS.map((x) => <button key={x.id} type="button" className={`chip ${fmt === x.id ? 'on' : ''}`} onClick={() => setFmt(x.id)}>{x.label}</button>)}
        </div>
        <p className="small">{f.hint} Antes de subirlo, compáralo con la plantilla que descargas desde ese programa: si cambiaron el nombre de una columna, ajústalo en el Excel.</p>
        <div className="row">
          <button type="button" className="shrink" disabled={!!busy} onClick={() => get('x', `/api/contabilidad/exportar?tipo=${fmt}&formato=xlsx&${q}`, `movimientos-${fmt}.xlsx`)}>{busy === 'x' ? 'Preparando…' : 'Excel (.xlsx)'}</button>
          <button type="button" className="ghost shrink" disabled={!!busy} onClick={() => get('c', `/api/contabilidad/exportar?tipo=${fmt}&formato=csv&${q}`, `movimientos-${fmt}.csv`)}>{busy === 'c' ? 'Preparando…' : 'CSV'}</button>
        </div>
      </section>

      <BackupPanel />
    </>
  );
}
