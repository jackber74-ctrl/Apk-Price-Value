import { describe, expect, it } from 'vitest';
import { buildDianExport, dianExportText, nitDv, paymentMeansCode, splitDoc } from '../src/lib/dian-export';
import type { SalesInvoice } from '../src/lib/sales-invoice';

const inv = (p: Partial<SalesInvoice> = {}): SalesInvoice => ({
  id: 1, estimate_id: null, customer_id: null,
  customer: { name: 'Tienda XYZ SAS', doc: '900123456', phone: '3001234567', email: 'x@y.co', address: 'Cra 1 # 2-3' },
  seller: { name: 'Moranta', doc: '123', phone: '', email: '', address: '', regime: 'responsable', resolution: '', footer: '' },
  prefix: 'A', seq: 26, number: 'A26', issue_date: '2026-11-30', due_date: '2026-12-30', payment_form: 'Crédito', payment_means: 'Transferencia',
  items: [
    { id: 'a', name: 'Caja regalo', desc: 'Mediana', kind: 'Producto', qty: 2, price: 50000, quote_id: null },
    { id: 'b', name: 'Envío', desc: '', kind: 'Servicio', qty: 1, price: 10000, quote_id: null },
    { id: 'c', name: '  ', desc: '', kind: 'Producto', qty: 1, price: 0, quote_id: null },
  ],
  discount_pct: 10, iva_pct: 19, subtotal: 110000, discount: 11000, iva: 18810, total: 117810, paid: 0, notes: 'Gracias',
  status: 'Emitida', void_reason: '', created_at: '', ...p,
});

describe('documento del cliente', () => {
  it('calcula el DV del NIT', () => {
    expect(nitDv('900123456')).toBe('8');
    expect(nitDv('800197268')).toBe('4'); // NIT de la DIAN
  });
  it('reconoce NIT, cédula y consumidor final', () => {
    expect(splitDoc('900.123.456-8')).toMatchObject({ type: '31 - NIT', number: '900123456', dv: '8' });
    expect(splitDoc('1020304050')).toMatchObject({ type: '13 - Cédula de ciudadanía', dv: '' });
    expect(splitDoc('222222222222').person).toContain('consumidor final');
  });
});

describe('exportar para la DIAN', () => {
  it('mapea forma y medio de pago a los códigos de la DIAN', () => {
    const e = buildDianExport(inv());
    const doc = e.sections[0].fields;
    expect(doc.find((f) => f.label === 'Forma de pago')?.value).toBe('2 - Crédito');
    expect(doc.find((f) => f.label === 'Fecha de vencimiento')?.value).toBe('2026-12-30');
    expect(paymentMeansCode('Efectivo')).toBe('10 - Efectivo');
  });
  it('arma las líneas sin las vacías, con descuento e IVA por línea', () => {
    const e = buildDianExport(inv());
    expect(e.items).toHaveLength(2);
    expect(e.items[0]).toMatchObject({ description: 'Caja regalo - Mediana', qty: 2, unitPrice: 50000, lineBase: 90000, lineIva: 17100, lineTotal: 107100 });
    expect(e.totals.find((f) => f.label.startsWith('Total'))?.value).toBe('117810');
  });
  it('de contado no pide vencimiento y el texto marca lo que falta', () => {
    const e = buildDianExport(inv({ payment_form: 'Contado', customer: { name: 'Ana', doc: '52000111', phone: '', email: '', address: '' } }));
    expect(e.sections[0].fields.some((f) => f.label === 'Fecha de vencimiento')).toBe(false);
    const t = dianExportText(e);
    expect(t).toContain('Correo electrónico: (completar)');
    expect(t.indexOf('Datos del documento')).toBeLessThan(t.indexOf('adquiriente'));
  });
});
