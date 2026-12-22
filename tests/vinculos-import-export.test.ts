import { describe, expect, it } from 'vitest';
import { mapFixedCosts, mapProducts, mapSales, mapSupplies, parseRate } from '../src/lib/data-io';
import { cleanDoc, customerPerson, samePerson, thirdPerson } from '../src/lib/links';
import { buildPdf, winAnsi } from '../src/lib/pdf';
import { saleLines } from '../src/lib/data-import';
import { DEFAULT_SETTINGS } from '../src/lib/acc/core';
import { signBackup } from '../src/lib/backup';

describe('directorio único', () => {
  it('reconoce a la misma persona por documento o, sin documento, por nombre', () => {
    expect(samePerson({ name: 'Laura', doc: '1.020.304' }, { name: 'Laura Gómez', doc: '1020304' })).toBe(true);
    expect(samePerson({ name: 'Laura', doc: '1' }, { name: 'Laura', doc: '2' })).toBe(false);
    expect(samePerson({ name: '  laura   gómez ' }, { name: 'Laura Gómez', doc: '999' })).toBe(true);
    expect(cleanDoc('900.123.456-7')).toBe('9001234567');
  });
  it('traduce el tipo de persona entre cotizador y contabilidad', () => {
    expect(thirdPerson('juridica')).toBe('juridica');
    expect(thirdPerson('natural', 'natural_no_declarante')).toBe('natural_no_declarante');
    expect(thirdPerson('natural', 'juridica')).toBe('natural_declarante');
    expect(customerPerson('natural_declarante')).toBe('natural');
  });
});

describe('importar datos del negocio', () => {
  it('productos: columnas en cualquier orden, sin repetidos', () => {
    const r = mapProducts([
      ['Precio de venta', 'Nombre', 'Tipo', 'IVA %', 'Cantidad en inventario', 'Costo unitario'],
      ['35.000', 'Vela 200 g', 'Producto', '19', '25', '12.500'],
      ['450000', 'Decoración', 'servicio', '', '', ''],
      ['1', 'vela 200 G', '', '', '', ''],
    ]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ name: 'Vela 200 g', current_price: 35000, iva_pct: 0.19, stock: 25, unit_cost: 12500, kind: 'Producto' });
    expect(r.rows[1]).toMatchObject({ kind: 'Servicio', iva_pct: null });
    expect(r.errors[0]).toMatch(/repetido/);
  });
  it('insumos y gastos fijos', () => {
    const s = mapSupplies([['Nombre', 'Proveedor', 'Cantidad', 'Unidad', 'Precio', 'Merma %'], ['Cera', 'Ceras SAS', '5000', 'g', '95.000', '3']]);
    expect(s.rows[0]).toMatchObject({ supplier: 'Ceras SAS', qty: 5000, unit: 'g', price: 95000, waste_pct: 0.03 });
    const g = mapFixedCosts([['Nombre', 'Valor', 'Frecuencia', 'Obligatorio'], ['Arriendo', '800.000', 'mensual', 'Sí'], ['Dominio', '90000', 'Anual', 'no']]);
    expect(g.rows).toEqual([
      { name: 'Arriendo', category: '', amount: 800000, frequency: 'Mensual', mandatory: true },
      { name: 'Dominio', category: '', amount: 90000, frequency: 'Anual', mandatory: false },
    ]);
    expect(parseRate('0,19')).toBe(0.19);
  });
  it('ventas históricas: total con IVA, huella estable y validación', () => {
    const r = mapSales([
      ['Fecha', 'Número', 'Cliente', 'Total', 'IVA', 'Medio de pago', 'Pagada'],
      ['05/10/2026', 'A20', 'Laura', '119.000', '19.000', 'Nequi', 'Sí'],
      ['2026-10-06', '', 'Pedro', '50000', '', '', 'No'],
      ['2026-10-06', '', 'Pedro', '50000', '', '', 'No'],
      ['fecha mala', '', '', '1', '', '', ''],
    ]);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ date: '2026-10-05', key: 'n:a20', base: 100000, iva: 19000, total: 119000, means: 'Nequi / Daviplata', paid: true });
    expect(r.rows[1]).toMatchObject({ paid: false, means: 'Efectivo' });
    expect(r.errors).toHaveLength(2);
  });
  it('la venta histórica cuadra: pagada va a caja, sin pagar a clientes', () => {
    const [paid, unpaid] = mapSales([['Fecha', 'Total', 'IVA', 'Pagada', 'Medio de pago'], ['2026-10-05', '119000', '19000', 'si', 'Transferencia'], ['2026-10-06', '50000', '', 'no', '']]).rows;
    const a = saleLines(paid, DEFAULT_SETTINGS, null);
    expect(a.map((l) => [l.account_code, l.debit, l.credit])).toEqual([['111005', 119000, 0], ['413595', 0, 100000], ['240805', 0, 19000]]);
    const b = saleLines(unpaid, DEFAULT_SETTINGS, 7);
    expect(b[0]).toMatchObject({ account_code: '130505', third_id: 7, debit: 50000 });
  });
});

describe('PDF', () => {
  it('arma un PDF válido con acentos y varias páginas', () => {
    const rows = Array.from({ length: 120 }, (_, i) => [`Cuenta ${i}`, 'Compañía (año)', i * 1000.5]);
    const pdf = buildPdf('Paquete', [{ title: 'Balance de prueba', subtitle: 'Del 01/01/2026', columns: [{ label: 'Código' }, { label: 'Nombre' }, { label: 'Saldo', money: true }], rows }]);
    const text = String.fromCharCode(...pdf.slice(0, 9));
    expect(text).toBe('%PDF-1.4\n');
    const all = Array.from(pdf, (b) => String.fromCharCode(b)).join('');
    expect(all).toContain('/Count 3');
    expect(all).toContain('(Compa\\361\\355a \\(a\\361o\\)) Tj');
    const xref = Number(/startxref\n(\d+)/.exec(all)![1]);
    expect(all.slice(xref, xref + 4)).toBe('xref');
    expect(winAnsi('é€→')).toEqual([0xe9, 0x80, 0x2d, 0x3e]);
  });
});

describe('copia de seguridad', () => {
  it('la firma cambia si se toca un dato', () => {
    const b = { format: 'x', version: 1, user_id: 1, created_at: '2026-12-22', data: { customers: [{ id: 1, name: 'Ana' }] } };
    const sig = signBackup(b, 'k'.repeat(32));
    expect(signBackup(JSON.parse(JSON.stringify(b)), 'k'.repeat(32))).toBe(sig);
    expect(signBackup({ ...b, data: { customers: [{ id: 1, name: 'Anа' }] } }, 'k'.repeat(32))).not.toBe(sig);
  });
});
