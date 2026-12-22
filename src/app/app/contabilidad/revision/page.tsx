'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import type { CloseStep, Finding } from '@/lib/acc/review';

type Data = { findings: Finding[]; cierre: { month: string; from: string; to: string; steps: CloseStep[]; lockedUntil: string | null; closed: boolean } };
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const monthName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`;

export default function Revision() {
  const [d, setD] = useState<Data | null>(null);
  const [mes, setMes] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = (m = mes) => api<Data>(`/api/contabilidad/revision${m ? `?mes=${m}` : ''}`).then((x) => { setD(x); setMes(x.cierre.month); }).catch((e) => setError(e.message));
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function mark(step: CloseStep) {
    if (!d) return;
    await api('/api/contabilidad/revision', { method: 'POST', body: { accion: 'marcar', mes: d.cierre.month, paso: step.id, hecho: !step.done } }).catch((e) => setError(e.message));
    load();
  }
  async function lock(close: boolean) {
    if (!d) return;
    const ask = close
      ? `¿Cerrar ${monthName(d.cierre.month)}? Nada con fecha hasta el ${d.cierre.to} se podrá crear, editar ni anular, para que los informes que entregaste no cambien.`
      : `¿Reabrir ${monthName(d.cierre.month)}? Se podrá volver a registrar con fechas de ese mes.`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    try {
      await api('/api/contabilidad/revision', { method: 'POST', body: { accion: close ? 'cerrar' : 'reabrir', mes: d.cierre.month } });
      setMsg(close ? `${monthName(d.cierre.month)} quedó cerrado.` : `${monthName(d.cierre.month)} quedó abierto otra vez.`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (error && !d) return <div className="alert bad">{error}</div>;
  if (!d) return <p className="muted">Revisando tu contabilidad…</p>;
  const errors = d.findings.filter((f) => f.level === 'error');
  const pending = d.cierre.steps.filter((s) => !s.done).length;

  return (
    <>
      <div className="page-head">
        <h1>Revisión y cierre</h1>
        <p className="muted">Lo que revisa un contador antes de entregar informes: errores, descuadres y datos que faltan, cada uno con cómo arreglarlo. Después cierras el mes para que nadie lo cambie.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}

      <section className="card">
        <h2>Revisión automática</h2>
        {d.findings.length === 0 && <p>✅ No encontré errores ni datos pendientes. Tu contabilidad está en orden.</p>}
        {d.findings.length > 0 && <p className="muted small">{errors.length} error(es) y {d.findings.length - errors.length} aviso(s). Los errores cambian los informes; los avisos son buenas prácticas.</p>}
        {d.findings.map((f) => (
          <div key={f.id} className="check-row">
            <span className={`badge ${f.level === 'error' ? 'bad' : 'warn'}`}>{f.level === 'error' ? 'Error' : 'Aviso'}</span>
            <span className="grow">
              <strong>{f.title}</strong><br />
              <span className="small">{f.detail}</span><br />
              <span className="muted small">Cómo arreglarlo: {f.fix}</span>
            </span>
            <Link className="btn ghost shrink" href={f.href}>Ir</Link>
          </div>
        ))}
      </section>

      <section className="card">
        <div className="row" style={{ alignItems: 'end' }}>
          <h2 className="grow" style={{ margin: 0 }}>Cierre de {monthName(d.cierre.month)}</h2>
          <div className="field shrink" style={{ margin: 0 }}>
            <label htmlFor="mes">Mes</label>
            <input id="mes" type="month" value={mes} onChange={(e) => { setMes(e.target.value); if (e.target.value) load(e.target.value); }} />
          </div>
        </div>
        <p className="muted small">
          {d.cierre.lockedUntil ? `Cerrado hasta el ${d.cierre.lockedUntil}.` : 'Ningún mes está cerrado todavía.'} Los pasos con «auto» se revisan solos; los demás los marcas tú.
        </p>
        {d.cierre.steps.map((s) => (
          <div key={s.id} className="check-row">
            {s.auto
              ? <span aria-label={s.done ? 'Hecho' : 'Pendiente'}>{s.done ? '✅' : '⏳'}</span>
              : <input type="checkbox" aria-label={s.title} checked={s.done} disabled={d.cierre.closed} onChange={() => mark(s)} />}
            <span className="grow">
              <Link href={s.href}><strong>{s.title}</strong></Link>{s.auto && <span className="muted small"> · auto</span>}<br />
              <span className="muted small">{s.detail}</span>
            </span>
          </div>
        ))}
        <div className="row" style={{ marginTop: 12 }}>
          {!d.cierre.closed && (
            <button type="button" className="shrink" disabled={busy} onClick={() => lock(true)}>
              {pending ? `Cerrar el mes (faltan ${pending} paso(s))` : 'Cerrar el mes'}
            </button>
          )}
          {d.cierre.closed && <button type="button" className="ghost shrink" disabled={busy} onClick={() => lock(false)}>Reabrir el mes</button>}
          <Link className="btn ghost shrink" href={`/app/contabilidad/informes?tipo=resultados&desde=${d.cierre.from}&hasta=${d.cierre.to}`}>Ver resultados del mes</Link>
          <Link className="btn ghost shrink" href="/app/contabilidad/exportar">Paquete para el contador</Link>
        </div>
      </section>
    </>
  );
}
