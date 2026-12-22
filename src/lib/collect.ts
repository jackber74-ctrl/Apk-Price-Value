// Cobros: mensajes de recordatorio y estado de cuenta listos para WhatsApp o correo. Puro, sin base de datos.

export type CollectInvoice = { number: string; issue_date: string; due_date: string; total: number; paid: number };

const fmt = (n: number) => `$ ${Math.round(n).toLocaleString('es-CO')}`;
const fdate = (d: string) => {
  const [y, m, day] = d.slice(0, 10).split('-');
  return `${day}/${m}/${y}`;
};

/** Número de WhatsApp en formato internacional (Colombia por defecto): 300 123 4567 -> 573001234567. */
export function waNumber(phone: string) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 10 && d.startsWith('3')) return `57${d}`;
  if (d.length === 12 && d.startsWith('57')) return d;
  return d.length >= 11 ? d : '';
}

export function waLink(phone: string, text: string) {
  const n = waNumber(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}

export function mailLink(email: string, subject: string, text: string) {
  return `mailto:${encodeURIComponent(email ?? '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
}

/** Recordatorio amable de una factura: cambia el tono si ya está vencida. */
export function reminderText(o: { customer: string; business: string; inv: CollectInvoice; today: string; payInfo?: string }) {
  const saldo = o.inv.total - o.inv.paid;
  const first = (o.customer || '').trim().split(/\s+/)[0] || '';
  const days = Math.round((Date.parse(o.today) - Date.parse(o.inv.due_date.slice(0, 10))) / 86400000);
  const when = days > 0 ? `venció el ${fdate(o.inv.due_date)} (hace ${days} día${days === 1 ? '' : 's'})` : days === 0 ? 'vence hoy' : `vence el ${fdate(o.inv.due_date)}`;
  const lines = [
    `Hola${first ? ` ${first}` : ''}, te saluda ${o.business || 'tu proveedor'}.`,
    `Te recuerdo la factura ${o.inv.number} por ${fmt(saldo)}${o.inv.paid > 0 ? ` (saldo de un total de ${fmt(o.inv.total)})` : ''}, que ${when}.`,
    o.payInfo ? `Puedes pagar así: ${o.payInfo}` : '',
    'Cuando pagues, envíame el comprobante por aquí. ¡Gracias!',
  ];
  return lines.filter(Boolean).join('\n');
}

/** Estado de cuenta de un cliente: todas sus facturas pendientes con el total. */
export function statementText(o: { customer: string; business: string; invoices: CollectInvoice[]; today: string; payInfo?: string }) {
  const pend = o.invoices.filter((i) => i.total - i.paid > 0.5);
  const total = pend.reduce((a, i) => a + i.total - i.paid, 0);
  const first = (o.customer || '').trim().split(/\s+/)[0] || '';
  const rows = pend.map((i) => `• ${i.number} del ${fdate(i.issue_date)}: ${fmt(i.total - i.paid)}${i.due_date.slice(0, 10) < o.today ? ' (vencida)' : ` (vence ${fdate(i.due_date)})`}`);
  return [
    `Hola${first ? ` ${first}` : ''}, te saluda ${o.business || 'tu proveedor'}. Este es tu estado de cuenta al ${fdate(o.today)}:`,
    ...rows,
    `Total pendiente: ${fmt(total)}`,
    o.payInfo ? `Puedes pagar así: ${o.payInfo}` : '',
    '¡Gracias por tu confianza!',
  ].filter(Boolean).join('\n');
}
