import { describe, expect, it } from 'vitest';
import {
  addDays, amountInWords, paidAmount, cleanConfig, cleanItems, cleanPrefix, formatInvoiceNumber, invoiceProblem, invoiceTotals, numberToWords,
} from '../src/lib/sales-invoice';

const item = (qty: number, price: number) => ({ id: 'a', name: 'Caja', desc: '', kind: 'Producto' as const, qty, price, quote_id: null });

describe('numeración', () => {
  it('pega el prefijo al número, como A25', () => {
    expect(formatInvoiceNumber('A', 26)).toBe('A26');
    expect(formatInvoiceNumber('', 12345)).toBe('12345');
    expect(formatInvoiceNumber('fe-1', 3)).toBe('FE13');
  });
  it('limpia el prefijo', () => {
    expect(cleanPrefix(' mo-rán ta123 ')).toBe('MORNTA');
  });
  it('la configuración guarda el siguiente número del rango A0000 y no acepta inválidos', () => {
    expect(cleanConfig({ next: 0 }).next).toBe(0);
    expect(cleanConfig({ next: 'A0026' }).next).toBe(26);
    expect(cleanConfig({ next: 'b0001' }).next).toBe(10_001);
    expect(cleanConfig({ next: 'hola' }).next).toBe(0);
    expect(cleanConfig({ regime: 'otro' }).regime).toBe('no_responsable');
  });
});

describe('totales', () => {
  it('no cobra IVA si el negocio no es responsable', () => {
    const t = invoiceTotals([item(2, 50000)], 10, 19, 'no_responsable');
    expect(t).toMatchObject({ subtotal: 100000, discount: 10000, iva: 0, total: 90000, iva_pct: 0 });
  });
  it('discrimina el IVA sobre la base después del descuento', () => {
    const t = invoiceTotals([item(2, 50000)], 10, 19, 'responsable');
    expect(t).toMatchObject({ base: 90000, iva: 17100, total: 107100, iva_pct: 19 });
  });
});

describe('validaciones', () => {
  it('limpia las líneas', () => {
    const [l] = cleanItems([{ name: ' Caja ', qty: '-3', price: '1500,5', kind: 'Servicio' }]);
    expect(l).toMatchObject({ name: 'Caja', qty: 0, price: 1500.5, kind: 'Servicio' });
    expect(cleanItems('nada')).toEqual([]);
  });
  it('pide NIT del negocio, cliente y líneas', () => {
    const customer = { name: 'Ana', doc: '123', phone: '', email: '', address: '' };
    expect(invoiceProblem({ customer, items: [item(1, 1)], seller: { name: 'Moranta', doc: '' } })).toMatch(/Mi cuenta/);
    expect(invoiceProblem({ customer: { ...customer, doc: '' }, items: [item(1, 1)], seller: { name: 'M', doc: '1' } })).toMatch(/cédula del cliente/);
    expect(invoiceProblem({ customer, items: [], seller: { name: 'M', doc: '1' } })).toMatch(/al menos/);
    expect(invoiceProblem({ customer, items: [item(1, 1)], seller: { name: 'M', doc: '1' } })).toBeNull();
  });
  it('lo pagado queda entre 0 y el total', () => {
    expect(paidAmount(undefined, 11200, 'Contado')).toBe(11200);
    expect(paidAmount('', 11200, 'Crédito')).toBe(0);
    expect(paidAmount(5000, 11200, 'Crédito')).toBe(5000);
    expect(paidAmount(99999, 11200, 'Crédito')).toBe(11200);
    expect(paidAmount(-3, 11200, 'Contado')).toBe(0);
  });
  it('suma días a una fecha', () => {
    expect(addDays('2026-11-30', 30)).toBe('2026-12-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('valor en letras', () => {
  it.each([
    [0, 'cero'],
    [1, 'uno'],
    [16, 'dieciséis'],
    [21, 'veintiuno'],
    [45, 'cuarenta y cinco'],
    [100, 'cien'],
    [101, 'ciento uno'],
    [1000, 'mil'],
    [21000, 'veintiún mil'],
    [101500, 'ciento un mil quinientos'],
    [1000000, 'un millón'],
    [2350000, 'dos millones trescientos cincuenta mil'],
    [21000000, 'veintiún millones'],
  ])('%i -> %s', (v, w) => expect(numberToWords(v)).toBe(w));

  it('arma la frase en pesos', () => {
    expect(amountInWords(107100)).toBe('ciento siete mil cien pesos m/cte');
    expect(amountInWords(21)).toBe('veintiún pesos m/cte');
    expect(amountInWords(1)).toBe('un peso m/cte');
    expect(amountInWords(3000000)).toBe('tres millones de pesos m/cte');
  });
});
