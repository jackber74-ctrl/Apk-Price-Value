'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { money } from '@/lib/format';
import type { Panel } from '@/lib/panel';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const pct = (x: number | null) => (x == null ? '—' : `${(x * 100).toFixed(1).replace('.', ',')} %`);

function Kpi({ label, value, hint, href, tone }: { label: string; value: string; hint?: string; href?: string; tone?: 'neg' | 'warn' }) {
  const body = (
    <>
      <div className="label">{label}</div>
      <div className={`value ${tone === 'neg' ? 'neg' : ''}`}>{value}</div>
      {hint && <div className={`small ${tone === 'warn' ? 'warn-text' : 'muted'}`}>{hint}</div>}
    </>
  );
  return href ? <Link href={href} className="kpi" style={{ textDecoration: 'none', color: 'inherit' }}>{body}</Link> : <div className="kpi">{body}</div>;
}

export default function PanelPage() {
  const [d, setD] = useState<Panel | null>(null);
  const [error, setError] = useState('');
  const [hideSteps, setHideSteps] = useState(true);
  useEffect(() => { api<Panel>('/api/panel').then(setD).catch((e) => setError(e.message)); setHideSteps(localStorage.getItem('apv-hide-steps') === '1'); }, []);
  if (error) return <div className="alert bad">{error}</div>;
  if (!d) return <p className="muted" style={{ marginTop: 24 }}>Preparando tu panel…</p>;
  const max = Math.max(1, ...d.months.map((m) => m.ventas), d.equilibrio.ventas ?? 0);
  const eq = d.equilibrio;
  return (
    <>
      <div className="page-head">
        <h1>Panel financiero</h1>
        <p className="muted">Todo tu negocio en una pantalla: sale de la calculadora, el cotizador, las facturas{d.accounting ? ', la contabilidad, los bancos y el inventario' : ''}. Valores sin IVA.</p>
      </div>

      {!hideSteps && d.pasos.some((p) => !p.done) && (() => {
        const done = d.pasos.filter((p) => p.done).length;
        return (
          <section className="card" aria-label="Primeros pasos">
            <div className="row" style={{ alignItems: 'center' }}>
              <h2 className="grow" style={{ margin: 0 }}>Primeros pasos · {done} de {d.pasos.length}</h2>
              <button type="button" className="ghost shrink" onClick={() => { localStorage.setItem('apv-hide-steps', '1'); setHideSteps(true); }}>Ocultar</button>
            </div>
            <div className="meter" style={{ margin: '8px 0 4px' }}><div style={{ width: `${(done / d.pasos.length) * 100}%` }} /></div>
            {d.pasos.filter((p) => !p.done).slice(0, 4).map((p) => (
              <div key={p.id} className="check-row">
                <span aria-hidden="true">○</span>
                <span className="grow"><Link href={p.href}><strong>{p.title}</strong></Link><br /><span className="muted small">{p.hint}</span></span>
              </div>
            ))}
          </section>
        );
      })()}

      {d.comoVoy.length > 0 && (
        <section className="card" aria-label="¿Cómo voy?">
          <h2>¿Cómo voy?</h2>
          <ul className="insights">
            {d.comoVoy.map((x, i) => <li key={i} className={x.tone}><span aria-hidden="true">{x.tone === 'bien' ? '✅' : x.tone === 'ojo' ? '⚠️' : '💡'}</span> {x.text}</li>)}
          </ul>
        </section>
      )}

      {d.alertas.length > 0 && (
        <section className="card" aria-label="Alertas">
          <h2>Alertas</h2>
          {d.alertas.map((a, i) => (
            <div key={i} className="check-row">
              <span className={`badge ${a.level === 'alta' ? 'bad' : 'warn'}`}>{a.level === 'alta' ? 'Urgente' : 'Revisar'}</span>
              <span className="grow"><Link href={a.href}><strong>{a.title}</strong></Link><br /><span className="muted small">{a.detail}</span></span>
            </div>
          ))}
        </section>
      )}

      <div className="kpis">
        <Kpi label="Ventas del mes" value={money(d.ventasMes)} hint={`Año: ${money(d.ventasAno)}`} href="/app/facturacion" />
        <Kpi label="Utilidad real del mes" value={d.utilidadMes == null ? '—' : money(d.utilidadMes)} tone={(d.utilidadMes ?? 0) < 0 ? 'neg' : undefined}
          hint={d.utilidadAno == null ? 'Se calcula con la contabilidad (plan Pro+Plus)' : `Año: ${money(d.utilidadAno)}`} href={d.accounting ? '/app/contabilidad/informes?tipo=resultados' : '/planes'} />
        <Kpi label="Caja y bancos" value={d.caja == null ? '—' : money(d.caja)} hint={d.caja == null ? 'Con la contabilidad' : undefined} href={d.accounting ? '/app/contabilidad/bancos' : undefined} />
        <Kpi label="Te deben (cartera)" value={money(d.cartera.total)} tone={d.cartera.vencido > 0 ? 'warn' : undefined}
          hint={d.cartera.n ? `${d.cartera.n} factura(s)${d.cartera.vencido > 0 ? ` · vencido ${money(d.cartera.vencido)}` : ''}` : 'Nada pendiente'} href="/app/facturacion" />
        <Kpi label="Debes (cuentas por pagar)" value={d.porPagar == null ? '—' : money(d.porPagar.total)} tone={(d.porPagar?.vencido ?? 0) > 0 ? 'warn' : undefined}
          hint={d.porPagar == null ? 'Con la contabilidad' : d.porPagar.vencido > 0 ? `Vencido ${money(d.porPagar.vencido)}` : `${d.porPagar.n} compra(s)`} href={d.accounting ? '/app/contabilidad/compras' : undefined} />
        <Kpi label="Cotizaciones abiertas" value={money(d.cotizaciones.valor)} hint={`${d.cotizaciones.abiertas} sin respuesta${d.cotizaciones.aprobadas ? ` · ${d.cotizaciones.aprobadas} aprobada(s) por facturar` : ''}`} href="/app/cotizador" />
      </div>

      <div className="grid2">
        <section className="card">
          <h2>Ventas de los últimos 6 meses</h2>
          <div className="bars" role="img" aria-label={`Ventas por mes: ${d.months.map((m) => `${monthLabel(m.month)} ${money(m.ventas)}`).join(', ')}`}>
            {eq.ventas != null && <div className="bars-line" style={{ bottom: `${(eq.ventas / max) * 100}%` }}><span>Equilibrio {money(eq.ventas)}</span></div>}
            {d.months.map((m) => (
              <div key={m.month} className="bar-col" title={`${monthLabel(m.month)}: ventas ${money(m.ventas)}${m.utilidad != null ? ` · utilidad ${money(m.utilidad)}` : ''}`}>
                <div className="bar" style={{ height: `${Math.max(m.ventas > 0 ? 2 : 0, (m.ventas / max) * 100)}%` }} />
              </div>
            ))}
          </div>
          <div className="bars-x">{d.months.map((m) => <span key={m.month}>{monthLabel(m.month)}</span>)}</div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table>
              <thead><tr><th>Mes</th><th className="num">Ventas</th>{d.accounting && <th className="num">Utilidad real</th>}</tr></thead>
              <tbody>
                {[...d.months].reverse().map((m) => (
                  <tr key={m.month}><td>{monthLabel(m.month)}</td><td className="num">{money(m.ventas)}</td>{d.accounting && <td className={`num ${(m.utilidad ?? 0) < 0 ? 'neg' : ''}`}>{m.utilidad == null ? '—' : money(m.utilidad)}</td>}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <h2>Punto de equilibrio</h2>
          {eq.ventas == null ? (
            <p className="muted small">
              {eq.fijosMes > 0
                ? 'Para calcularlo hacen falta ventas con su costo (contabilidad) o productos con precio y unidades al mes en el modo avanzado.'
                : <>Registra tus gastos fijos en <Link href="/app/avanzado/gastos">Gastos fijos</Link> para calcularlo.</>}
            </p>
          ) : (
            <>
              <p style={{ margin: '0 0 6px' }}>Necesitas vender <strong>{money(eq.ventas)}</strong> al mes para cubrir {money(eq.fijosMes)} de gastos fijos.</p>
              <div className="meter" aria-label={`Avance del mes ${pct(eq.avance)}`}><div style={{ width: `${Math.min(100, (eq.avance ?? 0) * 100)}%` }} /></div>
              <p className="small" style={{ marginTop: 6 }}>
                Este mes vas en <strong>{pct(eq.avance)}</strong>{(eq.avance ?? 0) >= 1 ? ': ya cubriste los fijos, lo demás es ganancia.' : `: te faltan ${money(Math.max(0, eq.ventas - d.ventasMes))}.`}
              </p>
              <p className="muted small">
                Margen de contribución {pct(eq.ratio)} {eq.fuente === 'real' ? '(real: ventas menos costo de ventas del año)' : '(planeado: precios y costos de la calculadora)'}.
              </p>
            </>
          )}
        </section>
      </div>

      {d.margenes.length > 0 && (
        <section className="card">
          <h2>Margen planeado y margen real</h2>
          <p className="muted small">Planeado = el que elegiste en la calculadora. Con costos de hoy = tu precio actual con los precios de insumos de hoy. Real = lo vendido este año menos su costo de inventario.</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Producto</th><th className="num">Precio</th><th className="num">Planeado</th><th className="num">Con costos de hoy</th><th className="num">Real</th><th className="num">Vendido este año</th></tr></thead>
              <tbody>
                {d.margenes.map((m) => {
                  const low = m.atCurrentCost != null && m.atCurrentCost < m.planned - 0.01;
                  const lowReal = m.real != null && m.real < m.planned - 0.01;
                  return (
                    <tr key={m.name}>
                      <td>{m.name}</td><td className="num">{m.price ? money(m.price) : '—'}</td><td className="num">{pct(m.planned)}</td>
                      <td className={`num ${low ? 'neg' : ''}`}>{pct(m.atCurrentCost)}{low ? ' ▼' : ''}</td>
                      <td className={`num ${lowReal ? 'neg' : ''}`}>{pct(m.real)}{lowReal ? ' ▼' : ''}</td>
                      <td className="num">{m.soldUnits ? `${m.soldUnits} · ${money(m.revenue)}` : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted small" style={{ marginTop: 6 }}>El margen real sale cuando el producto está en el inventario y se vende con el mismo nombre en la factura.</p>
        </section>
      )}

      {d.vencimientos.length > 0 && (
        <section className="card">
          <h2>Próximas fechas</h2>
          {d.vencimientos.map((r, i) => (
            <div key={i} className="check-row">
              {r.overdue && <span className="badge bad">Vencido</span>}
              <span className="grow"><Link href={r.href}>{r.title}</Link><br /><span className="muted small">{r.date}</span></span>
              <strong style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{r.amount != null ? money(r.amount) : ''}</strong>
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <h2>Atajos</h2>
        <div className="row">
          <Link className="btn shrink" href="/app/calculadora">Calcular un precio</Link>
          <Link className="btn ghost shrink" href="/app/cotizador">Nueva cotización</Link>
          <Link className="btn ghost shrink" href="/app/facturacion">Facturar</Link>
          {d.accounting && <Link className="btn ghost shrink" href="/app/contabilidad/compras">Registrar compra</Link>}
          {d.accounting && <Link className="btn ghost shrink" href="/app/contabilidad/bancos">Subir extracto</Link>}
        </div>
      </section>
    </>
  );
}
