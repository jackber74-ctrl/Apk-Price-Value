'use client';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, list } from '@/lib/client';
import DocTrail from '@/components/DocTrail';
import Attachments from '@/components/Attachments';
import { money } from '@/lib/format';
import { AUTO_SOURCES, ENTRY_TYPES, MANUAL_TYPES, round2, type Account } from '@/lib/acc/core';
import { downloadXlsx, printPdf } from '@/lib/acc/download';
import { parseAmount } from '@/lib/acc/io';
import type { EntryDetail, EntryRow } from '@/lib/acc/server';

type Opt = { id: number; name: string; code?: string; doc?: string };
type DraftLine = { key: string; account_code: string; third_id: string; cost_center_id: string; description: string; debit: string; credit: string };
type Draft = { id: number | null; type: string; entry_date: string; description: string; third_id: string; lines: DraftLine[] };

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const k = () => Math.random().toString(36).slice(2, 9);
const num = (s: string) => Math.abs(parseAmount(s));
const blankLine = (): DraftLine => ({ key: k(), account_code: '', third_id: '', cost_center_id: '', description: '', debit: '', credit: '' });

/** Plantillas para que registrar lo común sea rápido. */
const TEMPLATES: Record<string, { label: string; lines: [string, 'D' | 'C'][] }> = {
  CE: { label: 'Gasto pagado', lines: [['519595', 'D'], ['110505', 'C']] },
  CI: { label: 'Ingreso recibido', lines: [['110505', 'D'], ['429505', 'C']] },
  FC: { label: 'Compra a crédito', lines: [['143505', 'D'], ['240810', 'D'], ['220505', 'C']] },
  AP: { label: 'Saldos iniciales', lines: [['110505', 'D'], ['111005', 'D'], ['313005', 'C']] },
  CC: { label: 'Ajuste', lines: [['', 'D'], ['', 'C']] },
};
const newDraft = (type = 'CC'): Draft => ({
  id: null, type, entry_date: today(), description: type === 'AP' ? 'Saldos iniciales' : '', third_id: '',
  lines: (TEMPLATES[type] ?? TEMPLATES.CC).lines.map(([code]) => ({ ...blankLine(), account_code: code })),
});

function Comprobantes() {
  const sp = useSearchParams();
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [accounts, setAccounts] = useState<(Account & { id: number })[]>([]);
  const [thirds, setThirds] = useState<Opt[]>([]);
  const [centers, setCenters] = useState<Opt[]>([]);
  const [filters, setFilters] = useState({ desde: `${today().slice(0, 4)}-01-01`, hasta: '', tipo: '', q: '' });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [view, setView] = useState<EntryDetail | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const q = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
    try {
      setRows((await api<{ rows: EntryRow[] }>(`/api/contabilidad/asientos?${q}`)).rows);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    api<{ rows: (Account & { id: number })[] }>('/api/contabilidad/cuentas').then((d) => setAccounts(d.rows)).catch((e) => setError(e.message));
    list<Opt>('acc_thirds').then(setThirds).catch(() => {});
    list<Opt>('acc_cost_centers').then(setCenters).catch(() => {});
    const nuevo = sp.get('nuevo');
    if (nuevo && ENTRY_TYPES[nuevo]) setDraft(newDraft(nuevo));
    const openId = Number(sp.get('id'));
    if (openId > 0) open(openId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [filters.desde, filters.hasta, filters.tipo]);

  const postable = useMemo(() => accounts.filter((a) => a.postable && a.active), [accounts]);
  const byCode = useMemo(() => new Map(accounts.map((a) => [a.code, a])), [accounts]);
  const totals = useMemo(() => {
    const d = round2((draft?.lines ?? []).reduce((a, l) => a + num(l.debit), 0));
    const c = round2((draft?.lines ?? []).reduce((a, l) => a + num(l.credit), 0));
    return { d, c, diff: round2(d - c) };
  }, [draft]);

  const setLine = (key: string, patch: Partial<DraftLine>) =>
    setDraft((dr) => (dr ? { ...dr, lines: dr.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) } : dr));

  /** Pone la diferencia en la última línea vacía para cuadrar con un clic. */
  function balance() {
    if (!draft || !totals.diff) return;
    const d = String(Math.abs(totals.diff));
    const patch = totals.diff > 0 ? { credit: d, debit: '' } : { debit: d, credit: '' };
    const empty = [...draft.lines].reverse().find((l) => !num(l.debit) && !num(l.credit));
    if (empty) setLine(empty.key, patch);
    else setDraft({ ...draft, lines: [...draft.lines, { ...blankLine(), ...patch }] });
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError('');
    const body = {
      type: draft.type, entry_date: draft.entry_date, description: draft.description, third_id: draft.third_id || null,
      lines: draft.lines.map((l) => ({
        account_code: l.account_code.split(' ')[0], third_id: l.third_id || draft.third_id || null, cost_center_id: l.cost_center_id || null,
        description: l.description || draft.description, debit: num(l.debit), credit: num(l.credit),
      })).filter((l) => l.account_code || l.debit || l.credit),
    };
    try {
      const { row } = draft.id
        ? await api<{ row: EntryDetail }>(`/api/contabilidad/asientos/${draft.id}`, { method: 'PUT', body })
        : await api<{ row: EntryDetail }>('/api/contabilidad/asientos', { method: 'POST', body });
      setMsg(`Comprobante ${row.number} guardado.`);
      setDraft(null);
      setView(row);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function open(id: number) {
    setDraft(null);
    try {
      setView((await api<{ row: EntryDetail }>(`/api/contabilidad/asientos/${id}`)).row);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function edit(e: EntryDetail) {
    setView(null);
    setDraft({
      id: e.id, type: e.type, entry_date: e.entry_date, description: e.description, third_id: e.third_id ? String(e.third_id) : '',
      lines: e.lines.map((l) => ({
        key: k(), account_code: l.account_code, third_id: l.third_id ? String(l.third_id) : '', cost_center_id: l.cost_center_id ? String(l.cost_center_id) : '',
        description: l.description, debit: l.debit ? String(l.debit) : '', credit: l.credit ? String(l.credit) : '',
      })),
    });
  }
  async function annul(e: EntryDetail) {
    if (!window.confirm(`¿Anular ${e.number}? Queda el número pero sin efecto en los informes.`)) return;
    try {
      setView((await api<{ row: EntryDetail }>(`/api/contabilidad/asientos/${e.id}`, { method: 'DELETE' })).row);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  function copy(e: EntryDetail) {
    edit(e);
    setDraft((d) => (d ? { ...d, id: null, type: ['FV', 'RC', 'NC'].includes(d.type) ? 'CC' : d.type, entry_date: today() } : d));
  }
  function exportList() {
    downloadXlsx('Comprobantes', [{
      name: 'Comprobantes',
      headers: ['Número', 'Fecha', 'Tipo', 'Descripción', 'Tercero', 'Origen', 'Total', 'Estado'],
      rows: rows.map((r) => [r.number, r.entry_date, ENTRY_TYPES[r.type] ?? r.type, r.description, r.third_name ?? '', r.source, Number(r.total), r.status]),
    }]);
  }

  const auto = (e: EntryRow) => AUTO_SOURCES.includes(e.source);

  return (
    <>
      <div className="page-head no-print">
        <h1>Comprobantes</h1>
        <p className="muted">Cada movimiento con partida doble: lo que entra a una cuenta sale de otra. Las facturas de venta y sus pagos aparecen solos.</p>
      </div>
      {msg && <div className="alert no-print">{msg}</div>}
      {error && <div className="alert bad no-print">{error}</div>}

      {!draft && !view && (
        <div className="row no-print" style={{ marginBottom: 12 }}>
          {MANUAL_TYPES.map((t) => (
            <button key={t} type="button" className={t === 'CE' ? 'shrink' : 'ghost shrink'} onClick={() => { setMsg(''); setDraft(newDraft(t)); }}>
              + {TEMPLATES[t]?.label ?? ENTRY_TYPES[t]}
            </button>
          ))}
        </div>
      )}

      {draft && (
        <section className="card no-print">
          <h2>{draft.id ? 'Editar comprobante' : `Nuevo: ${ENTRY_TYPES[draft.type]}`}</h2>
          <div className="row">
            <div className="field">
              <label htmlFor="ty">Tipo</label>
              <select id="ty" value={draft.type} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                {MANUAL_TYPES.map((t) => <option key={t} value={t}>{t} · {ENTRY_TYPES[t]}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="fe">Fecha</label><input id="fe" type="date" value={draft.entry_date} onChange={(e) => setDraft({ ...draft, entry_date: e.target.value })} /></div>
            <div className="field">
              <label htmlFor="te">Tercero (opcional)</label>
              <select id="te" value={draft.third_id} onChange={(e) => setDraft({ ...draft, third_id: e.target.value })}>
                <option value="">—</option>
                {thirds.map((t) => <option key={t.id} value={t.id}>{t.name}{t.doc ? ` (${t.doc})` : ''}</option>)}
              </select>
            </div>
          </div>
          <div className="field"><label htmlFor="de">Descripción</label><input id="de" value={draft.description} placeholder="Ej.: Pago arriendo diciembre" onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></div>
          <datalist id="acc-list">{postable.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
          <div className="table-wrap">
            <table className="acc-lines">
              <thead>
                <tr><th>Cuenta</th><th>Nombre</th><th>Tercero</th>{centers.length > 0 && <th>Centro de costo</th>}<th>Detalle</th><th className="num">Débito</th><th className="num">Crédito</th><th /></tr>
              </thead>
              <tbody>
                {draft.lines.map((l) => {
                  const a = byCode.get(l.account_code.split(' ')[0]);
                  return (
                    <tr key={l.key}>
                      <td><input aria-label="Cuenta" list="acc-list" value={l.account_code} style={{ width: 110 }} onChange={(e) => setLine(l.key, { account_code: e.target.value.replace(/\D/g, '') })} /></td>
                      <td className="small" style={{ minWidth: 160, whiteSpace: 'normal' }}>{a ? a.name : <span className="muted">{l.account_code ? 'No existe' : 'Escribe o elige'}</span>}{a?.needs_third && <span className="badge warn" style={{ marginLeft: 4 }}>pide tercero</span>}</td>
                      <td>
                        <select aria-label="Tercero" value={l.third_id} onChange={(e) => setLine(l.key, { third_id: e.target.value })}>
                          <option value="">{draft.third_id ? 'El del comprobante' : '—'}</option>
                          {thirds.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </td>
                      {centers.length > 0 && (
                        <td>
                          <select aria-label="Centro de costo" value={l.cost_center_id} onChange={(e) => setLine(l.key, { cost_center_id: e.target.value })}>
                            <option value="">—</option>
                            {centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </select>
                        </td>
                      )}
                      <td><input aria-label="Detalle" value={l.description} placeholder={draft.description} onChange={(e) => setLine(l.key, { description: e.target.value })} /></td>
                      <td className="num"><input aria-label="Débito" inputMode="decimal" style={{ width: 120, textAlign: 'right' }} value={l.debit} onChange={(e) => setLine(l.key, { debit: e.target.value, credit: e.target.value ? '' : l.credit })} /></td>
                      <td className="num"><input aria-label="Crédito" inputMode="decimal" style={{ width: 120, textAlign: 'right' }} value={l.credit} onChange={(e) => setLine(l.key, { credit: e.target.value, debit: e.target.value ? '' : l.debit })} /></td>
                      <td><button type="button" className="danger" aria-label="Quitar línea" onClick={() => setDraft({ ...draft, lines: draft.lines.filter((x) => x.key !== l.key) })}>✕</button></td>
                    </tr>
                  );
                })}
                <tr>
                  <td colSpan={centers.length > 0 ? 5 : 4} className="num"><strong>Totales</strong></td>
                  <td className="num"><strong>{money(totals.d)}</strong></td>
                  <td className="num"><strong>{money(totals.c)}</strong></td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="ghost shrink" onClick={() => setDraft({ ...draft, lines: [...draft.lines, blankLine()] })}>+ Línea</button>
            {totals.diff !== 0 && <button type="button" className="ghost shrink" onClick={balance}>Cuadrar diferencia</button>}
            <span className={`shrink ${totals.diff === 0 && totals.d > 0 ? 'diff-ok' : 'diff-bad'}`}>
              {totals.diff === 0 && totals.d > 0 ? '✓ Cuadra' : `Diferencia: ${money(totals.diff)}`}
            </span>
            <span />
            <button type="button" className="ghost shrink" onClick={() => setDraft(null)}>Cancelar</button>
            <button type="button" className="shrink" disabled={busy || totals.diff !== 0 || totals.d === 0} onClick={save}>{busy ? 'Guardando…' : 'Guardar comprobante'}</button>
          </div>
        </section>
      )}

      {view && (
        <section className="card acc-report">
          <div className="row no-print" style={{ marginBottom: 10 }}>
            <button type="button" className="ghost shrink" onClick={() => setView(null)}>← Volver</button>
            <button type="button" className="ghost shrink" onClick={() => printPdf(`Comprobante ${view.number}`)}>Imprimir / PDF</button>
            <button type="button" className="ghost shrink" onClick={() => copy(view)}>Duplicar</button>
            {!auto(view) && view.status !== 'Anulado' && <button type="button" className="ghost shrink" onClick={() => edit(view)}>Editar</button>}
            {!auto(view) && view.status !== 'Anulado' && <button type="button" className="danger shrink" onClick={() => annul(view)}>Anular</button>}
          </div>
          <h2 style={{ marginBottom: 4 }}>{ENTRY_TYPES[view.type] ?? view.type} {view.number} {view.status === 'Anulado' && <span className="badge bad">Anulado</span>}</h2>
          <p className="muted small">
            Fecha {view.entry_date}{view.third_name ? ` · Tercero: ${view.third_name}` : ''}{auto(view) ? ' · Creado automáticamente por la app' : ''}
          </p>
          {view.description && <p>{view.description}</p>}
          <DocTrail key={view.id} tipo="comprobante" id={view.id} current={view.number} />
          <Attachments key={`a${view.id}`} tipo="comprobante" id={view.id} />
          <div className="table-wrap">
            <table className="acc-table">
              <thead><tr><th>Cuenta</th><th>Nombre</th><th>Tercero</th><th>Centro</th><th>Detalle</th><th className="num">Débito</th><th className="num">Crédito</th></tr></thead>
              <tbody>
                {view.lines.map((l) => (
                  <tr key={l.id}>
                    <td>{l.account_code}</td><td>{l.account_name}</td><td>{l.third_name}</td><td>{l.cost_center_name}</td><td>{l.description}</td>
                    <td className="num">{l.debit ? money(Number(l.debit)) : ''}</td><td className="num">{l.credit ? money(Number(l.credit)) : ''}</td>
                  </tr>
                ))}
                <tr className="strong"><td colSpan={5} className="num">Sumas iguales</td><td className="num">{money(Number(view.total))}</td><td className="num">{money(Number(view.total))}</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!draft && !view && (
        <>
          <section className="card tight">
            <div className="row">
              <div className="field"><label htmlFor="fd">Desde</label><input id="fd" type="date" value={filters.desde} onChange={(e) => setFilters({ ...filters, desde: e.target.value })} /></div>
              <div className="field"><label htmlFor="fh">Hasta</label><input id="fh" type="date" value={filters.hasta} onChange={(e) => setFilters({ ...filters, hasta: e.target.value })} /></div>
              <div className="field">
                <label htmlFor="ft">Tipo</label>
                <select id="ft" value={filters.tipo} onChange={(e) => setFilters({ ...filters, tipo: e.target.value })}>
                  <option value="">Todos</option>
                  {Object.entries(ENTRY_TYPES).map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fq">Buscar</label>
                <input id="fq" placeholder="Descripción, tercero, cuenta, número" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && load()} />
              </div>
              <div className="field shrink"><button type="button" className="ghost" onClick={load}>Buscar</button></div>
              <div className="field shrink"><button type="button" className="ghost" onClick={exportList}>Exportar a Excel</button></div>
            </div>
          </section>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Número</th><th>Fecha</th><th>Descripción</th><th>Tercero</th><th className="num">Total</th><th>Estado</th></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={6} className="muted">No hay comprobantes en este periodo.</td></tr>}
                {rows.map((r) => (
                  <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => open(r.id)}>
                    <td><a href="#" onClick={(e) => e.preventDefault()}>{r.number}</a>{auto(r) && <span className="badge" style={{ marginLeft: 6 }} title="Automático">auto</span>}</td>
                    <td>{r.entry_date}</td>
                    <td style={{ whiteSpace: 'normal' }}>{r.description}</td>
                    <td>{r.third_name}</td>
                    <td className="num">{money(Number(r.total))}</td>
                    <td>{r.status === 'Anulado' ? <span className="badge bad">Anulado</span> : <span className="badge">OK</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export default function ComprobantesPage() {
  return <Suspense fallback={<p className="muted">Cargando…</p>}><Comprobantes /></Suspense>;
}
