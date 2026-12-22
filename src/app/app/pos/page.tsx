'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import PlanGate from '@/components/PlanGate';
import { api } from '@/lib/client';
import { money } from '@/lib/format';
import { PAYMENT_MEANS, invoiceTotals, type InvoiceConfig, type SalesInvoice } from '@/lib/sales-invoice';
import { waLink } from '@/lib/collect';
import type { CashSummary, PosItem } from '@/lib/pos';

type Line = { key: string; name: string; price: number; qty: number; kind: 'Producto' | 'Servicio' };
const k = () => Math.random().toString(36).slice(2, 9);
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const FINAL = { name: 'Consumidor final', doc: '222222222222', phone: '', email: '', address: '' };

function Pos() {
  const [catalog, setCatalog] = useState<PosItem[]>([]);
  const [config, setConfig] = useState<InvoiceConfig | null>(null);
  const [caja, setCaja] = useState<CashSummary | null>(null);
  const [q, setQ] = useState('');
  const [cart, setCart] = useState<Line[]>([]);
  const [means, setMeans] = useState<string>('Efectivo');
  const [received, setReceived] = useState('');
  const [customer, setCustomer] = useState({ ...FINAL });
  const [showCustomer, setShowCustomer] = useState(false);
  const [done, setDone] = useState<SalesInvoice | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState<{ start: string; counted: string; notes: string } | null>(null);
  const search = useRef<HTMLInputElement>(null);

  const load = () => api<{ catalog: PosItem[]; config: InvoiceConfig; caja: CashSummary }>('/api/pos').then((d) => { setCatalog(d.catalog); setConfig(d.config); setCaja(d.caja); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => {
    const f = fold(q.trim());
    return catalog.filter((c) => !f || fold(c.name).includes(f) || (c.code && c.code === q.trim())).slice(0, 60);
  }, [catalog, q]);
  const ivaPct = config?.regime === 'responsable' ? config.iva_rate : 0;
  const totals = config ? invoiceTotals(cart.map((l) => ({ id: l.key, name: l.name, desc: '', kind: l.kind, qty: l.qty, price: l.price, quote_id: null })), 0, ivaPct, config.regime) : null;
  const change = means === 'Efectivo' && received ? Number(received.replace(/\D/g, '')) - (totals?.total ?? 0) : null;

  function add(it: { name: string; price: number; kind: 'Producto' | 'Servicio' }) {
    setDone(null);
    setCart((c) => {
      const same = c.find((l) => l.name === it.name && l.price === it.price);
      return same ? c.map((l) => (l === same ? { ...l, qty: l.qty + 1 } : l)) : [...c, { key: k(), ...it, qty: 1 }];
    });
  }
  function onSearchEnter() {
    const exact = catalog.find((c) => c.code && c.code === q.trim());
    if (exact) { add(exact); setQ(''); return; }
    if (shown.length === 1) { add(shown[0]); setQ(''); }
  }
  const setQty = (key: string, qty: number) => setCart((c) => (qty <= 0 ? c.filter((l) => l.key !== key) : c.map((l) => (l.key === key ? { ...l, qty } : l))));

  async function charge() {
    if (!cart.length || !totals) return;
    if (change != null && change < 0) return setError(`Faltan ${money(-change)} en el efectivo recibido.`);
    setBusy(true); setError('');
    try {
      const { row } = await api<{ row: SalesInvoice }>('/api/facturas', {
        method: 'POST',
        body: {
          customer, customer_id: null, payment_form: 'Contado', payment_means: means, iva_pct: ivaPct, discount_pct: 0, notes: 'Venta en punto de venta',
          items: cart.map((l) => ({ id: l.key, name: l.name, desc: '', kind: l.kind, qty: l.qty, price: l.price, quote_id: null })),
          save_customer: customer.doc !== FINAL.doc,
        },
      });
      setDone(row);
      setCart([]); setReceived(''); setCustomer({ ...FINAL }); setShowCustomer(false);
      load();
      setTimeout(() => search.current?.focus(), 50);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function closeCash() {
    if (!closing) return;
    try {
      const r = await api<{ expectedCash: number; difference: number }>('/api/pos', { method: 'POST', body: { cash_start: Number(closing.start.replace(/\D/g, '')) || 0, cash_counted: Number(closing.counted.replace(/\D/g, '')) || 0, notes: closing.notes } });
      setClosing(null);
      setError('');
      window.alert(r.difference === 0 ? 'Caja cuadrada. ¡Perfecto!' : `Cierre guardado. ${r.difference > 0 ? 'Sobran' : 'Faltan'} ${money(Math.abs(r.difference))} frente a lo esperado (${money(r.expectedCash)}).`);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!config) return error ? <div className="alert bad">{error}</div> : <p className="muted">Cargando…</p>;
  return (
    <>
      <div className="page-head no-print">
        <h1>Punto de venta</h1>
        <p className="muted">Vende en segundos: toca los productos, elige cómo te pagan y cobra. Cada venta queda como factura de contado{ivaPct ? ' (precios antes de IVA)' : ''} y se contabiliza sola.</p>
      </div>
      {error && <div className="alert bad no-print">{error}</div>}

      {done && (
        <section className="card ticket">
          <h2 style={{ marginBottom: 4 }}>Venta {done.number} · {money(Number(done.total))}</h2>
          <p className="muted small" style={{ marginTop: 0 }}>{done.payment_means} · {String(done.issue_date).slice(0, 10)}</p>
          {done.items.map((i) => <div key={i.id} className="kv"><span>{i.qty} × {i.name}</span><span>{money(i.qty * i.price)}</span></div>)}
          <div className="row no-print" style={{ marginTop: 10 }}>
            <button type="button" className="shrink" onClick={() => window.print()}>Imprimir recibo</button>
            <a className="btn ghost shrink" target="_blank" rel="noopener noreferrer" href={waLink(done.customer.phone, `Gracias por tu compra. Recibo ${done.number}: ${done.items.map((i) => `${i.qty} × ${i.name}`).join(', ')}. Total ${money(Number(done.total))}.`)}>Enviar por WhatsApp</a>
            <Link className="btn ghost shrink" href={`/app/facturacion?id=${done.id}`}>Ver factura</Link>
          </div>
        </section>
      )}

      <div className="grid2 no-print">
        <section className="card">
          <input ref={search} autoFocus aria-label="Buscar producto o código de barras" placeholder="Busca o escanea el código de barras y pulsa Enter" value={q}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSearchEnter()} />
          <div className="pos-grid">
            {shown.map((c) => (
              <button key={c.name} type="button" className="pos-tile" onClick={() => add(c)}>
                <strong>{c.name}</strong>
                <span>{c.price ? money(c.price) : 'Sin precio'}</span>
                {c.stock != null && <span className={`small ${c.stock <= 0 ? 'warn-text' : 'muted'}`}>Quedan {c.stock}</span>}
              </button>
            ))}
            {q.trim() && (
              <button type="button" className="pos-tile ghost" onClick={() => {
                const price = Number((window.prompt(`Precio de «${q.trim()}»:`) ?? '').replace(/\D/g, ''));
                if (price > 0) { add({ name: q.trim(), price, kind: 'Producto' }); setQ(''); }
              }}><strong>+ Vender «{q.trim()}»</strong><span className="muted small">con otro precio</span></button>
            )}
          </div>
          {!catalog.length && <p className="muted small">Aún no tienes productos. Calcula y guarda precios en la <Link href="/app/calculadora">calculadora</Link> o crea productos en el modo avanzado; aparecen aquí solos.</p>}
        </section>

        <section className="card">
          <h2>Venta actual</h2>
          {!cart.length && <p className="muted small">Toca un producto para agregarlo.</p>}
          {cart.map((l) => (
            <div key={l.key} className="check-row">
              <span className="grow">{l.name}<br /><span className="muted small">{money(l.price)} c/u</span></span>
              <button type="button" className="ghost shrink" aria-label="Uno menos" onClick={() => setQty(l.key, l.qty - 1)}>−</button>
              <strong style={{ minWidth: 24, textAlign: 'center' }}>{l.qty}</strong>
              <button type="button" className="ghost shrink" aria-label="Uno más" onClick={() => setQty(l.key, l.qty + 1)}>+</button>
              <span className="num" style={{ minWidth: 90 }}>{money(l.qty * l.price)}</span>
            </div>
          ))}
          {totals && cart.length > 0 && (
            <>
              {totals.iva > 0 && <div className="kv"><span>IVA</span><span>{money(totals.iva)}</span></div>}
              <div className="kv" style={{ fontSize: '1.3rem', fontWeight: 800 }}><span>Total</span><span>{money(totals.total)}</span></div>
              <div className="chips" style={{ margin: '10px 0' }}>
                {PAYMENT_MEANS.map((m) => <button key={m} type="button" className={`chip ${means === m ? 'on' : ''}`} onClick={() => setMeans(m)}>{m}</button>)}
              </div>
              {means === 'Efectivo' && (
                <div className="row">
                  <div className="field"><label htmlFor="rec">Recibido</label><input id="rec" inputMode="numeric" value={received} onChange={(e) => setReceived(e.target.value)} placeholder={String(totals.total)} /></div>
                  <div className="field"><label>Cambio</label><div className="value" style={{ fontSize: '1.2rem', fontWeight: 700, paddingTop: 6 }}>{change != null ? money(Math.max(0, change)) : '—'}</div></div>
                </div>
              )}
              <button type="button" className="ghost" style={{ marginBottom: 8 }} onClick={() => setShowCustomer((v) => !v)}>{showCustomer ? 'Venta a consumidor final' : 'Poner datos del cliente'}</button>
              {showCustomer && (
                <div className="row">
                  <div className="field"><label htmlFor="pcn">Nombre</label><input id="pcn" value={customer.name === FINAL.name ? '' : customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value || FINAL.name })} /></div>
                  <div className="field"><label htmlFor="pcd">NIT / CC</label><input id="pcd" value={customer.doc === FINAL.doc ? '' : customer.doc} onChange={(e) => setCustomer({ ...customer, doc: e.target.value || FINAL.doc })} /></div>
                  <div className="field"><label htmlFor="pcp">Celular</label><input id="pcp" inputMode="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} /></div>
                </div>
              )}
              <div className="row">
                <button type="button" disabled={busy} onClick={charge} style={{ fontSize: '1.1rem' }}>{busy ? 'Cobrando…' : `Cobrar ${money(totals.total)}`}</button>
                <button type="button" className="ghost shrink" onClick={() => setCart([])}>Vaciar</button>
              </div>
            </>
          )}
        </section>
      </div>

      {caja && (
        <section className="card no-print">
          <h2>Caja de hoy</h2>
          <div className="kpis">
            <div className="kpi"><div className="label">Ventas</div><div className="value">{money(caja.total)}</div><div className="small muted">{caja.count} venta(s)</div></div>
            {Object.entries(caja.byMeans).map(([m, v]) => <div key={m} className="kpi"><div className="label">{m}</div><div className="value">{money(v)}</div></div>)}
          </div>
          {caja.closing && <p className="small">Último cierre: {caja.closing.difference === 0 ? 'caja cuadrada' : `${caja.closing.difference > 0 ? 'sobraron' : 'faltaron'} ${money(Math.abs(caja.closing.difference))}`}.</p>}
          {!closing && <button type="button" className="ghost" onClick={() => setClosing({ start: '', counted: '', notes: '' })}>Cerrar caja</button>}
          {closing && (
            <div className="row" style={{ alignItems: 'end' }}>
              <div className="field"><label htmlFor="cs">Base con que abriste</label><input id="cs" inputMode="numeric" value={closing.start} onChange={(e) => setClosing({ ...closing, start: e.target.value })} /></div>
              <div className="field"><label htmlFor="cc">Efectivo contado ahora</label><input id="cc" inputMode="numeric" value={closing.counted} onChange={(e) => setClosing({ ...closing, counted: e.target.value })} /></div>
              <div className="field"><label htmlFor="cno">Nota</label><input id="cno" value={closing.notes} onChange={(e) => setClosing({ ...closing, notes: e.target.value })} /></div>
              <div className="field shrink"><label>&nbsp;</label><button type="button" onClick={closeCash}>Guardar cierre</button></div>
            </div>
          )}
        </section>
      )}
    </>
  );
}

export default function Page() {
  return (
    <PlanGate feature="save" title="Punto de venta">
      <Pos />
    </PlanGate>
  );
}
