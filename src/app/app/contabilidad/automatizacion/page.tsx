'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { AccSettings } from '@/lib/acc/core';

const FIELDS: { key: 'clientes' | 'ventas_producto' | 'ventas_servicio' | 'iva'; label: string }[] = [
  { key: 'clientes', label: 'Cuenta por cobrar a clientes' },
  { key: 'ventas_producto', label: 'Ingreso por venta de productos' },
  { key: 'ventas_servicio', label: 'Ingreso por venta de servicios' },
  { key: 'iva', label: 'IVA generado' },
];

const NEXT = [
  'Reglas propias: «si el extracto dice X, contabiliza en la cuenta Y» para banco, compras y gastos.',
  'Importar extractos bancarios (Bancolombia, Davivienda, Nequi…) y conciliación con sugerencias automáticas.',
  'Comprobantes recurrentes: arriendo, nómina, depreciación y servicios cada mes sin escribirlos.',
  'Calendario tributario con recordatorios: IVA, retención en la fuente, ICA y renta según tu NIT.',
  'Compras con retención en la fuente, ReteIVA y ReteICA calculadas solas.',
  'Cartera y cuentas por pagar por edades con avisos de vencimiento.',
  'Informes programados que llegan a tu correo, cierre de año automático y API/webhooks para conectar otras apps.',
];

export default function Automatizacion() {
  const [s, setS] = useState<AccSettings | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  useEffect(() => { api<{ settings: AccSettings }>('/api/contabilidad/automatizacion').then((d) => setS(d.settings)).catch((e) => setError(e.message)); }, []);
  if (!s) return error ? <div className="alert bad">{error}</div> : <p className="muted">Cargando…</p>;

  async function save() {
    setError(''); setMsg('');
    try {
      setS((await api<{ settings: AccSettings }>('/api/contabilidad/automatizacion', { method: 'PUT', body: s })).settings);
      setMsg('Guardado.');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function sync() {
    setError(''); setMsg('');
    try {
      const { result } = await api<{ result: { facturas: number; pagos: number; anuladas: number; errores: string[] } }>('/api/contabilidad/automatizacion', { method: 'POST' });
      setMsg(`Contabilizadas ahora: ${result.facturas} factura(s), ${result.pagos} pago(s), ${result.anuladas} anulación(es).`);
      if (result.errores.length) setError(result.errores.slice(0, 5).join(' · '));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <>
      <div className="page-head">
        <h1>Automatización</h1>
        <p className="muted">Lo que la contabilidad hace sola por ti.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}
      <section className="card">
        <h2>Facturas de venta → asientos</h2>
        <label className="consent">
          <input type="checkbox" checked={s.auto_invoices} onChange={(e) => setS({ ...s, auto_invoices: e.target.checked })} />
          Contabilizar automáticamente cada factura (FV), cada abono o pago (RC) y cada anulación (NC). El cliente se crea como tercero.
        </label>
        <div className="row">
          {FIELDS.map((f) => (
            <div key={f.key} className="field">
              <label htmlFor={f.key}>{f.label}</label>
              <input id={f.key} inputMode="numeric" value={s[f.key]} onChange={(e) => setS({ ...s, [f.key]: e.target.value.replace(/\D/g, '') })} />
            </div>
          ))}
        </div>
        <h3>Dónde entra la plata según el medio de pago</h3>
        <div className="row">
          {Object.entries(s.medios).map(([m, code]) => (
            <div key={m} className="field">
              <label htmlFor={`m-${m}`}>{m}</label>
              <input id={`m-${m}`} inputMode="numeric" value={code} onChange={(e) => setS({ ...s, medios: { ...s.medios, [m]: e.target.value.replace(/\D/g, '') } })} />
            </div>
          ))}
        </div>
        <div className="row">
          <button type="button" className="shrink" onClick={save}>Guardar</button>
          <button type="button" className="ghost shrink" onClick={sync}>Contabilizar pendientes ahora</button>
        </div>
      </section>
      <section className="card">
        <h2>Próximas automatizaciones</h2>
        <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>{NEXT.map((n) => <li key={n}>{n}</li>)}</ul>
      </section>
    </>
  );
}
