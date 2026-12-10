'use client';
import { useEffect, useState } from 'react';
import { api, list } from '@/lib/client';
import type { AccSettings } from '@/lib/acc/core';
import { REPORT_LIST } from '@/lib/acc/report-list';
import CrudTable from '@/components/CrudTable';

type Schedule = { id: number; email: string; reports: string; frequency: string; reminders: boolean; active: boolean; last_sent: string | null };
type Token = { id: number; name: string; prefix: string; last_used: string | null; created_at: string };
type Hook = { id: number; url: string; secret: string; active: boolean; last_status: string };

const FIELDS: { key: 'clientes' | 'ventas_producto' | 'ventas_servicio' | 'iva'; label: string }[] = [
  { key: 'clientes', label: 'Cuenta por cobrar a clientes' },
  { key: 'ventas_producto', label: 'Ingreso por venta de productos' },
  { key: 'ventas_servicio', label: 'Ingreso por venta de servicios' },
  { key: 'iva', label: 'IVA generado' },
];


export default function Automatizacion() {
  const [s, setS] = useState<AccSettings | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [tokens, setTokens] = useState<Token[]>([]);
  const [newToken, setNewToken] = useState('');
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [year, setYear] = useState(new Date().getFullYear() - (new Date().getMonth() < 3 ? 1 : 0));
  const loadTokens = () => api<{ rows: Token[] }>('/api/contabilidad/api-tokens').then((d) => setTokens(d.rows)).catch(() => {});
  const loadHooks = () => api<{ rows: Hook[] }>('/api/contabilidad/webhooks').then((d) => setHooks(d.rows)).catch(() => {});
  useEffect(() => {
    api<{ settings: AccSettings }>('/api/contabilidad/automatizacion').then((d) => setS(d.settings)).catch((e) => setError(e.message));
    list<Schedule>('acc_schedules').then(setSchedules).catch(() => {});
    loadTokens(); loadHooks();
  }, []);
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
        <h2>Otras automatizaciones</h2>
        <ul className="small" style={{ paddingLeft: 18, margin: 0 }}>
          <li>Compras y gastos: IVA y retenciones calculados solos (<a href="/app/contabilidad/impuestos">Impuestos</a>).</li>
          <li>Bancos: reglas y sugerencias aprendidas al importar extractos (<a href="/app/contabilidad/bancos">Bancos</a>).</li>
          <li>Recurrentes y calendario tributario con valores calculados (<a href="/app/contabilidad/calendario">Calendario</a>).</li>
          <li>Todos los días a las 6 a. m. la app revisa facturas, recurrentes y reglas, y envía los correos programados.</li>
        </ul>
      </section>

      <section className="card">
        <h2>Informes por correo</h2>
        <p className="muted small">Llegan solos: semanal (los lunes, la semana anterior) o mensual (el día 1, el mes anterior), en Excel, con tus vencimientos próximos. Informes posibles: {REPORT_LIST.map((r) => r.id).join(', ')}.</p>
        <CrudTable<Schedule>
          resource="acc_schedules"
          rows={schedules}
          setRows={(u) => setSchedules(u)}
          blank={{ email: '', reports: 'resultados,general,cartera_edades', frequency: 'mensual', reminders: true, active: true }}
          addLabel="+ Programar informe"
          csvName="informes-programados"
          cols={[
            { key: 'email', label: 'Correo', width: 220 },
            { key: 'reports', label: 'Informes (separados por coma)', width: 260 },
            { key: 'frequency', label: 'Frecuencia', type: 'select', options: [{ value: 'semanal', label: 'Semanal' }, { value: 'mensual', label: 'Mensual' }] },
            { key: 'reminders', label: 'Vencimientos', type: 'bool' },
            { key: 'active', label: 'Activo', type: 'bool' },
            { key: 'last_sent', label: 'Último envío', computed: (r) => r.last_sent ?? '—' },
          ]}
          extraActions={(r) => (
            <button type="button" className="ghost" onClick={async () => {
              setMsg(''); setError('');
              try { await api('/api/contabilidad/correo', { method: 'POST', body: { id: r.id } }); setMsg(`Enviado a ${r.email}.`); } catch (e) { setError((e as Error).message); }
            }}>Enviar ya</button>
          )}
        />
      </section>

      <section className="card">
        <h2>Cierre del año</h2>
        <p className="muted small">Lleva los ingresos, costos y gastos del año a la utilidad (o pérdida) del ejercicio, con un comprobante CR del 31 de diciembre. El estado de resultados del año se sigue viendo completo.</p>
        <div className="row">
          <div className="field shrink" style={{ width: 110 }}><label htmlFor="yr">Año</label><input id="yr" inputMode="numeric" value={year} onChange={(e) => setYear(Number(e.target.value.replace(/\D/g, '')) || year)} /></div>
          <div className="field shrink"><button type="button" onClick={async () => {
            if (!window.confirm(`¿Cerrar el año ${year}?`)) return;
            setMsg(''); setError('');
            try { const r = await api<{ net: number }>('/api/contabilidad/cierre', { method: 'POST', body: { accion: 'cerrar', anio: year } }); setMsg(`Año ${year} cerrado. ${r.net >= 0 ? 'Utilidad' : 'Pérdida'}: ${Math.abs(r.net).toLocaleString('es-CO')}.`); } catch (e) { setError((e as Error).message); }
          }}>Cerrar año</button></div>
          <div className="field shrink"><button type="button" className="ghost" onClick={async () => {
            setMsg(''); setError('');
            try { await api('/api/contabilidad/cierre', { method: 'POST', body: { accion: 'reabrir', anio: year } }); setMsg(`Cierre de ${year} anulado.`); } catch (e) { setError((e as Error).message); }
          }}>Reabrir año</button></div>
        </div>
      </section>

      <section className="card">
        <h2>API para conectar otras apps</h2>
        <p className="muted small">
          Con un token puedes leer informes y crear asientos, compras y terceros desde otra app (Zapier, Make, n8n, tu tienda en línea…).
          Ejemplo: <code>GET /api/v1/contabilidad/informes?tipo=resultados</code> con el encabezado <code>Authorization: Bearer apv_…</code>.
          Recursos: <code>informes</code>, <code>asientos</code>, <code>compras</code>, <code>terceros</code>, <code>cuentas</code>, <code>inventario</code>.
        </p>
        {newToken && <div className="alert">Copia tu token ahora, no se volverá a mostrar: <code style={{ userSelect: 'all' }}>{newToken}</code></div>}
        <div className="row">
          <button type="button" className="shrink" onClick={async () => {
            const name = window.prompt('Nombre del token (para qué lo usarás)', 'Zapier');
            if (name == null) return;
            const r = await api<{ token: string }>('/api/contabilidad/api-tokens', { method: 'POST', body: { name } }).catch((e) => { setError(e.message); return null; });
            if (r) { setNewToken(r.token); loadTokens(); }
          }}>+ Crear token</button>
        </div>
        {tokens.length > 0 && (
          <table style={{ marginTop: 8 }}><tbody>
            {tokens.map((t) => (
              <tr key={t.id}><td>{t.name}</td><td><code>{t.prefix}…</code></td><td className="muted small">{t.last_used ? `Usado ${t.last_used.slice(0, 10)}` : 'Sin usar'}</td>
                <td><button type="button" className="danger" onClick={async () => { if (window.confirm('¿Revocar este token?')) { await api(`/api/contabilidad/api-tokens?id=${t.id}`, { method: 'DELETE' }); loadTokens(); } }}>Revocar</button></td></tr>
            ))}
          </tbody></table>
        )}
        <h3 style={{ marginTop: 16 }}>Webhooks</h3>
        <p className="muted small">Cada comprobante nuevo se envía por POST a tu URL (evento <code>asiento.creado</code>), firmado con <code>X-APV-Signature: sha256=…</code> (HMAC con el secreto).</p>
        <div className="row">
          <button type="button" className="ghost shrink" onClick={async () => {
            const url = window.prompt('URL que recibirá los avisos (https://…)');
            if (!url) return;
            await api('/api/contabilidad/webhooks', { method: 'POST', body: { url } }).then(loadHooks).catch((e) => setError(e.message));
          }}>+ Agregar webhook</button>
        </div>
        {hooks.length > 0 && (
          <table style={{ marginTop: 8 }}><tbody>
            {hooks.map((h) => (
              <tr key={h.id}><td style={{ whiteSpace: 'normal' }}>{h.url}</td><td className="small">Secreto: <code style={{ userSelect: 'all' }}>{h.secret}</code></td><td className="muted small">{h.last_status || 'Sin envíos'}</td>
                <td><button type="button" className="danger" onClick={async () => { await api(`/api/contabilidad/webhooks?id=${h.id}`, { method: 'DELETE' }); loadHooks(); }}>Quitar</button></td></tr>
            ))}
          </tbody></table>
        )}
      </section>
    </>
  );
}
