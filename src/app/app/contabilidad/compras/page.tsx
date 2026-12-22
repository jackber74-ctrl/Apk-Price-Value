'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { api, list } from '@/lib/client';
import { money } from '@/lib/format';
import type { Account } from '@/lib/acc/core';
import { parseAmount } from '@/lib/acc/io';
import { downloadXlsx } from '@/lib/acc/download';
import DocTrail from '@/components/DocTrail';
import Attachments from '@/components/Attachments';
import type { Purchase } from '@/lib/acc/purchases';
import { PERSON_TYPES, WH_CONCEPTS, agingBucket, purchaseTotals, suggestConcept, type PersonType, type TaxSettings } from '@/lib/acc/tax';

type Third = { id: number; name: string; doc: string; kind: string; person_type: PersonType };
type Line = { key: string; account: string; description: string; base: string; iva_pct: string; concept: string; item_id: string; qty: string };
type InvItem = { id: number; name: string; unit: string; inv_account: string; active: boolean };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const k = () => Math.random().toString(36).slice(2, 9);
const blankLine = (): Line => ({ key: k(), account: '', description: '', base: '', iva_pct: '0', concept: '', item_id: '', qty: '' });
const blankForm = () => ({ third_id: '', number: '', doc_date: today(), credit_days: '30', pay_now: false, pay_account: '110505', notes: '', retefuente: false, reteiva: false, reteica: false });

export default function Compras() {
  const [rows, setRows] = useState<Purchase[]>([]);
  const [thirds, setThirds] = useState<Third[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [tax, setTax] = useState<TaxSettings | null>(null);
  const [form, setForm] = useState(blankForm());
  const [lines, setLines] = useState<Line[]>([blankLine()]);
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'pendientes' | 'todas'>('pendientes');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<InvItem[]>([]);
  const [trailId, setTrailId] = useState<number | null>(null);
  const [replaces, setReplaces] = useState<Purchase | null>(null);
  const [why, setWhy] = useState<Record<string, string>>({});

  /** Al escribir el detalle de un gasto sin cuenta, la app propone la cuenta (lo que ya usaste o las palabras conocidas). */
  async function suggest(l: Line) {
    if (l.account || l.item_id || l.description.trim().length < 3) return;
    const r = await api<{ code: string | null; name?: string; why?: string }>(`/api/contabilidad/sugerir-cuenta?texto=${encodeURIComponent(l.description)}&tercero=${form.third_id}`).catch(() => null);
    if (!r?.code) return;
    setLines((ls) => ls.map((x) => (x.key === l.key && !x.account ? { ...x, account: r.code!, concept: '' } : x)));
    setWhy((w) => ({ ...w, [l.key]: `Sugerida: ${r.why}` }));
  }

  const load = () => api<{ rows: Purchase[] }>('/api/contabilidad/compras').then((d) => setRows(d.rows)).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const linked = Number(new URLSearchParams(window.location.search).get('id'));
    if (linked > 0) { setTrailId(linked); setFilter('todas'); }
    if (new URLSearchParams(window.location.search).get('nueva')) setOpen(true);
    list<Third>('acc_thirds').then(setThirds).catch(() => {});
    api<{ rows: Account[] }>('/api/contabilidad/cuentas').then((d) => setAccounts(d.rows)).catch(() => {});
    api<{ rows: InvItem[] }>('/api/contabilidad/inventario').then((d) => setItems(d.rows.filter((i) => i.active))).catch(() => {});
    api<{ tax: TaxSettings }>('/api/contabilidad/impuestos').then((d) => {
      setTax(d.tax);
      setForm((f) => ({ ...f, retefuente: d.tax.agente_retenedor, reteica: d.tax.agente_retenedor && d.tax.reteica_por_mil > 0 }));
    }).catch(() => {});
  }, []);

  const postable = useMemo(() => accounts.filter((a) => a.postable && a.active), [accounts]);
  const names = useMemo(() => new Map(accounts.map((a) => [a.code, a.name])), [accounts]);
  const third = thirds.find((t) => String(t.id) === form.third_id);
  const calc = useMemo(() => {
    if (!tax) return null;
    const clean = lines.map((l) => ({ account: l.account, description: l.description, base: Math.abs(parseAmount(l.base)), iva_pct: parseFloat(l.iva_pct) || 0, concept: l.concept || suggestConcept(l.account) }))
      .filter((l) => l.account && l.base > 0);
    return purchaseTotals(clean, tax, third?.person_type ?? 'natural_declarante', form);
  }, [lines, tax, third, form]);

  const setLine = (key: string, p: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)));

  async function save() {
    setBusy(true); setError(''); setMsg('');
    try {
      const body = {
        ...form, credit_days: Number(form.credit_days) || 0,
        lines: lines.map((l) => ({ account: l.account, description: l.description, base: Math.abs(parseAmount(l.base)), iva_pct: parseFloat(l.iva_pct) || 0, concept: l.concept || suggestConcept(l.account), item_id: l.item_id || null, qty: l.item_id ? Math.abs(parseAmount(l.qty)) : 0 })),
      };
      const r = await api<{ id: number; calc: { total: number } }>('/api/contabilidad/compras', { method: 'POST', body: { ...body, replaces_id: replaces?.id ?? null } });
      setMsg(`${replaces ? `Compra corregida (la anterior quedó anulada). ` : 'Compra registrada. '}Total a pagar al proveedor: ${money(r.calc.total)}. El comprobante quedó en Comprobantes.`);
      setReplaces(null);
      setForm({ ...blankForm(), retefuente: form.retefuente, reteica: form.reteica });
      setLines([blankLine()]);
      setOpen(false);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function pay(p: Purchase) {
    const pending = Number(p.total) - Number(p.paid);
    const v = window.prompt(`¿Cuánto pagas a ${p.third_name}? (saldo ${money(pending)})`, String(pending));
    if (v == null) return;
    const account = window.prompt('¿Desde qué cuenta? 110505 caja, 111005 banco, 112010 Nequi/Daviplata', '111005');
    if (account == null) return;
    try {
      await api(`/api/contabilidad/compras/${p.id}`, { method: 'POST', body: { amount: Math.abs(parseAmount(v)), account } });
      setMsg('Pago registrado.');
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  /** Corregir: abre la compra en el formulario; al guardar se registra la nueva y la anterior queda anulada. */
  function correct(p: Purchase) {
    const days = Math.max(0, Math.round((Date.parse(String(p.due_date).slice(0, 10)) - Date.parse(String(p.doc_date).slice(0, 10))) / 86400000));
    setForm({
      ...blankForm(), third_id: p.third_id ? String(p.third_id) : '', number: p.number, doc_date: String(p.doc_date).slice(0, 10), credit_days: String(days),
      notes: p.notes,
      retefuente: Number(p.retefuente) > 0, reteiva: Number(p.reteiva) > 0, reteica: Number(p.reteica) > 0,
    });
    setLines(p.lines.length ? p.lines.map((l) => ({
      key: k(), account: l.account, description: l.description, base: String(l.base), iva_pct: String(l.iva_pct ?? 0), concept: l.concept ?? '',
      item_id: l.item_id ? String(l.item_id) : '', qty: l.qty ? String(l.qty) : '',
    })) : [blankLine()]);
    setReplaces(p);
    setOpen(true);
    setMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  async function supportDoc(r: { id: number }) {
    try {
      const d = await api<{ id: number }>('/api/soporte', { method: 'POST', body: { compra_id: r.id } });
      window.location.href = `/app/contabilidad/soporte?id=${d.id}`;
    } catch (e) {
      window.alert((e as Error).message);
    }
  }
  async function annul(p: Purchase) {
    if (!window.confirm('¿Anular esta compra? Su comprobante y sus pagos quedan sin efecto.')) return;
    try {
      await api(`/api/contabilidad/compras/${p.id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const shown = rows.filter((r) => filter === 'todas' || (r.status === 'Pendiente'));
  const pendingTotal = rows.filter((r) => r.status === 'Pendiente').reduce((a, r) => a + Number(r.total) - Number(r.paid), 0);
  const overdue = rows.filter((r) => r.status === 'Pendiente' && agingBucket(r.due_date, today()).days > 0);

  return (
    <>
      <div className="page-head">
        <h1>Compras y gastos</h1>
        <p className="muted">Registra facturas de proveedores y gastos. La app calcula IVA descontable, ReteFuente, ReteIVA y ReteICA y hace el comprobante sola.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}
      <div className="kpis">
        <div className="kpi"><div className="label">Por pagar</div><div className="value">{money(pendingTotal)}</div></div>
        <div className="kpi"><div className="label">Vencidas</div><div className={`value ${overdue.length ? 'neg' : ''}`}>{overdue.length}</div></div>
        <Link href="/app/contabilidad/informes?tipo=cxp_edades" className="kpi" style={{ textDecoration: 'none', color: 'inherit' }}><div className="label">Ver por edades</div><div className="value">→</div></Link>
      </div>

      {!open && <button type="button" onClick={() => setOpen(true)} style={{ marginBottom: 16 }}>+ Registrar compra o gasto</button>}
      {open && (
        <section className="card">
          <h2>{replaces ? `Corregir la compra ${replaces.number || ''} de ${replaces.third_name ?? ''}`.replace('  ', ' ') : 'Nueva compra o gasto'}</h2>
          {replaces && <p className="muted small">Al guardar se registra con estos datos y la compra anterior queda anulada (su comprobante y su movimiento de inventario también).</p>}
          <div className="row">
            <div className="field">
              <label htmlFor="pv">Proveedor</label>
              <select id="pv" value={form.third_id} onChange={(e) => setForm({ ...form, third_id: e.target.value })}>
                <option value="">Elige…</option>
                {thirds.map((t) => <option key={t.id} value={t.id}>{t.name}{t.doc ? ` (${t.doc})` : ''}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="nf">N.º factura del proveedor</label><input id="nf" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} /></div>
            <div className="field"><label htmlFor="fd">Fecha</label><input id="fd" type="date" value={form.doc_date} onChange={(e) => setForm({ ...form, doc_date: e.target.value })} /></div>
            <div className="field shrink" style={{ width: 120 }}><label htmlFor="cd">Días de crédito</label><input id="cd" inputMode="numeric" value={form.credit_days} disabled={form.pay_now} onChange={(e) => setForm({ ...form, credit_days: e.target.value.replace(/\D/g, '') })} /></div>
          </div>
          {third && <p className="muted small">{PERSON_TYPES[third.person_type] ?? 'Persona natural declarante'} · cámbialo en <Link href="/app/contabilidad/terceros">Terceros</Link> si no es así (cambia las tarifas).</p>}
          <datalist id="acc-list">{postable.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
          <div className="table-wrap">
            <table className="acc-lines">
              <thead><tr><th>Cuenta</th><th>Nombre</th><th>Detalle</th><th className="num">Valor antes de IVA</th><th>IVA %</th><th>Retención</th>{items.length > 0 && <th>Producto de inventario</th>}<th /></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key}>
                    <td><input aria-label="Cuenta" list="acc-list" value={l.account} style={{ width: 100 }} onChange={(e) => { setLine(l.key, { account: e.target.value.replace(/\D/g, ''), concept: '' }); setWhy((w) => ({ ...w, [l.key]: '' })); }} /></td>
                    <td className="small" style={{ whiteSpace: 'normal', minWidth: 150 }}>{names.get(l.account) ?? <span className="muted">Escribe el detalle y te la sugiero</span>}{why[l.key] && names.get(l.account) && <><br /><span className="muted">{why[l.key]}</span></>}</td>
                    <td><input aria-label="Detalle" value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })} onBlur={() => suggest(l)} /></td>
                    <td className="num"><input aria-label="Valor" inputMode="decimal" style={{ width: 130, textAlign: 'right' }} value={l.base} onChange={(e) => setLine(l.key, { base: e.target.value })} /></td>
                    <td>
                      <select aria-label="IVA" value={l.iva_pct} onChange={(e) => setLine(l.key, { iva_pct: e.target.value })}>
                        <option value="0">0 %</option><option value="5">5 %</option><option value="19">19 %</option>
                      </select>
                    </td>
                    <td>
                      <select aria-label="Concepto de retención" value={l.concept || suggestConcept(l.account)} onChange={(e) => setLine(l.key, { concept: e.target.value })}>
                        {WH_CONCEPTS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                      </select>
                    </td>
                    {items.length > 0 && (
                      <td style={{ minWidth: 150 }}>
                        <select aria-label="Producto de inventario" style={{ width: 150 }} value={l.item_id} onChange={(e) => {
                          const it = items.find((x) => String(x.id) === e.target.value);
                          setLine(l.key, it ? { item_id: e.target.value, account: it.inv_account, description: l.description || it.name, concept: '' } : { item_id: '', qty: '' });
                        }}>
                          <option value="">—</option>
                          {items.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
                        </select>
                        {l.item_id && <input aria-label="Cantidad" inputMode="decimal" placeholder="Cantidad" style={{ width: 150, marginTop: 4 }} value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} />}
                      </td>
                    )}
                    <td><button type="button" className="danger" aria-label="Quitar" onClick={() => setLines(lines.filter((x) => x.key !== l.key))}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="ghost" style={{ marginTop: 8 }} onClick={() => setLines([...lines, blankLine()])}>+ Línea</button>
          <div className="grid2" style={{ marginTop: 12 }}>
            <div>
              <label className="consent"><input type="checkbox" checked={form.retefuente} onChange={(e) => setForm({ ...form, retefuente: e.target.checked })} /> Practicar retención en la fuente</label>
              <label className="consent"><input type="checkbox" checked={form.reteiva} onChange={(e) => setForm({ ...form, reteiva: e.target.checked })} /> Practicar ReteIVA ({tax?.reteiva_pct ?? 15} % del IVA)</label>
              <label className="consent"><input type="checkbox" checked={form.reteica} disabled={!tax?.reteica_por_mil} onChange={(e) => setForm({ ...form, reteica: e.target.checked })} /> Practicar ReteICA ({tax?.reteica_por_mil ?? 0} por mil){!tax?.reteica_por_mil && <span className="muted small"> · configura la tarifa en Impuestos</span>}</label>
              <label className="consent"><input type="checkbox" checked={form.pay_now} onChange={(e) => setForm({ ...form, pay_now: e.target.checked })} /> Ya la pagué</label>
              {form.pay_now && (
                <div className="field">
                  <label htmlFor="pa">Pagada desde</label>
                  <select id="pa" value={form.pay_account} onChange={(e) => setForm({ ...form, pay_account: e.target.value })}>
                    {postable.filter((a) => a.code.startsWith('11')).map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
                  </select>
                </div>
              )}
            </div>
            {calc && (
              <div className="card tight">
                <div className="kv"><span>Subtotal</span><strong>{money(calc.subtotal)}</strong></div>
                <div className="kv"><span>IVA descontable</span><strong>{money(calc.iva)}</strong></div>
                {calc.retefuente.map((r) => <div key={r.concept} className="kv"><span>ReteFuente {r.label} {r.rate} %</span><strong>−{money(r.amount)}</strong></div>)}
                {form.retefuente && calc.retefuente.length === 0 && calc.subtotal > 0 && <p className="muted small">No supera la base mínima de retención.</p>}
                {calc.reteiva > 0 && <div className="kv"><span>ReteIVA</span><strong>−{money(calc.reteiva)}</strong></div>}
                {calc.reteica > 0 && <div className="kv"><span>ReteICA</span><strong>−{money(calc.reteica)}</strong></div>}
                <div className="kv"><span>Total a pagar al proveedor</span><strong>{money(calc.total)}</strong></div>
              </div>
            )}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="ghost shrink" onClick={() => { setOpen(false); if (replaces) { setReplaces(null); setForm(blankForm()); setLines([blankLine()]); } }}>Cancelar</button>
            <button type="button" className="shrink" disabled={busy || !form.third_id || !calc?.subtotal} onClick={save}>{busy ? 'Guardando…' : 'Registrar'}</button>
          </div>
        </section>
      )}

      <div className="row" style={{ marginBottom: 10 }}>
        <div className="chips shrink">
          <button type="button" className={`chip ${filter === 'pendientes' ? 'on' : ''}`} onClick={() => setFilter('pendientes')}>Pendientes</button>
          <button type="button" className={`chip ${filter === 'todas' ? 'on' : ''}`} onClick={() => setFilter('todas')}>Todas</button>
        </div>
        <span />
        <button type="button" className="ghost shrink" onClick={() => downloadXlsx('Compras y gastos', [{
          name: 'Compras', headers: ['Fecha', 'Proveedor', 'NIT', 'Factura', 'Vence', 'Subtotal', 'IVA', 'ReteFuente', 'ReteIVA', 'ReteICA', 'Total', 'Pagado', 'Estado'],
          rows: rows.map((r) => [r.doc_date, r.third_name ?? '', r.third_doc ?? '', r.number, r.due_date, Number(r.subtotal), Number(r.iva), Number(r.retefuente), Number(r.reteiva), Number(r.reteica), Number(r.total), Number(r.paid), r.status]),
        }])}>Exportar a Excel</button>
      </div>
      {trailId && <DocTrail key={trailId} tipo="compra" id={trailId} current={rows.find((r) => r.id === trailId)?.number || `#${trailId}`} />}
      {trailId && <section className="card"><Attachments key={`a${trailId}`} tipo="compra" id={trailId} title="Soportes de la compra" /></section>}
      <div className="table-wrap">
        <table>
          <thead><tr><th>Fecha</th><th>Proveedor</th><th>Factura</th><th>Vence</th><th className="num">Total</th><th className="num">Saldo</th><th>Estado</th><th /></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={8} className="muted">{filter === 'pendientes' ? 'No tienes compras pendientes de pago.' : 'Aún no hay compras.'}</td></tr>}
            {shown.map((r) => {
              const pending = Number(r.total) - Number(r.paid);
              const late = r.status === 'Pendiente' && agingBucket(r.due_date, today()).days > 0;
              return (
                <tr key={r.id}>
                  <td>{r.doc_date}</td><td>{r.third_name}</td><td>{r.number}</td>
                  <td className={late ? 'neg' : ''}>{r.due_date}{late ? ` (${agingBucket(r.due_date, today()).days} d)` : ''}</td>
                  <td className="num">{money(Number(r.total))}</td><td className="num">{r.status === 'Anulada' ? '' : money(pending)}</td>
                  <td><span className={`badge ${r.status === 'Anulada' ? 'bad' : r.status === 'Pendiente' ? 'warn' : ''}`}>{r.status}</span></td>
                  <td>
                    <button type="button" className="ghost" onClick={() => setTrailId(trailId === r.id ? null : r.id)}>Vínculos y soportes</button>
                    {r.status === 'Pendiente' && <button type="button" className="ghost" onClick={() => pay(r)}>Pagar</button>}
                    {r.status !== 'Anulada' && Number(r.iva) === 0 && <button type="button" className="ghost" title="Para compras a quien no factura" onClick={() => supportDoc(r)}>Doc. soporte</button>}
                    {r.status !== 'Anulada' && Number(r.paid) === 0 && <button type="button" className="ghost" onClick={() => correct(r)}>Corregir</button>}
                    {r.status !== 'Anulada' && <button type="button" className="danger" onClick={() => annul(r)}>Anular</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
