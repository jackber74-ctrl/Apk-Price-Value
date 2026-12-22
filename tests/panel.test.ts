import { describe, expect, it } from 'vitest';
import { breakEvenSales, lastMonths, marginAlerts, realMargin } from '@/lib/panel-core';

describe('panel financiero', () => {
  it('últimos meses cruzan el año', () => {
    expect(lastMonths('2026-02-15', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });
  it('punto de equilibrio', () => {
    expect(breakEvenSales(1_470_000, 0.3)).toBe(4_900_000);
    expect(breakEvenSales(1000, 0)).toBeNull();
    expect(breakEvenSales(1000, null)).toBeNull();
  });
  it('margen real necesita costo', () => {
    expect(realMargin(1000, 600)).toBeCloseTo(0.4);
    expect(realMargin(1000, 0)).toBeNull();
  });
  it('alerta de margen con el insumo que subió', () => {
    const a = marginAlerts([
      { name: 'Caja', target: 0.3, atCurrent: 0.22, hasPrice: true },
      { name: 'Vela', target: 0.3, atCurrent: 0.295, hasPrice: true },
      { name: 'Sin precio', target: 0.3, atCurrent: -1, hasPrice: false },
    ], new Map([['Caja', ['Cartón (+20,0 %)']]]));
    expect(a).toHaveLength(1);
    expect(a[0].title).toContain('Caja');
    expect(a[0].detail).toContain('Cartón');
    expect(a[0].level).toBe('media');
  });
});

import { insights } from '@/lib/panel-core';
describe('¿cómo voy?', () => {
  it('proyecta el mes, el equilibrio y la cartera', () => {
    const r = insights({
      today: '2026-12-10', ventasMes: 1_000_000, ventasMesPasado: 2_000_000, equilibrio: 2_500_000,
      cartera: 300_000, vencido: 100_000, topDeudor: { name: 'Ana', saldo: 100_000 }, caja: 50_000, porPagar: 200_000,
      topCliente: { name: 'Ana', total: 900_000 }, topProducto: null, peorMargen: null,
    });
    const t = r.map((x) => x.text).join('\n');
    expect(t).toContain('unos $ 3.100.000');
    expect(t).toContain('55 % más');
    expect(t).toContain('hacia el día 25');
    expect(t).toContain('$ 100.000 vencidos');
    expect(t).toContain('te faltan $ 150.000');
  });
});
