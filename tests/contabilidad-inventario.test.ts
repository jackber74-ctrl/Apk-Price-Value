import { describe, expect, it } from 'vitest';
import { balanceFrom, kardexRows, normName } from '../src/lib/acc/inventory';

describe('inventario: costo promedio ponderado', () => {
  const moves = [
    { move_date: '2026-12-01', qty: 10, unit_cost: 8000, total: 80000, description: 'Saldo inicial' },
    { move_date: '2026-12-02', qty: 20, unit_cost: 9500, total: 190000, description: 'Compra' },
    { move_date: '2026-12-04', qty: -12, unit_cost: 9000, total: -108000, description: 'Venta' },
  ];

  it('calcula saldo, valor y promedio', () => {
    expect(balanceFrom(moves)).toEqual({ stock: 18, value: 162000, avg_cost: 9000 });
  });

  it('el kárdex acumula saldo y promedio en cada línea', () => {
    const k = kardexRows(moves);
    expect(k.map((r) => r.balance_qty)).toEqual([10, 30, 18]);
    expect(k[1].avg_cost).toBe(9000);
    expect(k[2]).toMatchObject({ qty_in: 0, qty_out: 12, balance_value: 162000 });
  });

  it('sin unidades el promedio es cero', () => {
    expect(balanceFrom([{ qty: 5, total: 5000 }, { qty: -5, total: -5000 }])).toEqual({ stock: 0, value: 0, avg_cost: 0 });
  });

  it('compara nombres sin mayúsculas ni espacios de más', () => {
    expect(normName('  Vela   AROMÁTICA ')).toBe(normName('vela aromática'));
  });
});
