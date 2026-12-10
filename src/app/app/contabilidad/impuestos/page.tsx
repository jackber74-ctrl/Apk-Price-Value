'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { money } from '@/lib/format';
import { WH_CONCEPTS, concept, type TaxSettings } from '@/lib/acc/tax';
import { downloadXlsx } from '@/lib/acc/download';

type Line = { code: string; name: string; amount: number };
type Summary = {
  from: string; to: string;
  iva: { generado: number; descontable: number; saldo: number };
  retenciones: { detalle: Line[]; total: number };
  anticipos: { detalle: Line[]; total: number };
  ica: number;
};
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 7)}-01`;

export default function Impuestos() {
  const [tax, setTax] = useState<TaxSettings | null>(null);
  const [desde, setDesde] = useState(monthStart());
  const [hasta, setHasta] = useState(today());
  const [sum, setSum] = useState<Summary | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const loadSummary = () => api<{ tax: TaxSettings; summary: Summary }>(`/api/contabilidad/impuestos?desde=${desde}&hasta=${hasta}`)
    .then((d) => { setTax((t) => t ?? d.tax); setSum(d.summary); }).catch((e) => setError(e.message));
  useEffect(() => { loadSummary(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function save() {
    setMsg(''); setError('');
    try {
      setTax((await api<{ tax: TaxSettings }>('/api/contabilidad/impuestos', { method: 'PUT', body: tax })).tax);
      setMsg('Configuración guardada.');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function exportSummary() {
    if (!sum) return;
    downloadXlsx(`Impuestos ${sum.from} a ${sum.to}`, [{
      name: 'Impuestos', headers: ['Concepto', 'Cuenta', 'Valor'],
      rows: [
        ['IVA generado en ventas', '2408', sum.iva.generado], ['IVA descontable en compras', '240810', sum.iva.descontable], ['IVA a pagar (saldo)', '', sum.iva.saldo],
        ...sum.retenciones.detalle.map((d) => [`Retención por pagar: ${d.name}`, d.code, d.amount]), ['Total retenciones por pagar', '', sum.retenciones.total],
        ...sum.anticipos.detalle.map((d) => [`Te retuvieron: ${d.name}`, d.code, d.amount]), ['ICA por pagar', '2412', sum.ica],
      ],
    }]);
  }
  if (!tax) return error ? <div className="alert bad">{error}</div> : <p className="muted">Cargando…</p>;
  const ov = (key: string, field: 'rate' | 'rate_no_decl' | 'base_uvt', v: string) =>
    setTax({ ...tax, overrides: { ...tax.overrides, [key]: { ...tax.overrides[key], [field]: v === '' ? undefined : parseFloat(v.replace(',', '.')) } } });

  return (
    <>
      <div className="page-head">
        <h1>Impuestos</h1>
        <p className="muted">Cuánto IVA y retenciones debes declarar en el periodo, y las tarifas que usa la app al registrar compras.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}
      <section className="card">
        <h2>Resumen del periodo</h2>
        <div className="row">
          <div className="field"><label htmlFor="d">Desde</label><input id="d" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
          <div className="field"><label htmlFor="h">Hasta</label><input id="h" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
          <div className="field shrink"><button type="button" onClick={loadSummary}>Calcular</button></div>
          <div className="field shrink"><button type="button" className="ghost" onClick={exportSummary}>Exportar a Excel</button></div>
        </div>
        {sum && (
          <div className="grid2">
            <div className="card tight">
              <h3>IVA (formulario 300)</h3>
              <div className="kv"><span>IVA generado en ventas</span><strong>{money(sum.iva.generado)}</strong></div>
              <div className="kv"><span>IVA descontable en compras</span><strong>−{money(sum.iva.descontable)}</strong></div>
              <div className="kv"><span>{sum.iva.saldo >= 0 ? 'IVA a pagar' : 'Saldo a favor'}</span><strong className={sum.iva.saldo < 0 ? 'diff-ok' : ''}>{money(Math.abs(sum.iva.saldo))}</strong></div>
              {sum.ica > 0 && <div className="kv"><span>ICA por pagar</span><strong>{money(sum.ica)}</strong></div>}
            </div>
            <div className="card tight">
              <h3>Retenciones por pagar (formulario 350)</h3>
              {sum.retenciones.detalle.length === 0 && <p className="muted small">No practicaste retenciones en este periodo.</p>}
              {sum.retenciones.detalle.map((d) => <div key={d.code} className="kv"><span>{d.code} {d.name}</span><strong>{money(d.amount)}</strong></div>)}
              <div className="kv"><span>Total</span><strong>{money(sum.retenciones.total)}</strong></div>
              {sum.anticipos.total > 0 && <p className="muted small" style={{ marginTop: 8 }}>Te retuvieron {money(sum.anticipos.total)} (se descuentan en tu declaración).</p>}
            </div>
          </div>
        )}
        <p className="muted small">Es una ayuda calculada con tus comprobantes; revisa con tu contador antes de presentar en la DIAN.</p>
      </section>

      <section className="card">
        <h2>Configuración de retenciones</h2>
        <label className="consent"><input type="checkbox" checked={tax.agente_retenedor} onChange={(e) => setTax({ ...tax, agente_retenedor: e.target.checked })} /> Soy agente de retención (practico ReteFuente a mis proveedores)</label>
        <div className="row">
          <div className="field"><label htmlFor="uvt">Valor UVT</label><input id="uvt" inputMode="numeric" value={tax.uvt} onChange={(e) => setTax({ ...tax, uvt: Number(e.target.value.replace(/\D/g, '')) })} /></div>
          <div className="field"><label htmlFor="ri">ReteIVA (% del IVA)</label><input id="ri" inputMode="decimal" value={tax.reteiva_pct} onChange={(e) => setTax({ ...tax, reteiva_pct: Number(e.target.value.replace(',', '.')) || 0 })} /></div>
          <div className="field"><label htmlFor="rc">ReteICA de tu municipio (por mil)</label><input id="rc" inputMode="decimal" value={tax.reteica_por_mil} onChange={(e) => setTax({ ...tax, reteica_por_mil: Number(e.target.value.replace(',', '.')) || 0 })} /></div>
        </div>
        <div className="row">
          {([['proveedores', 'Proveedores (compras)'], ['acreedores', 'Acreedores (servicios)'], ['iva_descontable', 'IVA descontable'], ['reteiva_account', 'ReteIVA por pagar'], ['reteica_account', 'ReteICA por pagar']] as const).map(([key, label]) => (
            <div key={key} className="field"><label htmlFor={key}>{label}</label><input id={key} inputMode="numeric" value={tax[key]} onChange={(e) => setTax({ ...tax, [key]: e.target.value.replace(/\D/g, '') })} /></div>
          ))}
        </div>
        <h3>Tarifas de retención en la fuente</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Concepto</th><th className="num">Base mínima (UVT)</th><th className="num">Base en pesos</th><th className="num">Tarifa %</th><th className="num">No declarante %</th><th>Cuenta</th></tr></thead>
            <tbody>
              {WH_CONCEPTS.filter((c) => c.key !== 'ninguna').map((c0) => {
                const c = concept(c0.key, tax);
                return (
                  <tr key={c.key}>
                    <td>{c.label}{c.rate_juridica !== undefined && <span className="muted small"> (jurídica {c.rate_juridica} %)</span>}</td>
                    <td className="num"><input aria-label="Base UVT" style={{ width: 80, textAlign: 'right' }} defaultValue={c.base_uvt} onBlur={(e) => ov(c.key, 'base_uvt', e.target.value)} /></td>
                    <td className="num">{money(c.base_uvt * tax.uvt)}</td>
                    <td className="num"><input aria-label="Tarifa" style={{ width: 70, textAlign: 'right' }} defaultValue={c.rate} onBlur={(e) => ov(c.key, 'rate', e.target.value)} /></td>
                    <td className="num"><input aria-label="Tarifa no declarante" style={{ width: 70, textAlign: 'right' }} defaultValue={c.rate_no_decl} onBlur={(e) => ov(c.key, 'rate_no_decl', e.target.value)} /></td>
                    <td>{c.account}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small">Valores por defecto: tabla vigente desde el 1 de julio de 2026 (Decreto 572 de 2025, UVT $52.374). Verifícalos con tu contador.</p>
        <button type="button" onClick={save}>Guardar configuración</button>
      </section>
    </>
  );
}
