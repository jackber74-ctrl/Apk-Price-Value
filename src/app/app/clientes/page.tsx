'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import PlanGate from '@/components/PlanGate';
import { api, create, downloadCsv, list, remove, update } from '@/lib/client';
import { money } from '@/lib/format';
import type { CustomerStats } from '@/lib/customers-server';
import { mailLink, statementText, waLink } from '@/lib/collect';

type Customer = {
  id: number; name: string; doc_type: string; doc: string; person_type: string; iva_responsable: boolean;
  phone: string; email: string; address: string; city: string; notes: string;
};
type History = {
  estimates: { id: number; number: string; title: string; status: string; issue_date: string; total: number }[];
  invoices: { id: number; number: string; status: string; issue_date: string; due_date: string; total: number; paid: number }[];
};

const DOC_TYPES = ['CC', 'NIT', 'CE', 'PP', 'TI', 'PEP'];
const blank = (): Omit<Customer, 'id'> => ({ name: '', doc_type: 'CC', doc: '', person_type: 'natural', iva_responsable: false, phone: '', email: '', address: '', city: '', notes: '' });
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const noStats = (id: number): CustomerStats => ({ id, cotizaciones: 0, cotizado_abierto: 0, facturas: 0, facturado: 0, saldo: 0, vencido: 0, ultima: null });

function Clientes() {
  const [rows, setRows] = useState<Customer[]>([]);
  const [stats, setStats] = useState<Map<number, CustomerStats>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [q, setQ] = useState('');
  const [only, setOnly] = useState<'todos' | 'deben'>('todos');
  const [edit, setEdit] = useState<(Omit<Customer, 'id'> & { id?: number }) | null>(null);
  const [hist, setHist] = useState<History | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [biz, setBiz] = useState<{ name: string; biz_pay_info: string } | null>(null);

  const loadStats = () => api<{ rows: CustomerStats[] }>('/api/clientes').then((d) => setStats(new Map(d.rows.map((r) => [r.id, r])))).catch(() => {});
  useEffect(() => {
    api<{ profile: { name: string; biz_pay_info: string } }>('/api/account/profile').then((d) => setBiz(d.profile)).catch(() => {});
    Promise.all([list<Customer>('customers'), loadStats()])
      .then(([c]) => {
        setRows(c);
        const id = Number(new URLSearchParams(window.location.search).get('id'));
        const found = c.find((x) => x.id === id);
        if (found) open(found);
        else if (new URLSearchParams(window.location.search).get('nuevo')) setEdit(blank());
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function open(c: Customer) {
    setEdit({ ...blank(), ...c });
    setHist(null);
    setMsg('');
    setError('');
    api<History>(`/api/clientes/${c.id}`).then(setHist).catch(() => {});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function save() {
    if (!edit) return;
    if (!edit.name.trim()) return setError('Escribe el nombre del cliente.');
    setBusy(true); setError('');
    try {
      const { id, ...body } = edit;
      const row = id ? await update<Customer>('customers', id, body) : await create<Customer>('customers', body);
      setRows((p) => (id ? p.map((x) => (x.id === id ? row : x)) : [...p, row]).sort((a, b) => a.name.localeCompare(b.name)));
      setEdit({ ...blank(), ...row });
      if (!id) { setHist({ estimates: [], invoices: [] }); loadStats(); }
      setMsg(id ? 'Cambios guardados. Se ven también en el cotizador, la facturación y la contabilidad.' : 'Cliente guardado.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function del(c: { id?: number; name: string }) {
    if (!c.id) return;
    const s = stats.get(c.id);
    const extra = s && (s.facturas || s.cotizaciones) ? ` Sus ${s.cotizaciones} cotización(es) y ${s.facturas} factura(s) se conservan, pero quedan sin cliente vinculado.` : '';
    if (!window.confirm(`¿Eliminar a ${c.name} de tus clientes?${extra}`)) return;
    try {
      await remove('customers', c.id);
      setRows((p) => p.filter((x) => x.id !== c.id));
      setEdit(null);
      setMsg(`${c.name} eliminado.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((c) => (only === 'todos' || (stats.get(c.id)?.saldo ?? 0) > 0)
      && (!t || `${c.name} ${c.doc} ${c.phone} ${c.email} ${c.city}`.toLowerCase().includes(t)));
  }, [rows, stats, q, only]);
  const totalSaldo = rows.reduce((a, c) => a + (stats.get(c.id)?.saldo ?? 0), 0);
  const totalVencido = rows.reduce((a, c) => a + (stats.get(c.id)?.vencido ?? 0), 0);
  const deudores = rows.filter((c) => (stats.get(c.id)?.saldo ?? 0) > 0).length;

  function exportCsv() {
    downloadCsv('clientes.csv',
      ['Nombre', 'Tipo doc.', 'Documento', 'Persona', 'Responsable de IVA', 'Teléfono', 'Correo', 'Dirección', 'Ciudad', 'Notas', 'Cotizaciones', 'Facturas', 'Facturado', 'Saldo', 'Vencido'],
      rows.map((c) => {
        const s = stats.get(c.id) ?? noStats(c.id);
        return [c.name, c.doc_type, c.doc, c.person_type === 'juridica' ? 'Jurídica' : 'Natural', c.iva_responsable ? 'Sí' : 'No', c.phone, c.email, c.address, c.city, c.notes, s.cotizaciones, s.facturas, s.facturado, s.saldo, s.vencido];
      }));
  }

  if (!loaded) return <p className="muted">Cargando…</p>;
  const set = (p: Partial<Customer>) => setEdit((e) => (e ? { ...e, ...p } : e));
  const st = edit?.id ? stats.get(edit.id) : undefined;

  return (
    <>
      <div className="page-head">
        <h1>Clientes</h1>
        <p className="muted">Guarda y edita tus clientes una sola vez: los usas en el cotizador y en la facturación, y en la ficha ves sus cotizaciones, sus facturas y lo que te deben.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}

      {edit && (
        <section className="card">
          <h2>{edit.id ? edit.name || 'Cliente' : 'Nuevo cliente'}</h2>
          <div className="row">
            <div className="field"><label htmlFor="n">Nombre o razón social *</label><input id="n" value={edit.name} onChange={(e) => set({ name: e.target.value })} /></div>
            <div className="field shrink"><label htmlFor="dt">Tipo doc.</label>
              <select id="dt" value={edit.doc_type} onChange={(e) => set({ doc_type: e.target.value })}>{DOC_TYPES.map((d) => <option key={d}>{d}</option>)}</select>
            </div>
            <div className="field"><label htmlFor="d">NIT / CC</label><input id="d" value={edit.doc} onChange={(e) => set({ doc: e.target.value })} /></div>
          </div>
          <div className="row">
            <div className="field"><label htmlFor="p">Teléfono</label><input id="p" inputMode="tel" value={edit.phone} onChange={(e) => set({ phone: e.target.value })} /></div>
            <div className="field"><label htmlFor="m">Correo</label><input id="m" type="email" value={edit.email} onChange={(e) => set({ email: e.target.value })} /></div>
          </div>
          <div className="row">
            <div className="field"><label htmlFor="a">Dirección</label><input id="a" value={edit.address} onChange={(e) => set({ address: e.target.value })} /></div>
            <div className="field"><label htmlFor="c">Ciudad</label><input id="c" value={edit.city} onChange={(e) => set({ city: e.target.value })} /></div>
          </div>
          <div className="row">
            <div className="field shrink"><label htmlFor="pt">Tipo de persona</label>
              <select id="pt" value={edit.person_type} onChange={(e) => set({ person_type: e.target.value })}>
                <option value="natural">Persona natural</option><option value="juridica">Empresa (persona jurídica)</option>
              </select>
            </div>
            <div className="field shrink"><label>&nbsp;</label>
              <label className="consent" style={{ margin: 0 }}><input type="checkbox" checked={edit.iva_responsable} onChange={(e) => set({ iva_responsable: e.target.checked })} /> Responsable de IVA</label>
            </div>
          </div>
          <div className="field"><label htmlFor="no">Notas</label><textarea id="no" rows={2} value={edit.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Gustos, fechas especiales, cómo prefiere pagar…" /></div>
          <div className="row">
            <button type="button" className="shrink" disabled={busy} onClick={save}>{edit.id ? 'Guardar cambios' : 'Guardar cliente'}</button>
            {edit.id && <Link className="btn ghost shrink" href={`/app/cotizador?cliente=${edit.id}`}>Nueva cotización</Link>}
            {edit.id && <Link className="btn ghost shrink" href={`/app/facturacion?cliente=${edit.id}`}>Facturarle</Link>}
            <button type="button" className="ghost shrink" onClick={() => { setEdit(null); setHist(null); }}>Cerrar</button>
            {edit.id && <button type="button" className="danger shrink" onClick={() => del(edit)}>Eliminar</button>}
          </div>

          {edit.id && st && (
            <div className="kpis" style={{ marginTop: 14 }}>
              <div className="kpi"><div className="label">Facturado</div><div className="value">{money(st.facturado)}</div><div className="small muted">{st.facturas} factura(s)</div></div>
              <div className="kpi"><div className="label">Te debe</div><div className={`value ${st.vencido > 0 ? 'neg' : ''}`}>{money(st.saldo)}</div>{st.vencido > 0 && <div className="small warn-text">Vencido {money(st.vencido)}</div>}</div>
              <div className="kpi"><div className="label">Cotizaciones abiertas</div><div className="value">{money(st.cotizado_abierto)}</div><div className="small muted">{st.cotizaciones} en total</div></div>
            </div>
          )}
          {edit.id && hist && st && st.saldo > 0 && (() => {
            const text = statementText({ customer: edit.name, business: biz?.name ?? '', payInfo: biz?.biz_pay_info, today: today(),
              invoices: hist.invoices.filter((i) => i.status === 'Emitida') });
            return (
              <div className="row" style={{ marginBottom: 10 }}>
                <a className="btn shrink" target="_blank" rel="noopener noreferrer" href={waLink(edit.phone, text)}>Enviar estado de cuenta por WhatsApp</a>
                {edit.email && <a className="btn ghost shrink" href={mailLink(edit.email, 'Estado de cuenta', text)}>Por correo</a>}
                <button type="button" className="ghost shrink" onClick={() => { navigator.clipboard?.writeText(text); setMsg('Estado de cuenta copiado. Pégalo donde quieras.'); }}>Copiar</button>
              </div>
            );
          })()}
          {edit.id && hist && (
            <div className="grid2">
              <div>
                <h3>Facturas</h3>
                {hist.invoices.length === 0 && <p className="muted small">Sin facturas.</p>}
                {hist.invoices.map((i) => {
                  const due = i.status === 'Emitida' && i.due_date < today();
                  return (
                    <div className="check-row" key={i.id}>
                      <Link className="grow" href={`/app/facturacion?id=${i.id}`}><strong>{i.number}</strong> <span className="muted small">· {i.issue_date}</span></Link>
                      <span className={`badge ${i.status === 'Anulada' || due ? 'bad' : i.status === 'Pagada' ? '' : 'warn'}`}>{due ? 'Vencida' : i.status}</span>
                      <span className="num">{money(i.total)}{i.status === 'Emitida' && i.paid > 0 ? <span className="muted small"> (debe {money(i.total - i.paid)})</span> : null}</span>
                    </div>
                  );
                })}
              </div>
              <div>
                <h3>Cotizaciones</h3>
                {hist.estimates.length === 0 && <p className="muted small">Sin cotizaciones.</p>}
                {hist.estimates.map((e) => (
                  <div className="check-row" key={e.id}>
                    <Link className="grow" href={`/app/cotizador?id=${e.id}`}><strong>{e.number}</strong> {e.title && <span className="muted small">· {e.title}</span>}</Link>
                    <span className={`badge ${e.status === 'Rechazada' ? 'bad' : e.status === 'Aprobada' || e.status === 'Facturada' ? '' : 'warn'}`}>{e.status}</span>
                    <span className="num">{money(e.total)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <div className="kpis">
        <div className="kpi"><div className="label">Clientes</div><div className="value">{rows.length}</div></div>
        <div className="kpi"><div className="label">Te deben</div><div className="value">{money(totalSaldo)}</div><div className="small muted">{deudores} cliente(s)</div></div>
        <div className="kpi"><div className="label">Vencido</div><div className={`value ${totalVencido > 0 ? 'neg' : ''}`}>{money(totalVencido)}</div></div>
      </div>

      <section className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <input aria-label="Buscar cliente" placeholder="Buscar por nombre, documento, teléfono, correo o ciudad" value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="Mostrar" className="shrink" value={only} onChange={(e) => setOnly(e.target.value as 'todos' | 'deben')}>
            <option value="todos">Todos</option><option value="deben">Solo los que deben</option>
          </select>
          <button type="button" className="shrink" onClick={() => { setEdit(blank()); setHist(null); setMsg(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>+ Nuevo cliente</button>
          <button type="button" className="ghost shrink" onClick={exportCsv} disabled={!rows.length}>Exportar</button>
        </div>
        {rows.length === 0 && <p className="muted small">Aún no tienes clientes. Agrégalos aquí, o se guardan solos cuando emites una factura. También puedes traerlos de Excel en <Link href="/app/contabilidad/importar">Importar</Link>.</p>}
        {rows.length > 0 && shown.length === 0 && <p className="muted small">Ningún cliente coincide con la búsqueda.</p>}
        {shown.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Cliente</th><th>Documento</th><th>Teléfono</th><th className="num">Facturado</th><th className="num">Te debe</th><th></th></tr></thead>
              <tbody>
                {shown.map((c) => {
                  const s = stats.get(c.id) ?? noStats(c.id);
                  return (
                    <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => open(c)}>
                      <td><strong>{c.name}</strong>{c.city && <span className="muted small"> · {c.city}</span>}</td>
                      <td>{c.doc ? `${c.doc_type} ${c.doc}` : '—'}</td>
                      <td>{c.phone || '—'}</td>
                      <td className="num">{money(s.facturado)}</td>
                      <td className={`num ${s.vencido > 0 ? 'neg' : ''}`}>{s.saldo ? money(s.saldo) : '—'}</td>
                      <td><button type="button" className="ghost" onClick={(e) => { e.stopPropagation(); open(c); }}>Editar</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

export default function Page() {
  return (
    <PlanGate feature="save" title="Clientes">
      <Clientes />
    </PlanGate>
  );
}
