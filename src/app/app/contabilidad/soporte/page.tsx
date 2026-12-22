'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
import { money } from '@/lib/format';
import Attachments from '@/components/Attachments';
import type { DsConfig, SupportDoc } from '@/lib/soporte';

export default function Soporte() {
  const [rows, setRows] = useState<SupportDoc[]>([]);
  const [cfg, setCfg] = useState<DsConfig | null>(null);
  const [open, setOpen] = useState<SupportDoc | null>(null);
  const [showCfg, setShowCfg] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const load = () => api<{ rows: SupportDoc[]; config: DsConfig }>('/api/soporte').then((d) => {
    setRows(d.rows); setCfg(d.config);
    const id = Number(new URLSearchParams(window.location.search).get('id'));
    if (id) setOpen(d.rows.find((r) => r.id === id) ?? null);
    if (!d.config.resolution) setShowCfg(true);
  }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function saveCfg() {
    try { await api('/api/soporte', { method: 'POST', body: { accion: 'config', ...cfg } }); setMsg('Numeración guardada.'); setShowCfg(false); load(); } catch (e) { setError((e as Error).message); }
  }
  async function patch(d: SupportDoc, body: object) {
    try { const row = await api<SupportDoc>(`/api/soporte/${d.id}`, { method: 'PATCH', body }); setOpen(row); load(); } catch (e) { setError((e as Error).message); }
  }

  return (
    <>
      <div className="page-head no-print">
        <h1>Documento soporte</h1>
        <p className="muted">Cuando le compras a alguien que no factura (una persona natural no obligada), tú expides el documento soporte para poder deducir ese costo. Sale de la compra que ya registraste en <Link href="/app/contabilidad/compras">Compras y gastos</Link> con el botón «Doc. soporte».</p>
      </div>
      {error && <div className="alert bad no-print">{error}</div>}
      {msg && <div className="alert no-print">{msg}</div>}

      {cfg && (
        <section className="card no-print">
          <div className="row"><h2 className="grow">Numeración autorizada</h2><button type="button" className="ghost shrink" onClick={() => setShowCfg((v) => !v)}>{showCfg ? 'Cerrar' : 'Cambiar'}</button></div>
          {!showCfg && <p className="small">{cfg.prefix}{cfg.range_from} a {cfg.prefix}{cfg.range_to}{cfg.resolution ? ` · ${cfg.resolution}` : ' · sin resolución'}{cfg.valid_to ? ` · vigente hasta ${cfg.valid_to}` : ''}</p>}
          {showCfg && (
            <>
              <p className="muted small">La numeración del documento soporte se pide a la DIAN en el portal MUISCA (formulario 1876, «Documento soporte en adquisiciones a no obligados»). Escribe aquí lo que te autoricen.</p>
              <div className="row">
                <div className="field shrink"><label htmlFor="dp">Prefijo</label><input id="dp" value={cfg.prefix} onChange={(e) => setCfg({ ...cfg, prefix: e.target.value })} style={{ width: 80 }} /></div>
                <div className="field"><label htmlFor="df">Desde</label><input id="df" inputMode="numeric" value={cfg.range_from} onChange={(e) => setCfg({ ...cfg, range_from: Number(e.target.value) })} /></div>
                <div className="field"><label htmlFor="dt">Hasta</label><input id="dt" inputMode="numeric" value={cfg.range_to} onChange={(e) => setCfg({ ...cfg, range_to: Number(e.target.value) })} /></div>
                <div className="field"><label htmlFor="dn">Siguiente</label><input id="dn" inputMode="numeric" value={cfg.next} onChange={(e) => setCfg({ ...cfg, next: Number(e.target.value) })} /></div>
              </div>
              <div className="row">
                <div className="field"><label htmlFor="dr">Resolución DIAN</label><input id="dr" value={cfg.resolution} onChange={(e) => setCfg({ ...cfg, resolution: e.target.value })} placeholder="Ej.: Resolución 18764000000000 del 2026-01-15" /></div>
                <div className="field"><label htmlFor="dv">Vigente hasta</label><input id="dv" type="date" value={cfg.valid_to} onChange={(e) => setCfg({ ...cfg, valid_to: e.target.value })} /></div>
              </div>
              <button type="button" onClick={saveCfg}>Guardar numeración</button>
            </>
          )}
        </section>
      )}

      {open && (
        <section className="card doc-print">
          <div className="row"><h2 className="grow">Documento soporte {open.number}</h2>{open.status === 'Anulado' && <span className="badge bad">Anulado</span>}</div>
          <p className="small muted">Documento soporte en adquisiciones efectuadas a sujetos no obligados a expedir factura de venta o documento equivalente. {open.buyer.resolution}</p>
          <div className="grid2">
            <div><strong>Adquiriente (quien compra)</strong><br />{open.buyer.name}<br />NIT/CC {open.buyer.doc}<br /><span className="small">{open.buyer.address} {open.buyer.phone}</span></div>
            <div><strong>Vendedor o prestador</strong><br />{open.seller.name}<br />{open.seller.doc_type} {open.seller.doc}<br /><span className="small">{open.seller.address} {open.seller.city} {open.seller.phone}</span></div>
          </div>
          <p className="small">Fecha: {open.issue_date}</p>
          <div className="table-wrap"><table><thead><tr><th>Descripción</th><th className="num">Valor</th></tr></thead>
            <tbody>{open.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className="num">{money(l.base)}</td></tr>)}</tbody></table></div>
          <div className="kv"><span>Subtotal</span><span>{money(open.subtotal)}</span></div>
          {open.retefuente > 0 && <div className="kv"><span>Retención en la fuente</span><span>−{money(open.retefuente)}</span></div>}
          {open.reteica > 0 && <div className="kv"><span>ReteICA</span><span>−{money(open.reteica)}</span></div>}
          <div className="kv"><strong>Total a pagar</strong><strong>{money(open.total)}</strong></div>
          {open.dian_cuds && <p className="small">CUDS: {open.dian_cuds}</p>}
          <div className="row no-print" style={{ marginTop: 10 }}>
            <button type="button" className="shrink" onClick={() => window.print()}>Imprimir o PDF</button>
            {open.status !== 'Anulado' && <button type="button" className="ghost shrink" onClick={() => { const c = window.prompt('CUDS o número de validación de la DIAN:', open.dian_cuds); if (c != null) patch(open, { dian_cuds: c }); }}>Registrar CUDS</button>}
            {open.status !== 'Anulado' && <button type="button" className="danger shrink" onClick={() => window.confirm('¿Anular este documento soporte? En la DIAN se anula con una nota de ajuste.') && patch(open, { status: 'Anulado' })}>Anular</button>}
            <button type="button" className="ghost shrink" onClick={() => setOpen(null)}>Cerrar</button>
          </div>
          <Attachments tipo="soporte" id={open.id} />
          <p className="muted small no-print">Desde 2022 el documento soporte es electrónico: transmítelo gratis en la solución gratuita de la DIAN (copiando estos datos) o con un proveedor tecnológico conectado, y registra aquí el CUDS que te devuelve.</p>
        </section>
      )}

      <section className="card no-print">
        <h2>Documentos expedidos</h2>
        {!rows.length && <p className="muted small">Aún no has expedido documentos soporte.</p>}
        <div className="table-wrap"><table><thead><tr><th>Número</th><th>Fecha</th><th>Vendedor</th><th className="num">Total</th><th>Estado</th><th></th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td>{r.number}</td><td>{r.issue_date}</td><td>{r.seller.name}</td><td className="num">{money(r.total)}</td>
              <td><span className={`badge ${r.status === 'Anulado' ? 'bad' : r.dian_cuds ? '' : 'warn'}`}>{r.status === 'Anulado' ? 'Anulado' : r.dian_cuds ? 'Transmitido' : 'Falta transmitir'}</span></td>
              <td><button type="button" className="ghost" onClick={() => setOpen(r)}>Ver</button></td></tr>
          ))}</tbody></table></div>
      </section>
    </>
  );
}
