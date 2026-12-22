'use client';
// Copia de seguridad completa de la cuenta: descargar y restaurar.
import { useState } from 'react';
import { downloadFrom } from '@/lib/download-url';

type Summary = { created_at: string; counts: Record<string, number> };
const LABELS: Record<string, string> = {
  customers: 'clientes', suppliers: 'proveedores', supplies: 'insumos', products: 'productos', fixed_costs: 'gastos fijos', quotes: 'cálculos',
  estimates: 'cotizaciones', sales_invoices: 'facturas', acc_entries: 'comprobantes', acc_thirds: 'terceros', acc_purchases: 'compras', acc_items: 'productos de inventario',
};

export default function BackupPanel() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [file, setFile] = useState<{ name: string; bytes: ArrayBuffer; summary: Summary } | null>(null);
  const [confirm, setConfirm] = useState('');

  async function download() {
    setBusy(true); setError(''); setMsg('');
    try {
      await downloadFrom('/api/respaldo', 'respaldo-apk-price-value.apvbak');
      setMsg('Copia descargada. Guárdala en un lugar seguro (Drive, correo, USB).');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function pick(f: File | undefined) {
    setFile(null); setError(''); setMsg(''); setConfirm('');
    if (!f) return;
    setBusy(true);
    try {
      const bytes = await f.arrayBuffer();
      const res = await fetch('/api/respaldo', { method: 'POST', body: bytes, headers: { 'Content-Type': 'application/octet-stream' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setFile({ name: f.name, bytes, summary: data });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function restore() {
    if (!file) return;
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/respaldo?confirmar=RESTAURAR', { method: 'POST', body: file.bytes, headers: { 'Content-Type': 'application/octet-stream' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Error ${res.status}`);
      setMsg('Listo: tu cuenta quedó como estaba en la copia. Recarga la página para ver los datos.');
      setFile(null); setConfirm('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const counts = file ? Object.entries(file.summary.counts).filter(([k, n]) => LABELS[k] && n > 0) : [];
  return (
    <section className="card">
      <h2>Copia de seguridad</h2>
      <p className="muted small">
        Un archivo con todo: calculadora, cotizaciones, facturas, contabilidad, bancos e inventario. Restaurarlo deja la cuenta exactamente como estaba ese día
        (con sus vínculos y numeración). No incluye tu correo, contraseña, plan ni las claves de facturación electrónica.
      </p>
      <div className="row">
        <button type="button" className="shrink" disabled={busy} onClick={download}>{busy && !file ? 'Preparando…' : 'Descargar copia de seguridad'}</button>
        <label className="btn ghost shrink" style={{ margin: 0 }}>
          Restaurar una copia…
          <input type="file" accept=".apvbak,.gz,.json" style={{ display: 'none' }} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      {msg && <div className="alert" style={{ marginTop: 10 }}>{msg}</div>}
      {error && <div className="alert bad" style={{ marginTop: 10 }}>{error}</div>}
      {file && (
        <div className="alert warn" style={{ marginTop: 10 }}>
          <p style={{ marginTop: 0 }}>
            <strong>{file.name}</strong>, del {new Date(file.summary.created_at).toLocaleString('es-CO')}.{' '}
            {counts.length ? `Trae ${counts.map(([k, n]) => `${n} ${LABELS[k]}`).join(', ')}.` : 'No trae datos.'}
          </p>
          <p>Restaurar <strong>reemplaza todo</strong> lo que tienes hoy por lo de la copia; lo que hayas hecho después se pierde. Descarga primero una copia de hoy por si acaso.</p>
          <div className="row">
            <div className="field">
              <label htmlFor="rconf">Escribe RESTAURAR para confirmar</label>
              <input id="rconf" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            </div>
            <button type="button" className="shrink" disabled={busy || confirm !== 'RESTAURAR'} onClick={restore}>{busy ? 'Restaurando…' : 'Restaurar'}</button>
            <button type="button" className="ghost shrink" onClick={() => setFile(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </section>
  );
}
