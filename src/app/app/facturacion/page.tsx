'use client';
import PlanGate from '@/components/PlanGate';
import { Fragment, Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { formatRangeNumber, parseRangeNumber } from '@/lib/numbering';
import { api, downloadCsv, list } from '@/lib/client';
import { money } from '@/lib/format';
import type { EstimateItem } from '@/lib/estimate';
import type { DocProfile } from '@/components/EstimateDoc';
import SalesInvoiceDoc from '@/components/SalesInvoiceDoc';
import DianExportPanel from '@/components/DianExportPanel';
import DocTrail from '@/components/DocTrail';
import Attachments from '@/components/Attachments';
import { mailLink, reminderText, waLink, waNumber } from '@/lib/collect';
import {
  PAYMENT_FORMS, PAYMENT_MEANS, REGIMES, addDays, paidAmount, invoiceProblem, invoiceTotals,
  type InvoiceConfig, type InvoiceParty, type InvoiceSeller, type Regime, type SalesInvoice,
} from '@/lib/sales-invoice';

type Customer = InvoiceParty & { id: number };
type Calc = { id: number; name: string; price: number; data: { kind?: 'Producto' | 'Servicio' } };
type Estimate = {
  id: number; customer_id: number | null; number: string; title: string; status: string; items: EstimateItem[];
  discount_pct: number; iva_pct: number; notes: string; total: number;
};
type Draft = {
  estimate_id: number | null;
  customer_id: number | null;
  customer: InvoiceParty;
  issue_date: string;
  payment_form: string;
  credit_days: number;
  payment_means: string;
  items: EstimateItem[];
  discount_pct: number;
  iva_pct: number;
  notes: string;
  paid: string; // vacío = automático (de contado se paga todo)
  save_customer: boolean; // guardar o actualizar el cliente en «Mis clientes»
  replaces?: { id: number; number: string }; // corrección: al emitir, anula esta factura
};

const uid = () => Math.random().toString(36).slice(2, 9);
const num = (s: string | number) => {
  const x = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(x) ? x : 0;
};
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const blankParty = (): InvoiceParty => ({ name: '', doc: '', phone: '', email: '', address: '' });
const blankItem = (): EstimateItem => ({ id: uid(), name: '', desc: '', kind: 'Producto', qty: 1, price: 0, quote_id: null });
const fromCustomer = (c?: Customer): InvoiceParty => (c ? { name: c.name, doc: c.doc, phone: c.phone, email: c.email, address: c.address } : blankParty());
const FINAL_CONSUMER: InvoiceParty = { name: 'Consumidor final', doc: '222222222222', phone: '', email: '', address: '' };

function printAs(name: string) {
  const old = document.title;
  document.title = name; // el PDF se guarda con el número de la factura como nombre
  window.print();
  document.title = old;
}

function Facturacion() {
  const router = useRouter();
  const params = useSearchParams();
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [config, setConfig] = useState<InvoiceConfig | null>(null);
  // En el formulario el siguiente número se escribe como texto (A0026).
  const [cfgEdit, setCfgEdit] = useState<(Omit<InvoiceConfig, 'next'> & { next: string }) | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [calcs, setCalcs] = useState<Calc[]>([]);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [showAllEst, setShowAllEst] = useState(false);
  const [profile, setProfile] = useState<DocProfile | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [showDian, setShowDian] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const newDraft = (cfg: InvoiceConfig, p: Partial<Draft> = {}): Draft => ({
    estimate_id: null, customer_id: null, customer: blankParty(), issue_date: today(), payment_form: 'Contado', credit_days: 30,
    payment_means: 'Efectivo', items: [blankItem()], discount_pct: 0, paid: '', iva_pct: cfg.regime === 'responsable' ? cfg.iva_rate : 0, notes: '', save_customer: true, ...p,
  });

  useEffect(() => {
    Promise.all([
      api<{ rows: SalesInvoice[]; config: InvoiceConfig }>('/api/facturas'),
      list<Customer>('customers'),
      list<Calc>('quotes'),
      api<{ profile: DocProfile }>('/api/account/profile').catch(() => null),
      list<Estimate>('estimates').catch(() => [] as Estimate[]),
    ])
      .then(([inv, c, q, pr, est]) => {
        setEstimates(est);
        setInvoices(inv.rows);
        setConfig(inv.config);
        setCustomers(c);
        setCalcs(q);
        setProfile(pr?.profile ?? null);
        const fromEstimate = Number(params.get('cotizacion'));
        const open = Number(params.get('id'));
        if (fromEstimate) {
          const e = est.find((x) => x.id === fromEstimate);
          if (e) loadEstimate(e, inv.config, c);
        } else if (open && inv.rows.some((x) => x.id === open)) {
          setOpenId(open);
        } else if (Number(params.get('cliente'))) {
          const cust = c.find((x) => x.id === Number(params.get('cliente')));
          if (cust) setDraft(newDraft(inv.config, { customer_id: cust.id, customer: fromCustomer(cust) }));
        } else if (params.get('nueva')) {
          setDraft(newDraft(inv.config));
        }
      })
      .catch((e) => setMsg(e.message))
      .finally(() => setLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totals = useMemo(
    () => (draft && config ? invoiceTotals(draft.items, draft.discount_pct, draft.iva_pct, config.regime) : null),
    [draft, config],
  );
  const seller: InvoiceSeller | null = config
    ? {
        name: profile?.name ?? '', doc: profile?.biz_nit ?? '', phone: profile?.biz_phone ?? '', email: profile?.biz_email ?? '',
        address: profile?.biz_address ?? '', regime: config.regime, resolution: config.resolution, footer: config.footer,
      }
    : null;

  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const patchCustomer = (p: Partial<InvoiceParty>) => setDraft((d) => (d ? { ...d, customer: { ...d.customer, ...p } } : d));
  const setItem = (id: string, p: Partial<EstimateItem>) =>
    setDraft((d) => (d ? { ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...p } : i)) } : d));
  const goList = () => {
    setDraft(null);
    setOpenId(null);
    router.replace('/app/facturacion');
  };

  /** Trae una cotización guardada a una factura nueva. Todo queda editable antes de emitir. */
  function loadEstimate(e: Estimate, cfg = config, custs = customers) {
    if (!cfg) return;
    const cust = custs.find((x) => x.id === e.customer_id);
    setOpenId(null);
    setDraft((d) => newDraft(cfg, {
      ...(d ? { issue_date: d.issue_date, payment_form: d.payment_form, credit_days: d.credit_days, payment_means: d.payment_means } : {}),
      estimate_id: e.id, customer_id: cust?.id ?? null, customer: fromCustomer(cust),
      items: e.items.map((i) => ({ ...i, id: uid() })), discount_pct: Number(e.discount_pct) || 0, notes: e.notes,
      iva_pct: cfg.regime === 'responsable' ? Number(e.iva_pct) || cfg.iva_rate : 0,
    }));
    setMsg(`Se cargó la cotización ${e.number}${e.title ? ` (${e.title})` : ''}. Puedes cambiar lo que quieras aquí; la cotización original no se modifica. Luego pulsa «Emitir factura».`);
  }
  const invoicedBy = (estimateId: number) => invoices.find((i) => i.estimate_id === estimateId && i.status !== 'Anulada');
  const customerName = (id: number | null) => customers.find((c) => c.id === id)?.name ?? 'Sin cliente';

  function addFromCalc(idStr: string) {
    const c = calcs.find((x) => x.id === Number(idStr));
    if (!c) return;
    const line: EstimateItem = { id: uid(), name: c.name, desc: '', kind: c.data?.kind ?? 'Producto', qty: 1, price: Number(c.price), quote_id: c.id };
    setDraft((d) => (d ? { ...d, items: [...d.items.filter((i) => i.name || i.price), line] } : d));
  }

  async function saveConfig() {
    if (!cfgEdit) return;
    try {
      const d = await api<{ config: InvoiceConfig }>('/api/facturas/config', { method: 'PUT', body: cfgEdit });
      setConfig(d.config);
      setCfgEdit(null);
      if (d.config.regime !== 'responsable') patch({ iva_pct: 0 });
      setMsg(d.config.next !== parseRangeNumber(cfgEdit.next) ? `Configuración guardada. La próxima factura será la ${formatRangeNumber(d.config.next)} porque los números anteriores ya se usaron.` : 'Configuración de facturación guardada.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function issue() {
    if (!draft || !config || !seller) return;
    const problem = invoiceProblem({ customer: draft.customer, items: draft.items.filter((i) => i.name.trim()), seller });
    if (problem) return setMsg(problem);
    const number = formatRangeNumber(config.next);
    const ask = draft.replaces
      ? `¿Emitir la factura ${number} por ${money(totals?.total ?? 0)} y anular la ${draft.replaces.number}? La ${draft.replaces.number} queda anulada con el motivo «corregida».`
      : `¿Emitir la factura ${number} por ${money(totals?.total ?? 0)}? Después no se puede editar ni borrar; solo corregir (se anula y se emite otra) o anular.`;
    if (!window.confirm(ask)) return;
    setBusy(true);
    try {
      const { row, replaced } = await api<{ row: SalesInvoice; replaced: SalesInvoice | null }>('/api/facturas', {
        method: 'POST',
        body: {
          ...draft,
          replaces_id: draft.replaces?.id ?? null,
          due_date: draft.payment_form === 'Crédito' ? addDays(draft.issue_date, draft.credit_days) : draft.issue_date,
        },
      });
      setInvoices((p) => [row, ...p.map((x) => (replaced && x.id === replaced.id ? replaced : x))]);
      if (draft.save_customer && row.customer_id) list<Customer>('customers').then(setCustomers).catch(() => {});
      setConfig({ ...config, next: (parseRangeNumber(row.number) ?? config.next) + 1 });
      setDraft(null);
      setOpenId(row.id);
      router.replace(`/app/facturacion?id=${row.id}`);
      setMsg(replaced ? `Factura ${row.number} emitida; la ${replaced.number} quedó anulada como corregida.` : `Factura ${row.number} emitida y guardada. Ya puedes imprimirla o guardarla en PDF.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function emitElectronic(inv: SalesInvoice) {
    if (!window.confirm(`¿Enviar la ${inv.number} a la DIAN como factura electrónica con tu proveedor conectado?`)) return;
    try {
      const d = await api<{ row: SalesInvoice; electronic: { number: string; sandbox: boolean } }>(`/api/facturas/${inv.id}/electronica`, { method: 'POST' });
      setInvoices((p) => p.map((x) => (x.id === d.row.id ? d.row : x)));
      setOpenId(d.row.id);
      window.alert(d.electronic.sandbox ? `Prueba correcta: el proveedor respondió con la factura ${d.electronic.number}. Cuando quites el modo de pruebas quedará válida ante la DIAN.` : `Factura electrónica ${d.electronic.number} emitida y aceptada.`);
    } catch (e) {
      const msg = (e as Error).message;
      window.alert(/conecta tu proveedor/i.test(msg) ? `${msg}\n\nMientras tanto puedes usar «Exportar para facturación electrónica» y emitirla gratis en el portal de la DIAN.` : msg);
    }
  }
  async function changeStatus(inv: SalesInvoice, status: SalesInvoice['status']) {
    let void_reason = '';
    if (status === 'Anulada') {
      void_reason = window.prompt(`Motivo para anular la factura ${inv.number} (queda registrado y el número no se vuelve a usar):`)?.trim() ?? '';
      if (!void_reason) return;
    }
    try {
      const { row } = await api<{ row: SalesInvoice }>(`/api/facturas/${inv.id}`, { method: 'PATCH', body: { status, void_reason } });
      setInvoices((p) => p.map((x) => (x.id === row.id ? row : x)));
      setMsg(status === 'Anulada' ? `Factura ${row.number} anulada.` : `Factura ${row.number} marcada como ${status === 'Pagada' ? 'pagada' : 'pendiente de pago'}.`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  async function registerPayment(inv: SalesInvoice) {
    const balance = Number(inv.total) - Number(inv.paid);
    const v = window.prompt(`Valor del abono a la factura ${inv.number} (saldo ${money(balance)}):`, String(balance))?.replace(/[^\d]/g, '');
    if (!v) return;
    try {
      const { row } = await api<{ row: SalesInvoice }>(`/api/facturas/${inv.id}`, { method: 'PATCH', body: { paid: Number(inv.paid) + Number(v) } });
      setInvoices((p) => p.map((x) => (x.id === row.id ? row : x)));
      setMsg(row.status === 'Pagada' ? `Factura ${row.number} pagada por completo.` : `Abono registrado. Saldo: ${money(Number(row.total) - Number(row.paid))}.`);
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  function duplicate(inv: SalesInvoice) {
    if (!config) return;
    setOpenId(null);
    setDraft(newDraft(config, {
      customer_id: inv.customer_id, customer: { ...inv.customer }, payment_form: inv.payment_form, payment_means: inv.payment_means,
      items: inv.items.map((i) => ({ ...i, id: uid() })), discount_pct: Number(inv.discount_pct), notes: inv.notes,
    }));
    setMsg('Copia lista como factura nueva. Revísala y pulsa «Emitir factura».');
  }

  /** Corregir: abre la factura como borrador editable; al emitir sale con número nuevo y la original queda anulada. */
  function correct(inv: SalesInvoice) {
    if (!config) return;
    if (inv.dian_number && !window.confirm(`La ${inv.number} ya se reportó a la DIAN (${inv.dian_number}). Si la corriges aquí, también debes hacer la nota crédito y la factura nueva en el portal de la DIAN. ¿Seguir?`)) return;
    const credit = inv.payment_form === 'Crédito';
    const days = Math.max(0, Math.round((Date.parse(String(inv.due_date).slice(0, 10)) - Date.parse(String(inv.issue_date).slice(0, 10))) / 86400000));
    setOpenId(null);
    setDraft(newDraft(config, {
      estimate_id: inv.estimate_id, customer_id: inv.customer_id, customer: { ...inv.customer }, issue_date: String(inv.issue_date).slice(0, 10),
      payment_form: inv.payment_form, credit_days: credit ? days || 30 : 30, payment_means: inv.payment_means,
      items: inv.items.map((i) => ({ ...i, id: uid() })), discount_pct: Number(inv.discount_pct), iva_pct: Number(inv.iva_pct), notes: inv.notes,
      paid: credit && Number(inv.paid) > 0 ? String(inv.paid) : '', replaces: { id: inv.id, number: inv.number },
    }));
    setMsg(`Corrige lo que necesites y pulsa «Emitir factura». Saldrá con número nuevo y la ${inv.number} quedará anulada${Number(inv.paid) > 0 && credit ? '; los abonos pasan a la nueva' : ''}.`);
  }

  function exportCsv() {
    downloadCsv(
      'facturas.csv',
      ['Número', 'Fecha', 'Vencimiento', 'Cliente', 'NIT / CC', 'Forma de pago', 'Subtotal', 'Descuento', 'IVA', 'Total', 'Pagado', 'Saldo', 'Estado', 'Motivo anulación', 'Número DIAN', 'CUFE'],
      invoices.map((i) => [
        i.number, String(i.issue_date).slice(0, 10), String(i.due_date).slice(0, 10), i.customer.name, i.customer.doc, i.payment_form,
        i.subtotal, i.discount, i.iva, i.total, i.paid, Number(i.total) - Number(i.paid), i.status, i.void_reason, i.dian_number ?? '', i.dian_cufe ?? '',
      ]),
    );
  }

  if (!loaded) return <p className="muted">Cargando…</p>;
  if (!config || !seller) return <div className="alert bad">{msg || 'No se pudo cargar la facturación.'}</div>;

  // ---------- Factura emitida ----------
  const opened = invoices.find((x) => x.id === openId);
  if (opened) {
    return (
      <>
        <div className="page-head no-print">
          <button type="button" className="ghost" onClick={goList}>← Mis facturas</button>
          <h1>Factura {opened.number}</h1>
        </div>
        {msg && <div className="alert no-print">{msg}</div>}
        <div className="row no-print" style={{ marginBottom: 4 }}>
          <button type="button" onClick={() => printAs(`Factura ${opened.number}`)}>Imprimir / PDF</button>
          {opened.status === 'Emitida' && <button type="button" className="ghost" onClick={() => registerPayment(opened)}>Registrar abono</button>}
          {opened.status === 'Emitida' && (() => {
            const text = reminderText({ customer: opened.customer.name, business: profile?.name ?? '', payInfo: profile?.biz_pay_info, today: today(),
              inv: { number: opened.number, issue_date: String(opened.issue_date), due_date: String(opened.due_date), total: Number(opened.total), paid: Number(opened.paid) } });
            const saved = customers.find((c) => c.id === opened.customer_id);
            const phone = waNumber(opened.customer.phone) ? opened.customer.phone : saved?.phone ?? '';
            const email = opened.customer.email || saved?.email || '';
            return (
              <>
                <a className="btn ghost" target="_blank" rel="noopener noreferrer" href={waLink(phone, text)}
                  title={waNumber(phone) ? 'Abre WhatsApp con el mensaje listo' : 'El cliente no tiene celular guardado: WhatsApp te deja elegir el contacto'}>Cobrar por WhatsApp</a>
                {email && <a className="btn ghost" href={mailLink(email, `Factura ${opened.number}`, text)}>Cobrar por correo</a>}
              </>
            );
          })()}
          {opened.status === 'Emitida' && <button type="button" className="ghost" onClick={() => changeStatus(opened, 'Pagada')}>Marcar pagada</button>}
          {opened.status === 'Pagada' && <button type="button" className="ghost" onClick={() => changeStatus(opened, 'Emitida')}>Marcar pendiente</button>}
          {opened.status !== 'Anulada' && <button type="button" className="ghost" onClick={() => correct(opened)}>Corregir</button>}
          <button type="button" className="ghost" onClick={() => duplicate(opened)}>Duplicar</button>
          {opened.status !== 'Anulada' && !opened.dian_number && (
            <button type="button" className="ghost" title="Con el proveedor conectado en Mi cuenta → Facturación electrónica" onClick={() => emitElectronic(opened)}>Emitir electrónica</button>
          )}
          {opened.status !== 'Anulada' && (
            <button type="button" className={showDian ? '' : 'ghost'} onClick={() => setShowDian((v) => !v)}>
              {showDian ? 'Ocultar datos para la DIAN' : 'Exportar para facturación electrónica'}
            </button>
          )}
          {opened.status !== 'Anulada' && <button type="button" className="danger" onClick={() => changeStatus(opened, 'Anulada')}>Anular</button>}
        </div>
        {showDian && opened.status !== 'Anulada' && (
          <DianExportPanel invoice={opened} onSaved={(row) => setInvoices((p) => p.map((x) => (x.id === row.id ? row : x)))} />
        )}
        <DocTrail tipo="factura" id={opened.id} current={opened.number} />
        <Attachments tipo="factura" id={opened.id} />
        <SalesInvoiceDoc logo={profile?.logo ?? null} brandColor={profile?.brand_color ?? null} doc={opened} />
        <p className="muted small no-print">
          Estado: <strong>{opened.status}</strong>. Una factura emitida no se edita ni se borra para no romper la numeración; si tiene un error, pulsa «Corregir»: se abre editable, sale con número nuevo y esta queda anulada.
        </p>
      </>
    );
  }

  // ---------- Factura nueva ----------
  if (draft && totals) {
    const preview = {
      ...draft, ...totals, iva_pct: totals.iva_pct, seller, number: formatRangeNumber(config.next),
      paid: paidAmount(draft.paid, totals.total, draft.payment_form),
      due_date: draft.payment_form === 'Crédito' ? addDays(draft.issue_date, draft.credit_days) : draft.issue_date,
    };
    return (
      <>
        <div className="page-head no-print">
          <button type="button" className="ghost" onClick={goList}>← Mis facturas</button>
          <h1>{draft.replaces ? `Corregir la factura ${draft.replaces.number}` : 'Nueva factura de venta'}</h1>
        </div>
        {msg && <div className="alert no-print">{msg}</div>}
        {(!seller.name || !seller.doc) && (
          <div className="alert bad no-print">
            Para facturar necesitas el nombre y el NIT o la cédula de tu negocio. Escríbelos en <Link href="/app/cuenta">Mi cuenta</Link>.
          </div>
        )}

        <section className="card no-print">
          <h2>Cliente</h2>
          {estimates.length > 0 && (
            <div className="field">
              <label htmlFor="fromEst">Llenar desde una cotización guardada</label>
              <select id="fromEst" value={draft.estimate_id ?? ''} onChange={(e) => { const x = estimates.find((q) => q.id === Number(e.target.value)); if (x) loadEstimate(x); }}>
                <option value="">— Elegir cotización —</option>
                {estimates.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.number}{q.title ? ` · ${q.title}` : ''} · {customerName(q.customer_id)} · {money(Number(q.total))}{invoicedBy(q.id) ? ` (ya facturada: ${invoicedBy(q.id)!.number})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="row">
            <div className="field">
              <label htmlFor="cust">Elegir de mis clientes</label>
              <select
                id="cust"
                value={draft.customer_id ?? ''}
                onChange={(e) => {
                  const c = customers.find((x) => x.id === Number(e.target.value));
                  patch({ customer_id: c?.id ?? null, customer: fromCustomer(c) });
                }}
              >
                <option value="">— Escribir los datos a mano —</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="field shrink">
              <label>&nbsp;</label>
              <button type="button" className="ghost" onClick={() => patch({ customer_id: null, customer: { ...FINAL_CONSUMER } })}>Consumidor final</button>
            </div>
          </div>
          <div className="row">
            <div className="field"><label htmlFor="cn">Nombre o razón social *</label><input id="cn" value={draft.customer.name} onChange={(e) => patchCustomer({ name: e.target.value })} /></div>
            <div className="field"><label htmlFor="cd">NIT / CC *</label><input id="cd" value={draft.customer.doc} onChange={(e) => patchCustomer({ doc: e.target.value })} /></div>
          </div>
          <div className="row">
            <div className="field"><label htmlFor="ca">Dirección</label><input id="ca" value={draft.customer.address} onChange={(e) => patchCustomer({ address: e.target.value })} /></div>
            <div className="field"><label htmlFor="cp">Teléfono</label><input id="cp" value={draft.customer.phone} onChange={(e) => patchCustomer({ phone: e.target.value })} /></div>
            <div className="field"><label htmlFor="ce">Correo</label><input id="ce" value={draft.customer.email} onChange={(e) => patchCustomer({ email: e.target.value })} /></div>
          </div>
          <label className="consent">
            <input type="checkbox" checked={draft.save_customer} onChange={(e) => patch({ save_customer: e.target.checked })} />{' '}
            {draft.customer_id ? 'Actualizar este cliente en Mis clientes con estos datos' : 'Guardar este cliente en Mis clientes'}
          </label>
        </section>

        <section className="card no-print">
          <h2>Fecha y pago</h2>
          <div className="row">
            <div className="field"><label htmlFor="date">Fecha de expedición</label><input id="date" type="date" value={draft.issue_date} onChange={(e) => patch({ issue_date: e.target.value })} /></div>
            <div className="field">
              <label htmlFor="pf">Forma de pago</label>
              <select id="pf" value={draft.payment_form} onChange={(e) => patch({ payment_form: e.target.value })}>
                {PAYMENT_FORMS.map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
            {draft.payment_form === 'Crédito' && (
              <div className="field"><label htmlFor="cdays">Plazo (días)</label><input id="cdays" inputMode="numeric" value={draft.credit_days} onChange={(e) => patch({ credit_days: num(e.target.value) })} /></div>
            )}
            <div className="field">
              <label htmlFor="paid">Pagado hasta hoy</label>
              <input id="paid" inputMode="numeric" value={draft.paid} placeholder={draft.payment_form === 'Contado' ? 'Todo (de contado)' : '0'} onChange={(e) => patch({ paid: e.target.value.replace(/[^\d]/g, '') })} />
            </div>
            <div className="field">
              <label htmlFor="pm">Medio de pago</label>
              <select id="pm" value={draft.payment_means} onChange={(e) => patch({ payment_means: e.target.value })}>
                {PAYMENT_MEANS.map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
          </div>
        </section>

        <section className="card no-print">
          <h2>Productos y servicios</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Concepto</th><th>Cant.</th><th>Precio unidad</th><th>Subtotal</th><th></th></tr></thead>
              <tbody>
                {draft.items.map((i) => (
                  <Fragment key={i.id}>
                    <tr>
                      <td><input aria-label="Concepto" value={i.name} placeholder="Concepto" onChange={(e) => setItem(i.id, { name: e.target.value })} /></td>
                      <td><input aria-label="Cantidad" inputMode="decimal" style={{ width: 70 }} value={i.qty} onChange={(e) => setItem(i.id, { qty: num(e.target.value) })} /></td>
                      <td><input aria-label="Precio" inputMode="decimal" style={{ width: 120 }} value={i.price} onChange={(e) => setItem(i.id, { price: num(e.target.value) })} /></td>
                      <td className="num">{money(i.qty * i.price)}</td>
                      <td><button type="button" className="danger" aria-label="Quitar línea" onClick={() => patch({ items: draft.items.filter((x) => x.id !== i.id) })}>✕</button></td>
                    </tr>
                    <tr>
                      <td colSpan={5} style={{ paddingTop: 0 }}>
                        <input aria-label="Detalle de la línea" value={i.desc} placeholder="Detalle (opcional, sale debajo del concepto)" onChange={(e) => setItem(i.id, { desc: e.target.value })} />
                      </td>
                    </tr>
                  </Fragment>
                ))}
                {draft.items.length === 0 && <tr><td colSpan={5} className="muted">Aún no hay líneas.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <button type="button" className="ghost shrink" onClick={() => patch({ items: [...draft.items, blankItem()] })}>+ Línea en blanco</button>
            <select aria-label="Agregar desde mis cálculos" value="" onChange={(e) => addFromCalc(e.target.value)}>
              <option value="">+ Agregar desde mis cálculos guardados…</option>
              {calcs.map((c) => <option key={c.id} value={c.id}>{c.name} — {money(Number(c.price))}</option>)}
            </select>
          </div>
        </section>

        <section className="card no-print">
          <div className="row">
            <div className="field"><label htmlFor="disc">Descuento (%)</label><input id="disc" inputMode="decimal" value={draft.discount_pct} onChange={(e) => patch({ discount_pct: num(e.target.value) })} /></div>
            {config.regime === 'responsable' && (
              <div className="field"><label htmlFor="iva">IVA (%)</label><input id="iva" inputMode="decimal" value={draft.iva_pct} onChange={(e) => patch({ iva_pct: num(e.target.value) })} /></div>
            )}
          </div>
          {config.regime !== 'responsable' && (
            <p className="muted small">Tu negocio está como <strong>no responsable de IVA</strong>, así que la factura no cobra IVA. Si eres responsable, cámbialo en «Configurar facturación».</p>
          )}
          <div className="kv"><span>Subtotal</span><strong>{money(totals.subtotal)}</strong></div>
          {totals.discount > 0 && <div className="kv"><span>Descuento</span><strong>− {money(totals.discount)}</strong></div>}
          {totals.iva > 0 && <div className="kv"><span>IVA</span><strong>{money(totals.iva)}</strong></div>}
          <div className="kv"><span>Total</span><strong className="result-big" style={{ fontSize: '1.5rem' }}>{money(totals.total)}</strong></div>
          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="notes">Observaciones (salen en la factura)</label>
            <textarea id="notes" rows={3} value={draft.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="Garantía, condiciones de entrega…" />
          </div>
        </section>

        <p className="muted small no-print">Vista previa. El número {preview.number} se asigna de forma definitiva al emitir.</p>
        <SalesInvoiceDoc logo={profile?.logo ?? null} brandColor={profile?.brand_color ?? null} doc={preview} />

        <div className="row no-print" style={{ marginTop: 12 }}>
          <button type="button" onClick={issue} disabled={busy}>{busy ? 'Emitiendo…' : 'Emitir factura'}</button>
          <button type="button" className="ghost" onClick={goList}>Cancelar</button>
        </div>
      </>
    );
  }

  // ---------- Lista ----------
  const pending = invoices.filter((i) => i.status === 'Emitida').reduce((a, i) => a + Number(i.total) - Number(i.paid), 0);
  return (
    <>
      <div className="page-head">
        <h1>Facturación</h1>
        <p className="muted">
          Facturas de venta sencillas (en papel o PDF, no electrónicas) con tu logo y numeración consecutiva. Quedan guardadas en tu cuenta.
        </p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      <div className="row" style={{ marginBottom: 12 }}>
        <button type="button" className="shrink" onClick={() => { setDraft(newDraft(config)); setMsg(''); }}>+ Nueva factura</button>
        <button type="button" className="ghost shrink" onClick={() => setCfgEdit(cfgEdit ? null : { ...config, next: formatRangeNumber(config.next) })}>Configurar facturación</button>
        {invoices.length > 0 && <button type="button" className="ghost shrink" onClick={exportCsv}>Descargar CSV</button>}
      </div>

      {cfgEdit && (
        <section className="card">
          <h2>Configurar facturación</h2>
          <div className="row">
            <div className="field"><label htmlFor="nx">Siguiente número</label><input id="nx" value={cfgEdit.next} maxLength={6} placeholder="A0000" onChange={(e) => setCfgEdit({ ...cfgEdit, next: e.target.value.toUpperCase() })} /></div>
            <div className="field">
              <label htmlFor="reg">Régimen de IVA</label>
              <select id="reg" value={cfgEdit.regime} onChange={(e) => setCfgEdit({ ...cfgEdit, regime: e.target.value as Regime })}>
                {Object.entries(REGIMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            {cfgEdit.regime === 'responsable' && (
              <div className="field"><label htmlFor="ivr">IVA por defecto (%)</label><input id="ivr" inputMode="decimal" value={cfgEdit.iva_rate} onChange={(e) => setCfgEdit({ ...cfgEdit, iva_rate: num(e.target.value) })} /></div>
            )}
          </div>
          <div className="field">
            <label htmlFor="res">Resolución de numeración de la DIAN (si la tienes)</label>
            <textarea id="res" rows={2} value={cfgEdit.resolution} onChange={(e) => setCfgEdit({ ...cfgEdit, resolution: e.target.value })} placeholder="Ej.: Resolución DIAN N.º 18764000000000 del 2026-01-15, autoriza del FV-1 al FV-1000, vigencia 24 meses." />
          </div>
          <div className="field">
            <label htmlFor="ft">Pie de página (opcional)</label>
            <textarea id="ft" rows={2} value={cfgEdit.footer} onChange={(e) => setCfgEdit({ ...cfgEdit, footer: e.target.value })} placeholder="Cuenta para pagos, garantía, políticas de cambio…" />
          </div>
          <p className="muted small">
            Las facturas se numeran solas, en orden: A0000, A0001… A9999, B0000… Si ya venías numerando a mano (por ejemplo, tu última fue la A25), pon siguiente número A0026 para seguir la misma serie.
            El logo, el nombre, el NIT y los datos de contacto salen de <Link href="/app/cuenta">Mi cuenta</Link>. Si estás obligado a facturar
            electrónicamente ante la DIAN, esta factura no la reemplaza: úsala si no estás obligado o como respaldo.
          </p>
          <div className="row">
            <button type="button" className="shrink" onClick={saveConfig}>Guardar configuración</button>
            <button type="button" className="ghost shrink" onClick={() => setCfgEdit(null)}>Cancelar</button>
          </div>
        </section>
      )}

      <section className="card">
        <h2>Facturar una cotización guardada</h2>
        {estimates.length === 0 ? (
          <p className="muted small">
            Guarda tus cotizaciones en el <Link href="/app/cotizador">Cotizador</Link> y aparecerán aquí para convertirlas en factura con un clic.
          </p>
        ) : (
          <p className="muted small">Elige una: se abre como factura nueva con el cliente y los productos ya llenos, y puedes editarla antes de emitir.</p>
        )}
        {estimates.slice(0, showAllEst ? undefined : 8).map((q) => {
          const done = invoicedBy(q.id);
          return (
            <div className="check-row" key={q.id} style={{ flexWrap: 'wrap' }}>
              <span className="grow" style={{ minWidth: 180 }}>
                <strong>{q.number}</strong> {q.title && `· ${q.title} `}<span className="muted small">· {customerName(q.customer_id)}</span>
              </span>
              {done ? <span className="badge">Facturada {done.number}</span> : <span className={`badge ${q.status === 'Aprobada' ? '' : 'warn'}`}>{q.status}</span>}
              <span className="num">{money(Number(q.total))}</span>
              <Link href={`/app/cotizador?id=${q.id}`} className="btn ghost">Editar</Link>
              <button type="button" className="shrink" onClick={() => loadEstimate(q)}>Facturar</button>
            </div>
          );
        })}
        {estimates.length > 8 && !showAllEst && <button type="button" className="ghost" style={{ marginTop: 8 }} onClick={() => setShowAllEst(true)}>Ver todas ({estimates.length})</button>}
      </section>

      <section className="card">
        <h2>Mis facturas</h2>
        {invoices.length === 0 ? (
          <p className="muted small">
            Aún no tienes facturas. La primera saldrá con el número <strong>{formatRangeNumber(config.next)}</strong>. También puedes
            facturar una cotización desde el <Link href="/app/cotizador">Cotizador</Link>.
          </p>
        ) : (
          <p className="muted small">Por cobrar: <strong>{money(pending)}</strong> · Siguiente número: <strong>{formatRangeNumber(config.next)}</strong></p>
        )}
        {invoices.map((i) => (
          <div className="check-row" key={i.id}>
            <button type="button" className="ghost grow" style={{ textAlign: 'left' }} onClick={() => { setOpenId(i.id); setShowDian(false); setMsg(''); }}>
              <strong>{i.number}</strong> <span className="muted small">· {String(i.issue_date).slice(0, 10)} · {i.customer.name || '—'}</span>
            </button>
            {i.dian_number || i.dian_cufe ? <span className="badge" title={i.dian_number ? `DIAN: ${i.dian_number}` : 'Emitida en la DIAN'}>DIAN ✓</span> : null}
            <span className={`badge ${i.status === 'Anulada' ? 'bad' : i.status === 'Pagada' ? '' : 'warn'}`}>{i.status === 'Emitida' ? 'Por cobrar' : i.status}</span>
            <span className="num">{money(Number(i.total))}</span>
          </div>
        ))}
      </section>
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p className="muted">Cargando…</p>}>
      <PlanGate feature="save" title="Facturación">
        <Facturacion />
      </PlanGate>
    </Suspense>
  );
}
