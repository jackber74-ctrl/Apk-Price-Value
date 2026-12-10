import { describe, expect, it } from 'vitest';
import { entryProblem, pucBase } from '../src/lib/acc/core';
import { DEFAULT_TAX, agingBucket, cleanTax, purchaseTotals, suggestConcept } from '../src/lib/acc/tax';

const t = { ...DEFAULT_TAX, agente_retenedor: true, reteica_por_mil: 9.66 };
const all = { retefuente: true, reteiva: true, reteica: true };
const accounts = new Map(pucBase().map((a) => [a.code, a]));

describe('retenciones', () => {
  it('compras: 2,5 % desde 10 UVT y 3,5 % a no declarantes', () => {
    const l = [{ account: '143505', description: '', base: 1_000_000, iva_pct: 19, concept: 'compras' }];
    const c = purchaseTotals(l, t, 'natural_declarante', all);
    expect(c.iva).toBe(190_000);
    expect(c.retefuente[0]).toMatchObject({ rate: 2.5, amount: 25_000, account: '236540' });
    expect(c.reteiva).toBe(28_500);
    expect(c.reteica).toBe(9_660);
    expect(c.total).toBe(1_000_000 + 190_000 - 25_000 - 28_500 - 9_660);
    expect(c.payable).toBe('proveedores');
    expect(purchaseTotals(l, t, 'natural_no_declarante', all).retefuente[0].amount).toBe(35_000);
  });
  it('no retiene por debajo de la base mínima', () => {
    const c = purchaseTotals([{ account: '143505', description: '', base: 500_000, iva_pct: 0, concept: 'compras' }], t, 'juridica', all);
    expect(c.retefuente).toHaveLength(0);
  });
  it('honorarios: 11 % jurídica, 10 % natural, sin base mínima; se le debe a acreedores', () => {
    const l = [{ account: '511030', description: '', base: 100_000, iva_pct: 0, concept: suggestConcept('511030') }];
    expect(purchaseTotals(l, t, 'juridica', all).retefuente[0].amount).toBe(11_000);
    expect(purchaseTotals(l, t, 'natural_declarante', all).retefuente[0].amount).toBe(10_000);
    expect(purchaseTotals(l, t, 'juridica', all).payable).toBe('acreedores');
  });
  it('las tarifas se pueden cambiar', () => {
    const t2 = cleanTax({ ...t, overrides: { servicios: { rate: 6, base_uvt: 0 } } });
    const c = purchaseTotals([{ account: '513595', description: '', base: 50_000, iva_pct: 0, concept: 'servicios' }], t2, 'juridica', all);
    expect(c.retefuente[0].amount).toBe(3_000);
  });
  it('las cuentas por defecto existen en el PUC base', () => {
    for (const code of [t.proveedores, t.acreedores, t.iva_descontable, t.reteiva_account, t.reteica_account, '236540', '236525', '236515', '236530'])
      expect(accounts.get(code)?.postable, code).toBe(true);
    expect(entryProblem([], accounts)).toBeTruthy();
  });
});

describe('edades', () => {
  it('franjas de vencimiento', () => {
    expect(agingBucket('2026-12-10', '2026-12-06').bucket).toBe('por_vencer');
    expect(agingBucket('2026-11-30', '2026-12-06')).toEqual({ days: 6, bucket: 'd1_30' });
    expect(agingBucket('2026-08-01', '2026-12-06').bucket).toBe('d90');
  });
});
