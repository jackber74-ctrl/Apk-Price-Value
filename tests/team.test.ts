import { describe, expect, it } from 'vitest';
import { activityLabel, activityRef, roleAllows } from '../src/lib/team-core';

describe('permisos por rol', () => {
  it('nadie salvo el dueño maneja el equipo, el plan ni las llaves de la API', () => {
    for (const r of ['admin', 'contador', 'vendedor'] as const) {
      expect(roleAllows(r, 'POST', '/api/equipo')).toBe(false);
      expect(roleAllows(r, 'POST', '/api/billing/checkout')).toBe(false);
      expect(roleAllows(r, 'GET', '/api/contabilidad/api-tokens')).toBe(false);
    }
  });
  it('el vendedor vende pero no ve utilidades ni contabilidad', () => {
    expect(roleAllows('vendedor', 'POST', '/api/facturas')).toBe(true);
    expect(roleAllows('vendedor', 'POST', '/api/pos')).toBe(true);
    expect(roleAllows('vendedor', 'POST', '/api/data/estimates')).toBe(true);
    expect(roleAllows('vendedor', 'GET', '/api/data/products')).toBe(true);
    expect(roleAllows('vendedor', 'PUT', '/api/data/products/3')).toBe(false);
    expect(roleAllows('vendedor', 'GET', '/api/panel')).toBe(false);
    expect(roleAllows('vendedor', 'GET', '/api/contabilidad/informes')).toBe(false);
    expect(roleAllows('vendedor', 'PUT', '/api/account/profile')).toBe(false);
  });
  it('el contador lee todo y solo escribe en contabilidad', () => {
    expect(roleAllows('contador', 'GET', '/api/panel')).toBe(true);
    expect(roleAllows('contador', 'POST', '/api/contabilidad/asientos')).toBe(true);
    expect(roleAllows('contador', 'POST', '/api/data/acc_thirds')).toBe(true);
    expect(roleAllows('contador', 'POST', '/api/facturas')).toBe(false);
    expect(roleAllows('contador', 'POST', '/api/contabilidad/contador')).toBe(false);
    expect(roleAllows('contador', 'GET', '/api/account/export')).toBe(false);
  });
  it('el administrador hace todo menos restaurar copias o tocar la cuenta del dueño', () => {
    expect(roleAllows('admin', 'POST', '/api/facturas')).toBe(true);
    expect(roleAllows('admin', 'GET', '/api/respaldo')).toBe(true);
    expect(roleAllows('admin', 'POST', '/api/respaldo')).toBe(false);
    expect(roleAllows('admin', 'DELETE', '/api/account')).toBe(false);
    expect(roleAllows('admin', 'PUT', '/api/account/profile')).toBe(true);
  });
});

describe('actividad', () => {
  it('describe las acciones en palabras', () => {
    expect(activityLabel('POST', '/api/facturas')).toBe('Emitió una factura');
    expect(activityLabel('DELETE', '/api/contabilidad/asientos/7')).toBe('Anuló un comprobante contable');
    expect(activityLabel('PUT', '/api/data/fixed_costs/2')).toBe('Editó un gasto fijo');
    expect(activityLabel('POST', '/api/algo/nuevo')).toBe('Creó o ejecutó en algo › nuevo');
    expect(activityRef('/api/facturas/12')).toBe('12');
    expect(activityRef('/api/facturas')).toBe('');
  });
});
