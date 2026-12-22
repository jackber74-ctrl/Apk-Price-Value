'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import type { Report } from '@/lib/acc/reports';
import type { Finding } from '@/lib/acc/review';

type Home = { business: { name: string; nit: string }; para: string; lockedUntil: string | null; reports: { id: string; title: string }[]; findings: Finding[] };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const fmt = (v: unknown, money?: boolean) => (money && typeof v === 'number' ? `$ ${Math.round(v).toLocaleString('es-CO')}` : v == null ? '' : String(v));

/** Vista de solo lectura para el contador: informes, revisión y descargas. No pide cuenta ni contraseña. */
export default function Contador() {
  const { token } = useParams<{ token: string }>();
  const base = `/api/contador/${token}`;
  const [home, setHome] = useState<Home | null>(null);
  const [error, setError] = useState('');
  const [tipo, setTipo] = useState('general');
  const [desde, setDesde] = useState(`${today().slice(0, 4)}-01-01`);
  const [hasta, setHasta] = useState(today());
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(base).then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.error ?? 'No se pudo abrir.'); setHome(d); }).catch((e) => setError(e.message));
  }, [base]);
  async function run() {
    setBusy(true);
    try {
      const r = await fetch(`${base}?informe=${tipo}&desde=${desde}&hasta=${hasta}`);
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setReport(d.report);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { if (home) run(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [home, tipo]);

  if (error && !home) return <main className="shell" style={{ padding: 24 }}><div className="alert bad">{error}</div></main>;
  if (!home) return <main className="shell" style={{ padding: 24 }}><p className="muted">Abriendo…</p></main>;
  const year = Number(today().slice(0, 4)) - 1;
  return (
    <main className="shell" style={{ padding: '24px 16px 48px' }}>
      <div className="page-head">
        <p className="muted small" style={{ margin: 0 }}>Acceso de solo lectura para {home.para}</p>
        <h1>{home.business.name || 'Contabilidad'}{home.business.nit && <span className="muted"> · NIT {home.business.nit}</span>}</h1>
        <p className="muted">{home.lockedUntil ? `Períodos cerrados hasta el ${home.lockedUntil}.` : 'Sin períodos cerrados.'} Puedes ver los informes y descargar todo; no puedes cambiar nada.</p>
      </div>
      {error && <div className="alert bad">{error}</div>}

      <section className="card no-print">
        <div className="row" style={{ alignItems: 'end' }}>
          <div className="field"><label htmlFor="t">Informe</label>
            <select id="t" value={tipo} onChange={(e) => setTipo(e.target.value)}>{home.reports.map((r) => <option key={r.id} value={r.id}>{r.title}</option>)}</select>
          </div>
          <div className="field shrink"><label htmlFor="d">Desde</label><input id="d" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
          <div className="field shrink"><label htmlFor="h">Hasta</label><input id="h" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
          <div className="field shrink"><label>&nbsp;</label><button type="button" disabled={busy} onClick={run}>Ver</button></div>
        </div>
        <div className="row">
          <a className="btn ghost shrink" href={`${base}?descargar=paquete&desde=${desde}&hasta=${hasta}`}>Descargar paquete (Excel, PDF y CSV)</a>
          <a className="btn ghost shrink" href={`${base}?descargar=exogena&anio=${year}`}>Exógena {year} (borrador)</a>
          <button type="button" className="ghost shrink" onClick={() => window.print()}>Imprimir</button>
        </div>
      </section>

      {report && (
        <section className="card">
          <h2>{report.title}</h2>
          <p className="muted small">{report.period}</p>
          <div className="table-wrap">
            <table>
              <thead><tr>{report.columns.map((c) => <th key={c.key} className={c.money ? 'num' : ''}>{c.label}</th>)}</tr></thead>
              <tbody>
                {report.rows.map((r, i) => (
                  <tr key={i} style={r.strong ? { fontWeight: 700 } : undefined}>
                    {report.columns.map((c) => <td key={c.key} className={c.money ? 'num' : ''}>{fmt(r.cells[c.key], c.money)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.notes.map((n, i) => <p key={i} className="muted small">{n}</p>)}
        </section>
      )}

      <section className="card">
        <h2>Revisión automática</h2>
        {home.findings.length === 0 ? <p>Sin errores ni avisos.</p> : home.findings.map((f) => (
          <div key={f.id} className="check-row">
            <span className={`badge ${f.level === 'error' ? 'bad' : 'warn'}`}>{f.level === 'error' ? 'Error' : 'Aviso'}</span>
            <span className="grow"><strong>{f.title}</strong><br /><span className="small">{f.detail}</span></span>
          </div>
        ))}
      </section>
      <p className="muted small">Hecho con Apk Price Value.</p>
    </main>
  );
}
