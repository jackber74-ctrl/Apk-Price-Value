import { describe, expect, it } from 'vitest';
import { CHANNEL_PRESETS, channelCosts, channelPrice, presetChannels, priceByChannel, profitAt, type Channel } from '../src/lib/channels';
import { costChanges, underMarginProducts, type PriceChange } from '../src/lib/margin-alerts';
import { computeProducts, type AdvancedData } from '../src/lib/advanced';
import { DEFAULT_SETTINGS } from '../src/lib/pricing';

const ch = (c: Partial<Channel>): Channel => ({ id: 1, name: 'x', commission: 0, fixed_fee: 0, extra_cost: 0, fee_iva: false, active: true, ...c });
const base = { unitCost: 10000, margin: 0.3, ivaRate: 0, roundTo: 0, ivaResponsable: false };

describe('precio por canal', () => {
  it('sin comisión el precio es costo / (1 − margen)', () => {
    const r = channelPrice(base, ch({}));
    expect(r.priceNoTax).toBeCloseTo(10000 / 0.7, 6);
    expect(r.finalPrice).toBe(Math.round(10000 / 0.7));
    expect(r.realMargin).toBeCloseTo(0.3, 4);
  });

  it('suma el IVA de la comisión si no eres responsable de IVA', () => {
    expect(channelCosts(ch({ commission: 0.1, fixed_fee: 1000, fee_iva: true }), false)).toEqual({ commission: 0.1 * 1.19, perSale: 1190 });
    expect(channelCosts(ch({ commission: 0.1, fixed_fee: 1000, fee_iva: true }), true)).toEqual({ commission: 0.1, perSale: 1000 });
  });

  it('el cobro fijo y el costo extra van al costo y la comisión reemplaza la general', () => {
    const r = channelPrice(base, ch({ commission: 0.13, fixed_fee: 500, extra_cost: 2000 }));
    expect(r.priceNoTax).toBeCloseTo(12500 / (1 - 0.3 - 0.13), 6);
    // Con ese precio se gana exactamente el 30 % del precio.
    expect(r.profit / r.finalPrice).toBeCloseTo(0.3, 4);
  });

  it('dice cuánto ganas cobrando el mismo precio en un canal caro', () => {
    const at = profitAt(15000, base, ch({ commission: 0.2 }));
    expect(at.profit).toBeCloseTo(15000 * 0.8 - 10000, 6);
    expect(profitAt(12000, base, ch({ commission: 0.2 })).profit).toBeLessThan(0);
  });

  it('solo muestra canales activos y redondea como la calculadora', () => {
    const rows = priceByChannel({ ...base, roundTo: 500 }, [ch({ id: 1 }), ch({ id: 2, active: false })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].finalPrice % 500).toBe(0);
  });

  it('los canales de ejemplo tienen ids negativos y todos dan precio', () => {
    const p = presetChannels();
    expect(p).toHaveLength(CHANNEL_PRESETS.length);
    expect(p.every((c) => c.id < 0)).toBe(true);
    expect(priceByChannel(base, p).every((r) => r.ok)).toBe(true);
  });

  it('avisa si margen + comisión pasan del 100 %', () => {
    expect(channelPrice({ ...base, margin: 0.8 }, ch({ commission: 0.25 })).ok).toBe(false);
  });
});

function sample(): AdvancedData {
  return {
    settings: { ...DEFAULT_SETTINGS, commission: 0, round_to: 0 },
    supplies: [
      { id: 1, name: 'Tela', unit: 'm', price: 12000, qty: 1, iva_pct: 0, waste_pct: 0, supplier_id: null, url: '', price_date: '', presentation: '', category: '' },
      { id: 2, name: 'Hilo', unit: 'und', price: 1000, qty: 1, iva_pct: 0, waste_pct: 0, supplier_id: null, url: '', price_date: '', presentation: '', category: '' },
    ],
    workers: [], equipment: [], fixed: [],
    products: [
      { id: 10, name: 'Bolso', kind: 'Producto', category: '', units_month: 10, other_var_cost: 0, margin: 0.3, commission: null, iva_pct: null, current_price: 14000, competitor_price: null },
      { id: 11, name: 'Cojín', kind: 'Producto', category: '', units_month: 10, other_var_cost: 0, margin: 0.3, commission: null, iva_pct: null, current_price: null, competitor_price: null },
    ],
    recipes: [
      { id: 1, product_id: 10, supply_id: 1, qty: 1 },
      { id: 2, product_id: 11, supply_id: 1, qty: 0.5 },
      { id: 3, product_id: 11, supply_id: 2, qty: 1 },
    ],
    steps: [],
  };
}

describe('alertas de margen', () => {
  it('lista los productos con precio propio por debajo del margen y el precio para volver', () => {
    const under = underMarginProducts(computeProducts(sample()));
    // Bolso: costo 12.000, cobra 14.000 -> margen 14,3 % < 30 %. Cojín usa el sugerido y no aparece.
    expect(under.map((u) => u.result.p.name)).toEqual(['Bolso']);
    expect(under[0].suggested).toBe(Math.round(12000 / 0.7));
    expect(under[0].raise).toBe(Math.round(12000 / 0.7) - 14000);
  });

  it('compara cada producto antes y después de que subió un insumo', () => {
    const now = new Date('2026-12-25T12:00:00Z');
    const history: PriceChange[] = [
      { id: 1, supply_id: 1, old_price: 10000, new_price: 11000, old_qty: 1, new_qty: 1, changed_at: '2026-12-01T00:00:00Z' },
      { id: 2, supply_id: 1, old_price: 11000, new_price: 12000, old_qty: 1, new_qty: 1, changed_at: '2026-12-20T00:00:00Z' },
      { id: 3, supply_id: 2, old_price: 1200, new_price: 1000, old_qty: 1, new_qty: 1, changed_at: '2026-12-10T00:00:00Z' },
      { id: 4, supply_id: 2, old_price: 900, new_price: 1200, old_qty: 1, new_qty: 1, changed_at: '2026-01-01T00:00:00Z' },
    ];
    const out = costChanges(sample(), history, 90, now);
    expect(out.map((c) => c.supply.name)).toEqual(['Tela', 'Hilo']);
    const tela = out[0];
    expect(tela.unitBefore).toBe(10000);
    expect(tela.change).toBeCloseTo(0.2, 6);
    const bolso = tela.products.find((p) => p.name === 'Bolso')!;
    expect(bolso.costBefore).toBe(10000);
    expect(bolso.costAfter).toBe(12000);
    expect(bolso.marginBefore).toBeCloseTo(1 - 10000 / 14000, 6);
    expect(bolso.marginAfter).toBeCloseTo(1 - 12000 / 14000, 6);
    expect(tela.products.find((p) => p.name === 'Cojín')!.hasOwnPrice).toBe(false);
    // El cambio de enero queda fuera de los 90 días; el hilo bajó de 1.200 a 1.000.
    expect(out[1].change).toBeCloseTo(1000 / 1200 - 1, 6);
  });

  it('ignora cambios mínimos e insumos borrados', () => {
    const now = new Date('2026-12-25T12:00:00Z');
    const out = costChanges(sample(), [
      { id: 1, supply_id: 1, old_price: 11990, new_price: 12000, old_qty: 1, new_qty: 1, changed_at: '2026-12-20T00:00:00Z' },
      { id: 2, supply_id: 99, old_price: 1, new_price: 2, old_qty: 1, new_qty: 1, changed_at: '2026-12-20T00:00:00Z' },
    ], 90, now);
    expect(out).toEqual([]);
  });
});
