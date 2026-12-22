'use client';
import { useEffect, useMemo, useState } from 'react';
import { api, downloadCsv } from '@/lib/client';

type Row = { id: number; who: string; what: string; ref: string; path: string; at: string };

export default function Activity() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [who, setWho] = useState('');
  const [more, setMore] = useState(true);
  const load = (before?: string) => api<{ rows: Row[] }>(`/api/actividad${before ? `?antes=${encodeURIComponent(before)}` : ''}`)
    .then((d) => { setRows((r) => (before ? [...r, ...d.rows] : d.rows)); setMore(d.rows.length === 200); })
    .catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const people = useMemo(() => [...new Set(rows.map((r) => r.who))], [rows]);
  const shown = rows.filter((r) => !who || r.who === who);
  const fmt = (s: string) => new Date(s).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <>
      <div className="page-head">
        <h1>Historial de cambios</h1>
        <p className="muted">Quién hizo qué y cuándo en tu negocio: facturas, compras, comprobantes, cierres, precios y configuración. No se puede borrar.</p>
      </div>
      {error && <div className="alert bad">{error}</div>}
      <section className="card">
        <div className="row">
          <div className="field"><label htmlFor="aw">Persona</label>
            <select id="aw" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Todas</option>{people.map((p) => <option key={p}>{p}</option>)}</select>
          </div>
          <div className="field shrink"><label>&nbsp;</label>
            <button type="button" className="ghost" onClick={() => downloadCsv('historial-de-cambios.csv', ['Fecha', 'Persona', 'Acción', 'Documento'], shown.map((r) => [fmt(r.at), r.who, r.what, r.ref]))}>Exportar</button>
          </div>
        </div>
        {!shown.length && <p className="muted small">Aún no hay cambios registrados.</p>}
        <div className="table-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Persona</th><th>Qué hizo</th><th>N.º</th></tr></thead>
            <tbody>{shown.map((r) => <tr key={r.id}><td className="small">{fmt(r.at)}</td><td>{r.who}</td><td>{r.what}</td><td className="muted small">{r.ref}</td></tr>)}</tbody>
          </table>
        </div>
        {more && rows.length > 0 && <button type="button" className="ghost" onClick={() => load(rows[rows.length - 1].at)}>Ver más</button>}
      </section>
    </>
  );
}
