'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, list } from '@/lib/client';
import { REPORT_LIST } from '@/lib/acc/report-list';
import type { Report } from '@/lib/acc/reports';
import ReportView, { reportSheet } from '@/components/acc/ReportView';
import { downloadXlsx } from '@/lib/acc/download';

type Opt = { id: number; name: string; code?: string; doc?: string };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function Informes() {
  const sp = useSearchParams();
  const [tipo, setTipo] = useState(sp.get('tipo') ?? 'general');
  const [desde, setDesde] = useState(sp.get('desde') ?? `${today().slice(0, 4)}-01-01`);
  const [hasta, setHasta] = useState(sp.get('hasta') ?? today());
  const [nivel, setNivel] = useState(sp.get('nivel') ?? '3');
  const [cuenta, setCuenta] = useState(sp.get('cuenta') ?? '');
  const [centro, setCentro] = useState('');
  const [tercero, setTercero] = useState('');
  const [centros, setCentros] = useState<Opt[]>([]);
  const [terceros, setTerceros] = useState<Opt[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [biz, setBiz] = useState<{ name: string; nit: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    list<Opt>('acc_cost_centers').then(setCentros).catch(() => {});
    list<Opt>('acc_thirds').then(setTerceros).catch(() => {});
    api<{ profile: { name: string; biz_nit: string } }>('/api/account/profile').then((d) => setBiz({ name: d.profile?.name ?? '', nit: d.profile?.biz_nit ?? '' })).catch(() => {});
  }, []);

  const qs = (t: string) => new URLSearchParams({ tipo: t, desde, hasta, nivel, cuenta, centro, tercero }).toString();
  async function run(t = tipo) {
    setBusy(true);
    setError('');
    try {
      setReport((await api<{ report: Report }>(`/api/contabilidad/informes?${qs(t)}`)).report);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { run(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [tipo]);

  /** Un solo Excel con los estados financieros principales, una hoja por informe. */
  async function exportAll() {
    setBusy(true);
    try {
      const ids = ['general', 'resultados', 'flujo', 'prueba', 'mayor'];
      const reports = await Promise.all(ids.map((t) => api<{ report: Report }>(`/api/contabilidad/informes?${qs(t)}`).then((d) => d.report)));
      downloadXlsx(`Estados financieros ${desde} a ${hasta}`, reports.map(reportSheet));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const info = REPORT_LIST.find((r) => r.id === tipo);
  const atDate = ['general', 'terceros', 'cartera_edades', 'cxp_edades', 'inventario'].includes(tipo);
  const noThird = ['flujo', 'terceros', 'cartera_edades', 'cxp_edades', 'inventario'].includes(tipo);
  const usesLevel = ['general', 'resultados', 'prueba'].includes(tipo);
  const usesAccount = ['prueba', 'diario', 'auxiliar', 'terceros'].includes(tipo);
  return (
    <>
      <div className="page-head no-print">
        <h1>Informes</h1>
        <p className="muted">Elige un informe y el periodo. Todos se pueden exportar a Excel, CSV o PDF.</p>
      </div>
      <div className="chips no-print" style={{ marginBottom: 12 }}>
        {REPORT_LIST.map((r) => (
          <button key={r.id} type="button" className={`chip ${tipo === r.id ? 'on' : ''}`} onClick={() => setTipo(r.id)} title={r.hint}>{r.title}</button>
        ))}
      </div>
      <section className="card no-print">
        <p className="muted small">{info?.hint}</p>
        <div className="row">
          {!atDate && (
            <div className="field"><label htmlFor="desde">Desde</label><input id="desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
          )}
          <div className="field"><label htmlFor="hasta">{atDate ? 'A la fecha' : 'Hasta'}</label><input id="hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
          {usesLevel && (
            <div className="field">
              <label htmlFor="nivel">Detalle</label>
              <select id="nivel" value={nivel} onChange={(e) => setNivel(e.target.value)}>
                <option value="1">Clase</option><option value="2">Grupo</option><option value="3">Cuenta (4 dígitos)</option>
                <option value="4">Subcuenta (6 dígitos)</option><option value="5">Auxiliar</option>
              </select>
            </div>
          )}
          {usesAccount && (
            <div className="field">
              <label htmlFor="cuenta">Cuenta (empieza por)</label>
              <input id="cuenta" inputMode="numeric" placeholder={tipo === 'terceros' ? '1305' : tipo === 'auxiliar' ? '11' : 'Todas'} value={cuenta} onChange={(e) => setCuenta(e.target.value.replace(/\D/g, ''))} />
            </div>
          )}
          {centros.length > 0 && !noThird && (
            <div className="field">
              <label htmlFor="centro">Centro de costo</label>
              <select id="centro" value={centro} onChange={(e) => setCentro(e.target.value)}>
                <option value="">Todos</option>
                {centros.map((c) => <option key={c.id} value={c.id}>{c.code ? `${c.code} · ` : ''}{c.name}</option>)}
              </select>
            </div>
          )}
          {!noThird && (
            <div className="field">
              <label htmlFor="tercero">Tercero</label>
              <select id="tercero" value={tercero} onChange={(e) => setTercero(e.target.value)}>
                <option value="">Todos</option>
                {terceros.map((t) => <option key={t.id} value={t.id}>{t.name}{t.doc ? ` (${t.doc})` : ''}</option>)}
              </select>
            </div>
          )}
          <div className="field shrink"><button type="button" onClick={() => run()} disabled={busy}>{busy ? 'Generando…' : 'Generar'}</button></div>
          <div className="field shrink"><button type="button" className="ghost" onClick={exportAll} disabled={busy}>Estados financieros en un Excel</button></div>
        </div>
      </section>
      {error && <div className="alert bad">{error}</div>}
      {report && <ReportView report={report} business={biz} />}
    </>
  );
}

export default function InformesPage() {
  return <Suspense fallback={<p className="muted">Cargando…</p>}><Informes /></Suspense>;
}
