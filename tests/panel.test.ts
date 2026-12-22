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
