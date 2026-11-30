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
  notes: string;
  status?: string;
  void_reason?: string;
};

const fmt = (s: string) => {
  const d = new Date(String(s).slice(0, 10) + 'T12:00:00');
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-CO', { day: '2-digit', month: 'long', year: 'numeric' });
};

/**
 * Factura de venta simple (papel o PDF), con el mismo diseño de la cotización: logo y colores de Mi cuenta.
 * Lleva lo que pide el Art. 617 del Estatuto Tributario para una factura que no es electrónica.
 */
export default function SalesInvoiceDoc({ logo, brandColor, doc }: { logo: string | null; brandColor: string | null; doc: InvoiceDocData }) {
  const brand = isHex(brandColor) ? (brandColor as string) : DEFAULT_BRAND;
  const s = doc.seller;
  const c = doc.customer;
  const contact = [s.phone, s.email, s.address].filter(Boolean);
  const voided = doc.status === 'Anulada';

  return (
    <article
      className={`est-doc inv-doc${voided ? ' inv-void' : ''}`}
      style={{ ['--brand' as string]: brand, ['--brand-ink' as string]: readableOn(brand), ['--brand-soft' as string]: tint(brand, 0.92) }}
    >
      {voided && <div className="inv-stamp" aria-label="Factura anulada">ANULADA</div>}
      <header className="est-head">
        <div className="est-brand">
          {logo && <img src={logo} alt="Logo" className="est-logo" />}
          <div>
            <strong className="est-biz">{s.name || 'Mi negocio'}</strong>
            <div className="est-small">{s.doc ? `NIT / CC ${s.doc}` : 'NIT / CC —'}</div>
            <div className="est-small">{REGIMES[s.regime]}</div>
            {contact.map((x, i) => <div key={i} className="est-small">{x}</div>)}
          </div>
        </div>
        <div className="est-title">
          <div className="est-word">FACTURA DE VENTA</div>
          <div className="est-num">N.º {doc.number}</div>
        </div>
      </header>
      {s.resolution && <div className="inv-resolution">{s.resolution}</div>}

      <div className="est-meta">
        <div>
          <div className="est-label">Cliente (adquirente)</div>
          <strong>{c.name || '—'}</strong>
          <div className="est-small">{c.doc ? `NIT / CC ${c.doc}` : 'NIT / CC —'}</div>
          {[c.address, c.phone, c.email].filter(Boolean).map((x, i) => <div key={i} className="est-small">{x}</div>)}
        </div>
        <div className="est-dates">
          <div><span className="est-label">Expedición</span> {fmt(doc.issue_date)}</div>
          <div><span className="est-label">Vencimiento</span> {fmt(doc.due_date)}</div>
          <div><span className="est-label">Forma de pago</span> {doc.payment_form}</div>
          <div><span className="est-label">Medio de pago</span> {doc.payment_means}</div>
        </div>
      </div>

      <table className="est-table">
        <thead>
          <tr><th>Descripción</th><th className="r">Cant.</th><th className="r">Valor unitario</th><th className="r">Total</th></tr>
        </thead>
        <tbody>
          {doc.items.filter((i) => i.name).map((i) => (
            <tr key={i.id}>
              <td>
                <strong>{i.name}</strong>
                {i.desc && <div className="est-small">{i.desc}</div>}
              </td>
              <td className="r">{i.qty}</td>
              <td className="r">{money(i.price)}</td>
              <td className="r">{money(i.qty * i.price)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="est-bottom">
        <div className="est-notes">
          <div className="est-label">Son</div>
          <p className="inv-words">{amountInWords(doc.total)}</p>
          {doc.notes && (
            <>
              <div className="est-label" style={{ marginTop: 10, display: 'block' }}>Observaciones</div>
              <p>{doc.notes}</p>
            </>
          )}
          {voided && doc.void_reason && <p><strong>Motivo de anulación:</strong> {doc.void_reason}</p>}
        </div>
        <div className="est-totals">
          <div><span>Subtotal</span><span>{money(doc.subtotal)}</span></div>
          {doc.discount > 0 && <div><span>Descuento ({doc.discount_pct} %)</span><span>− {money(doc.discount)}</span></div>}
          {s.regime === 'responsable' && <div><span>Base gravable</span><span>{money(doc.subtotal - doc.discount)}</span></div>}
          {s.regime === 'responsable' && <div><span>IVA ({doc.iva_pct} %)</span><span>{money(doc.iva)}</span></div>}
          <div className="est-grand"><span>TOTAL</span><span>{money(doc.total)}</span></div>
        </div>
      </div>

      <div className="inv-signs">
        <div><span>Elaborada por</span></div>
        <div><span>Aceptada y recibida por (nombre, CC y fecha)</span></div>
      </div>
      <footer className="inv-foot">
        {s.footer && <p>{s.footer}</p>}
        <p>
          Esta factura de venta se asimila en todos sus efectos a una letra de cambio (Art. 774 del Código de Comercio).
          {s.regime === 'no_responsable' && ' No responsable de IVA: no se cobra IVA en esta venta.'}
        </p>
      </footer>
    </article>
  );
}
