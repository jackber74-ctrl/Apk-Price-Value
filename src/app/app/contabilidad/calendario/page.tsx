'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api, list, remove, update } from '@/lib/client';
import { money } from '@/lib/format';
import { ENTRY_TYPES, MANUAL_TYPES, round2, type Account } from '@/lib/acc/core';
import { FREQUENCIES } from '@/lib/acc/auto-core';
import { parseAmount } from '@/lib/acc/io';
import { downloadXlsx } from '@/lib/acc/download';
import type { Obligation, Recurring, Reminder } from '@/lib/acc/auto';

type Opt = { id: number; name: string };
type DLine = { key: string; account_code: string; debit: string; credit: string };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const k = () => Math.random().toString(36).slice(2, 9);
const blankRec = () => ({
  id: 0, name: '', type: 'CE', third_id: '', frequency: 'mensual', next_date: today(), end_date: '', auto: true,
  lines: [{ key: k(), account_code: '512010', debit: '', credit: '' }, { key: k(), account_code: '111005', debit: '', credit: '' }] as DLine[],
});
const KIND_LABEL: Record<string, string> = { impuesto: 'Impuesto', pagar: 'Por pagar', cobrar: 'Por cobrar', recurrente: 'Recurrente' };

export default function Calendario() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [thirds, setThirds] = useState<Opt[]>([]);
  const [recs, setRecs] = useState<Recurring[]>([]);
  const [obls, setObls] = useState<Obligation[]>([]);
  const [soon, setSoon] = useState<Reminder[]>([]);
  const [form, setForm] = useState<ReturnType<typeof blankRec> | null>(null);
  const [gen, setGen] = useState({ year: Number(today().slice(0, 4)), iva: 'bimestral', retefuente: false, ica: 'anual', renta: 'natural', due_day: 15 });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const names = useMemo(() => new Map(accounts.map((a) => [a.code, a.name])), [accounts]);
  const loadRecs = () => api<{ rows: Recurring[] }>('/api/contabilidad/recurrentes').then((d) => setRecs(d.rows)).catch((e) => setError(e.message));
  const loadObls = () => api<{ rows: Obligation[]; upcoming: Reminder[] }>(`/api/contabilidad/vencimientos?anio=${gen.year}`).then((d) => { setObls(d.rows); setSoon(d.upcoming); }).catch((e) => setError(e.message));
  useEffect(() => {
    api<{ rows: Account[] }>('/api/contabilidad/cuentas').then((d) => setAccounts(d.rows)).catch(() => {});
    list<Opt>('acc_thirds').then(setThirds).catch(() => {});
    loadRecs();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { loadObls(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [gen.year]);

  const tot = form ? { d: round2(form.lines.reduce((a, l) => a + Math.abs(parseAmount(l.debit)), 0)), c: round2(form.lines.reduce((a, l) => a + Math.abs(parseAmount(l.credit)), 0)) } : { d: 0, c: 0 };
  async function saveRec() {
    if (!form) return;
    setError(''); setMsg('');
    const body = {
      ...form, third_id: form.third_id || null, end_date: form.end_date || null,
      lines: form.lines.map((l) => ({ account_code: l.account_code, debit: Math.abs(parseAmount(l.debit)), credit: Math.abs(parseAmount(l.credit)), third_id: form.third_id || null, description: form.name })),
    };
    try {
      const r = form.id
        ? await api<{ row: Recurring }>(`/api/contabilidad/recurrentes/${form.id}`, { method: 'PUT', body })
        : await api<{ row: Recurring; posted: number }>('/api/contabilidad/recurrentes', { method: 'POST', body });
      setMsg(`Guardado.${'posted' in r && r.posted ? ` Se registraron ${r.posted} comprobante(s) pendientes hasta hoy.` : ''}`);
      setForm(null);
      loadRecs(); loadObls();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function editRec(r: Recurring) {
    setForm({
      id: r.id, name: r.name, type: r.type, third_id: r.third_id ? String(r.third_id) : '', frequency: r.frequency, next_date: r.next_date, end_date: r.end_date ?? '', auto: r.auto,
      lines: r.lines.map((l) => ({ key: k(), account_code: l.account_code, debit: l.debit ? String(l.debit) : '', credit: l.credit ? String(l.credit) : '' })),
    });
  }
  async function generate() {
    setError(''); setMsg('');
    try {
      const r = await api<{ created: number }>('/api/contabilidad/vencimientos', { method: 'POST', body: gen });
      setMsg(`Se agregaron ${r.created} vencimientos para ${gen.year}. Revisa las fechas con el calendario de la DIAN y ajústalas si hace falta.`);
      loadObls();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function patchObl(o: Obligation, p: Partial<Obligation>) {
    try {
      await update('acc_obligations', o.id, p);
      loadObls();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Calendario y recurrentes</h1>
        <p className="muted">Lo que vence (impuestos, pagos, cobros) con su valor calculado, y los movimientos que se repiten para que se registren solos.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}

      <section className="card">
        <h2>Próximos 30 días</h2>
        {soon.length === 0 && <p className="muted">Nada pendiente. 🎉</p>}
        {soon.map((r, i) => (
          <div key={i} className="check-row">
            <span className={`badge ${r.overdue ? 'bad' : r.kind === 'impuesto' ? 'warn' : ''}`}>{r.overdue ? 'Vencido' : KIND_LABEL[r.kind]}</span>
            <span className="grow"><Link href={r.href}>{r.title}</Link></span>
            <span className="muted small">{r.date}</span>
            <strong style={{ minWidth: 110, textAlign: 'right' }}>{r.amount != null ? money(r.amount) : ''}</strong>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Comprobantes recurrentes</h2>
        <p className="muted small">Arriendo, internet, nómina, depreciación, cuotas de crédito… Se registran solos en cada fecha (o solo te recuerdan, si lo prefieres).</p>
        {!form && <button type="button" onClick={() => setForm(blankRec())}>+ Nuevo recurrente</button>}
        {form && (
          <div className="card tight" style={{ marginTop: 10 }}>
            <div className="row">
              <div className="field"><label htmlFor="rn">Nombre</label><input id="rn" value={form.name} placeholder="Arriendo local" onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="field shrink">
                <label htmlFor="rt">Tipo</label>
                <select id="rt" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{MANUAL_TYPES.map((t) => <option key={t} value={t}>{t} · {ENTRY_TYPES[t]}</option>)}</select>
              </div>
              <div className="field shrink">
                <label htmlFor="rf">Frecuencia</label>
                <select id="rf" value={form.frequency} onChange={(e) => setForm({ ...form, frequency: e.target.value })}>{Object.entries(FREQUENCIES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </div>
              <div className="field shrink"><label htmlFor="rd">Próxima fecha</label><input id="rd" type="date" value={form.next_date} onChange={(e) => setForm({ ...form, next_date: e.target.value })} /></div>
              <div className="field shrink"><label htmlFor="re">Hasta (opcional)</label><input id="re" type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></div>
              <div className="field">
                <label htmlFor="rth">Tercero</label>
                <select id="rth" value={form.third_id} onChange={(e) => setForm({ ...form, third_id: e.target.value })}><option value="">—</option>{thirds.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
              </div>
            </div>
            <datalist id="acc-list">{accounts.filter((a) => a.postable && a.active).map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
            <table className="acc-lines">
              <thead><tr><th>Cuenta</th><th>Nombre</th><th className="num">Débito</th><th className="num">Crédito</th><th /></tr></thead>
              <tbody>
                {form.lines.map((l) => (
                  <tr key={l.key}>
                    <td><input aria-label="Cuenta" list="acc-list" style={{ width: 100 }} value={l.account_code} onChange={(e) => setForm({ ...form, lines: form.lines.map((x) => (x.key === l.key ? { ...x, account_code: e.target.value.replace(/\D/g, '') } : x)) })} /></td>
                    <td className="small">{names.get(l.account_code)}</td>
                    <td className="num"><input aria-label="Débito" style={{ width: 120, textAlign: 'right' }} value={l.debit} onChange={(e) => setForm({ ...form, lines: form.lines.map((x) => (x.key === l.key ? { ...x, debit: e.target.value, credit: '' } : x)) })} /></td>
                    <td className="num"><input aria-label="Crédito" style={{ width: 120, textAlign: 'right' }} value={l.credit} onChange={(e) => setForm({ ...form, lines: form.lines.map((x) => (x.key === l.key ? { ...x, credit: e.target.value, debit: '' } : x)) })} /></td>
                    <td><button type="button" className="danger" aria-label="Quitar" onClick={() => setForm({ ...form, lines: form.lines.filter((x) => x.key !== l.key) })}>✕</button></td>
                  </tr>
                ))}
                <tr><td colSpan={2} className="num">Totales</td><td className="num">{money(tot.d)}</td><td className="num">{money(tot.c)}</td><td /></tr>
              </tbody>
            </table>
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="ghost shrink" onClick={() => setForm({ ...form, lines: [...form.lines, { key: k(), account_code: '', debit: '', credit: '' }] })}>+ Línea</button>
              <label className="consent shrink"><input type="checkbox" checked={form.auto} onChange={(e) => setForm({ ...form, auto: e.target.checked })} /> Registrar solo (si no, solo te lo recuerdo)</label>
              <span className={`shrink ${tot.d === tot.c && tot.d > 0 ? 'diff-ok' : 'diff-bad'}`}>{tot.d === tot.c && tot.d > 0 ? '✓ Cuadra' : 'No cuadra'}</span>
              <span />
              <button type="button" className="ghost shrink" onClick={() => setForm(null)}>Cancelar</button>
              <button type="button" className="shrink" disabled={!form.name || tot.d !== tot.c || !tot.d} onClick={saveRec}>Guardar</button>
            </div>
          </div>
        )}
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table>
            <thead><tr><th>Nombre</th><th>Frecuencia</th><th>Próxima</th><th className="num">Valor</th><th>Modo</th><th /></tr></thead>
            <tbody>
              {recs.length === 0 && <tr><td colSpan={6} className="muted">Aún no tienes recurrentes.</td></tr>}
              {recs.map((r) => (
                <tr key={r.id} style={{ opacity: r.active ? 1 : 0.5 }}>
                  <td>{r.name}</td><td>{FREQUENCIES[r.frequency]}</td><td>{r.active ? r.next_date : 'Terminado'}</td>
                  <td className="num">{money(r.lines.reduce((a, l) => a + Number(l.debit), 0))}</td>
                  <td>{r.auto ? <span className="badge">Automático</span> : <span className="badge warn">Recordatorio</span>}</td>
                  <td>
                    {!r.auto && r.active && <button type="button" className="ghost" onClick={async () => { await api(`/api/contabilidad/recurrentes/${r.id}`, { method: 'POST' }).catch((e) => setError(e.message)); loadRecs(); loadObls(); }}>Registrar ya</button>}
                    <button type="button" className="ghost" onClick={() => editRec(r)}>Editar</button>
                    <button type="button" className="danger" onClick={async () => { if (window.confirm('¿Borrar este recurrente? Lo ya registrado se conserva.')) { await api(`/api/contabilidad/recurrentes/${r.id}`, { method: 'DELETE' }); loadRecs(); } }}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>Calendario tributario</h2>
        <div className="row">
          <div className="field shrink" style={{ width: 100 }}><label htmlFor="gy">Año</label><input id="gy" inputMode="numeric" value={gen.year} onChange={(e) => setGen({ ...gen, year: Number(e.target.value.replace(/\D/g, '')) || gen.year })} /></div>
          <div className="field">
            <label htmlFor="gi">IVA</label>
            <select id="gi" value={gen.iva} onChange={(e) => setGen({ ...gen, iva: e.target.value })}><option value="bimestral">Bimestral</option><option value="cuatrimestral">Cuatrimestral</option><option value="no">No soy responsable</option></select>
          </div>
          <div className="field">
            <label htmlFor="gc">ICA</label>
            <select id="gc" value={gen.ica} onChange={(e) => setGen({ ...gen, ica: e.target.value })}><option value="anual">Anual</option><option value="bimestral">Bimestral</option><option value="no">No aplica</option></select>
          </div>
          <div className="field">
            <label htmlFor="gr">Renta</label>
            <select id="gr" value={gen.renta} onChange={(e) => setGen({ ...gen, renta: e.target.value })}><option value="natural">Persona natural</option><option value="juridica">Persona jurídica</option><option value="no">No declaro</option></select>
          </div>
          <label className="consent shrink"><input type="checkbox" checked={gen.retefuente} onChange={(e) => setGen({ ...gen, retefuente: e.target.checked })} /> Declaro retención en la fuente</label>
          <div className="field shrink" style={{ width: 150 }}><label htmlFor="gd">Día de vencimiento habitual</label><input id="gd" inputMode="numeric" value={gen.due_day} onChange={(e) => setGen({ ...gen, due_day: Number(e.target.value.replace(/\D/g, '')) || 15 })} /></div>
          <div className="field shrink"><button type="button" onClick={generate}>Generar vencimientos</button></div>
        </div>
        <p className="muted small">El día depende del último dígito de tu NIT: búscalo en el <a href="https://www.dian.gov.co/Contribuyentes-Plus/Paginas/Calendario-de-obligaciones.aspx" target="_blank" rel="noreferrer">calendario de la DIAN</a>. Puedes cambiar cada fecha abajo.</p>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Obligación</th><th>Vence</th><th className="num">Valor calculado</th><th>Hecho</th><th /></tr></thead>
            <tbody>
              {obls.length === 0 && <tr><td colSpan={5} className="muted">Sin vencimientos. Usa «Generar vencimientos».</td></tr>}
              {obls.map((o) => (
                <tr key={o.id} style={{ opacity: o.done ? 0.55 : 1 }}>
                  <td style={{ whiteSpace: 'normal' }}>{o.name}</td>
                  <td><input type="date" aria-label="Vence" defaultValue={o.due_date} onBlur={(e) => e.target.value !== o.due_date && patchObl(o, { due_date: e.target.value })} className={!o.done && o.due_date < today() ? 'neg' : ''} /></td>
                  <td className="num" title={o.amount_label}>{o.amount != null ? <>{money(o.amount)}<div className="muted small">{o.amount_label}</div></> : ''}</td>
                  <td><input type="checkbox" aria-label="Hecho" checked={o.done} onChange={(e) => patchObl(o, { done: e.target.checked })} /></td>
                  <td><button type="button" className="danger" aria-label="Borrar" onClick={async () => { await remove('acc_obligations', o.id); loadObls(); }}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <button type="button" className="ghost shrink" onClick={async () => {
            const name = window.prompt('¿Qué vence? (ej.: Pago seguridad social, Renovación Cámara de Comercio)');
            if (!name) return;
            const date = window.prompt('Fecha (AAAA-MM-DD)', today());
            if (!date) return;
            await api('/api/data/acc_obligations', { method: 'POST', body: { name, kind: 'otro', due_date: date } }).catch((e) => setError(e.message));
            loadObls();
          }}>+ Agregar otro vencimiento</button>
          <button type="button" className="ghost shrink" onClick={() => downloadXlsx(`Calendario ${gen.year}`, [{ name: 'Vencimientos', headers: ['Obligación', 'Vence', 'Valor calculado', 'Base del cálculo', 'Hecho'], rows: obls.map((o) => [o.name, o.due_date, o.amount ?? null, o.amount_label ?? '', o.done ? 'Sí' : 'No']) }])}>Exportar a Excel</button>
        </div>
      </section>
    </>
  );
}
