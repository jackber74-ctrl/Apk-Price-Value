'use client';
import { useMemo, useState } from 'react';
import { api } from '@/lib/client';
import { money } from '@/lib/format';
import type { SalesInvoice } from '@/lib/sales-invoice';
import { buildDianExport, dianExportText, itemText } from '@/lib/dian-export';

/** Copia al portapapeles; si el navegador no deja (http o permisos), usa un textarea temporal. */
async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.appendChild(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

const PORTAL = 'https://micrositios.dian.gov.co/sistema-de-facturacion-electronica/facturacion-gratuita-dian/';

export default function DianExportPanel({ invoice, onSaved }: { invoice: SalesInvoice; onSaved: (row: SalesInvoice) => void }) {
  const data = useMemo(() => buildDianExport(invoice), [invoice]);
  const [copied, setCopied] = useState('');
  const [num, setNum] = useState(invoice.dian_number ?? '');
  const [cufe, setCufe] = useState(invoice.dian_cufe ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function doCopy(key: string, text: string) {
    if (await copy(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? '' : c)), 1500);
    }
  }
  const CopyBtn = ({ k, text }: { k: string; text: string }) => (
    <button type="button" className="ghost shrink" disabled={!text} onClick={() => doCopy(k, text)} aria-label="Copiar">
      {copied === k ? '✓ Copiado' : 'Copiar'}
    </button>
  );

  async function save(clear = false) {
    setBusy(true);
    setMsg('');
    try {
      const { row } = await api<{ row: SalesInvoice }>(`/api/facturas/${invoice.id}`, {
        method: 'PATCH',
        body: { dian: clear ? { number: '', cufe: '' } : { number: num, cufe } },
      });
      onSaved(row);
      if (clear) {
        setNum('');
        setCufe('');
      }
      setMsg(clear ? 'Se quitó la marca de factura electrónica.' : 'Guardado: esta factura quedó marcada como emitida en la DIAN.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card no-print">
      <h2>Exportar para facturación electrónica</h2>
      <p className="muted small">
        Datos de esta factura en el orden del <a href={PORTAL} target="_blank" rel="noreferrer">Facturador Gratuito de la DIAN</a>. Copia cada
        campo y pégalo en el formulario, o copia todo junto para tenerlo a la mano. Lo que está vacío no se guarda en la factura simple: complétalo en el portal.
      </p>
      <div className="row" style={{ marginBottom: 8 }}>
        <button type="button" onClick={() => doCopy('all', dianExportText(data))}>{copied === 'all' ? '✓ Todo copiado' : 'Copiar todo'}</button>
      </div>

      {data.sections.map((s) => (
        <div key={s.title} style={{ marginTop: 12 }}>
          <h3 style={{ margin: '6px 0' }}>{s.title}</h3>
          {s.fields.map((f) => (
            <div className="check-row" key={f.label} style={{ alignItems: 'center' }}>
              <div className="grow">
                <span className="muted small">{f.label}</span>
                <div><strong>{f.value || <span className="muted">(completar en el portal)</span>}</strong></div>
                {f.hint && <div className="muted small">{f.hint}</div>}
              </div>
              <CopyBtn k={`${s.title}:${f.label}`} text={f.value} />
            </div>
          ))}
        </div>
      ))}

      <h3 style={{ margin: '18px 0 6px' }}>Detalle de productos / servicios</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>#</th><th>Descripción</th><th>U/M</th><th>Cant.</th><th>Valor unitario</th><th>Desc. %</th><th>IVA %</th><th>Total</th><th></th></tr>
          </thead>
          <tbody>
            {data.items.map((i) => (
              <tr key={i.n}>
                <td>{i.code}</td>
                <td>
                  {i.description} <CopyBtn k={`d${i.n}`} text={i.description} />
                </td>
                <td>{i.unit}</td>
                <td>{i.qty} <CopyBtn k={`q${i.n}`} text={String(i.qty)} /></td>
                <td className="num">{money(i.unitPrice)} <CopyBtn k={`p${i.n}`} text={String(i.unitPrice)} /></td>
                <td>{i.discountPct}</td>
                <td>{i.ivaPct}</td>
                <td className="num">{money(i.lineTotal)}</td>
                <td><CopyBtn k={`i${i.n}`} text={itemText(i)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">El último «Copiar» de cada fila copia la línea entera. Los valores se copian sin puntos ni signo $, como los pide el portal.</p>

      <h3 style={{ margin: '18px 0 6px' }}>Datos totales</h3>
      {data.totals.map((f) => (
        <div className="kv" key={f.label}>
          <span>{f.label}</span>
          <span>
            <strong>{/^\d+$/.test(f.value) ? money(Number(f.value)) : f.value}</strong> <CopyBtn k={`t:${f.label}`} text={f.value} />
          </span>
        </div>
      ))}
      <p className="muted small">El portal calcula los totales solo; úsalos para revisar que te dé lo mismo.</p>

      <h3 style={{ margin: '18px 0 6px' }}>¿Ya la hiciste en la DIAN?</h3>
      {invoice.dian_number || invoice.dian_cufe ? (
        <div className="alert">
          Emitida en la DIAN{invoice.dian_number ? ` como ${invoice.dian_number}` : ''}
          {invoice.dian_date ? ` el ${String(invoice.dian_date).slice(0, 10)}` : ''}.
          {invoice.dian_cufe && <div className="small" style={{ wordBreak: 'break-all' }}>CUFE: {invoice.dian_cufe}</div>}
        </div>
      ) : (
        <p className="muted small">Cuando la firmes en el portal, guarda aquí su número y el CUFE para saber cuáles ya pasaste.</p>
      )}
      {invoice.status !== 'Anulada' && (
        <>
          <div className="row">
            <div className="field shrink"><label htmlFor="dnum">Número en la DIAN</label><input id="dnum" value={num} placeholder="Ej. SETP990000001" onChange={(e) => setNum(e.target.value)} /></div>
            <div className="field"><label htmlFor="dcufe">CUFE (opcional)</label><input id="dcufe" value={cufe} onChange={(e) => setCufe(e.target.value)} /></div>
          </div>
          <div className="row">
            <button type="button" disabled={busy || (!num.trim() && !cufe.trim())} onClick={() => save()}>Marcar como emitida en la DIAN</button>
            {(invoice.dian_number || invoice.dian_cufe) && (
              <button type="button" className="ghost" disabled={busy} onClick={() => save(true)}>Quitar marca</button>
            )}
          </div>
        </>
      )}
      {msg && <div className="alert" style={{ marginTop: 8 }}>{msg}</div>}
    </section>
  );
}
