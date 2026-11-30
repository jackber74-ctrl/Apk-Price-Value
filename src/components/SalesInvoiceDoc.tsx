import { money } from '@/lib/format';
import { DEFAULT_BRAND, isHex, readableOn, tint } from '@/lib/brand';
import type { EstimateItem } from '@/lib/estimate';
import { REGIMES, amountInWords, type InvoiceParty, type InvoiceSeller } from '@/lib/sales-invoice';

export type InvoiceDocData = {
  number: string;
  seller: InvoiceSeller;
  customer: InvoiceParty;
  issue_date: string;
  due_date: string;
  payment_form: string;
  payment_means: string;
  items: EstimateItem[];
  discount_pct: number;
  iva_pct: number;
  subtotal: number;
  discount: number;
  iva: number;
  total: number;
  paid: number;
  notes: string;
  status?: string;
  void_reason?: string;
};

const qty = (v: number) => String(Number(v)).replace('.', ',');

/**
 * Factura de venta simple (papel o PDF). El diseño sigue la factura que ya usa Moranta (barras de color arriba y abajo,
 * «Factura» grande, «Facturar a», Cant. primero, Total y Pagado), con el logo y el color de Mi cuenta, y le suma lo que
 * pide el Art. 617 del Estatuto Tributario: NIT de las dos partes, consecutivo, fecha, IVA discriminado y total.
 */
export default function SalesInvoiceDoc({ logo, brandColor, doc }: { logo: string | null; brandColor: string | null; doc: InvoiceDocData }) {
  const brand = isHex(brandColor) ? (brandColor as string) : DEFAULT_BRAND;
  const s = doc.seller;
  const c = doc.customer;
  const voided = doc.status === 'Anulada';
  const paid = Math.min(Math.max(Number(doc.paid) || 0, 0), doc.total);
  const balance = doc.total - paid;
  const sameDay = String(doc.due_date).slice(0, 10) === String(doc.issue_date).slice(0, 10);

  return (
    <article
      className={`inv-doc${voided ? ' inv-void' : ''}`}
      style={{ ['--brand' as string]: brand, ['--brand-ink' as string]: readableOn(brand), ['--brand-soft' as string]: tint(brand, 0.92) }}
    >
      <div className="inv-bar" />
      <div className="inv-body">
        {voided && <div className="inv-stamp" aria-label="Factura anulada">ANULADA</div>}
        <div className="inv-word">Factura de venta</div>

        <header className="inv-head">
          <div className="inv-brand">
            {logo && <img src={logo} alt="Logo" className="inv-logo" />}
            <div>
              <div className="inv-biz">{s.name || 'Mi negocio'}</div>
              <div className="inv-small">{s.doc ? `NIT / CC ${s.doc}` : 'NIT / CC —'} · {REGIMES[s.regime]}</div>
              {[s.address, [s.phone, s.email].filter(Boolean).join(' · ')].filter(Boolean).map((x, i) => (
                <div key={i} className="inv-small">{x}</div>
              ))}
            </div>
          </div>
          <dl className="inv-meta">
            <dt>Fecha:</dt><dd>{String(doc.issue_date).slice(0, 10)}</dd>
            <dt>Nº de factura:</dt><dd><strong>{doc.number}</strong></dd>
            {!sameDay && (<><dt>Vence:</dt><dd>{String(doc.due_date).slice(0, 10)}</dd></>)}
            <dt>Forma de pago:</dt><dd>{doc.payment_form}</dd>
            <dt>Medio de pago:</dt><dd>{doc.payment_means}</dd>
          </dl>
        </header>

        <section className="inv-to">
          <div className="inv-label">Facturar a</div>
          <div className="inv-cust">{c.name || '—'}</div>
          <div className="inv-small">{c.doc ? `NIT / CC ${c.doc}` : 'NIT / CC —'}</div>
          {[c.address, [c.phone, c.email].filter(Boolean).join(' · ')].filter(Boolean).map((x, i) => <div key={i} className="inv-small">{x}</div>)}
        </section>

        <table className="inv-table">
          <thead>
            <tr><th className="c">Cant.</th><th>Descripción</th><th className="r">Precio unitario</th><th className="r">Total</th></tr>
          </thead>
          <tbody>
            {doc.items.filter((i) => i.name).map((i) => (
              <tr key={i.id}>
                <td className="c">{qty(i.qty)}</td>
                <td>
                  {i.name}
                  {i.desc && <div className="inv-small">{i.desc}</div>}
                </td>
                <td className="r">{money(i.price)}</td>
                <td className="r">{money(i.qty * i.price)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="inv-spacer" />

        <div className="inv-bottom">
          <div className="inv-notes">
            <div className="inv-label">Son</div>
            <p className="inv-words">{amountInWords(doc.total)}</p>
            {doc.notes && (<><div className="inv-label">Observaciones</div><p>{doc.notes}</p></>)}
            {voided && doc.void_reason && <p><strong>Motivo de anulación:</strong> {doc.void_reason}</p>}
          </div>
          <div className="inv-totals">
            {(doc.discount > 0 || s.regime === 'responsable') && <div><span>Subtotal</span><span>{money(doc.subtotal)}</span></div>}
            {doc.discount > 0 && <div><span>Descuento ({doc.discount_pct} %)</span><span>− {money(doc.discount)}</span></div>}
            {s.regime === 'responsable' && <div><span>Base gravable</span><span>{money(doc.subtotal - doc.discount)}</span></div>}
            {s.regime === 'responsable' && <div><span>IVA ({doc.iva_pct} %)</span><span>{money(doc.iva)}</span></div>}
            <div className="inv-grand"><span>Total</span><span>{money(doc.total)}</span></div>
            <div><span>Pagado</span><span>{money(paid)}</span></div>
            {balance > 0 && !voided && <div className="inv-due"><span>Saldo pendiente</span><span>{money(balance)}</span></div>}
          </div>
        </div>

        <div className="inv-signs">
          <div>Elaborada por</div>
          <div>Aceptada y recibida por (nombre, CC y fecha)</div>
        </div>

        <footer className="inv-foot">
          {s.footer && <p className="inv-thanks">{s.footer}</p>}
          {s.resolution && <p>{s.resolution}</p>}
          <p>
            {s.regime === 'no_responsable' ? 'No responsable de IVA: esta venta no causa IVA. ' : ''}
            Esta factura de venta se asimila en todos sus efectos a una letra de cambio (Art. 774 del Código de Comercio).
          </p>
        </footer>
      </div>
      <div className="inv-bar" />
    </article>
  );
}
