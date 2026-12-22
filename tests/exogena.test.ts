import { describe, expect, it } from 'vitest';
import { concept1001, nitDv, splitName } from '@/lib/acc/exogena';

describe('exógena', () => {
  it('dígito de verificación del NIT', () => {
    expect(nitDv('800197268')).toBe('4'); // DIAN
    expect(nitDv('900.123.456')).toBe('8');
  });
  it('nombres', () => {
    expect(splitName('Ana María Ruiz Gómez', 'CC')).toEqual({ ap1: 'RUIZ', ap2: 'GÓMEZ', n1: 'ANA', n2: 'MARÍA', razon: '' });
    expect(splitName('Moranta SAS', 'NIT').razon).toBe('MORANTA SAS');
  });
  it('conceptos', () => {
    expect(concept1001('512010')).toBe('5005');
    expect(concept1001('511030')).toBe('5002');
    expect(concept1001('513530')).toBe('5004');
    expect(concept1001('621005')).toBe('5007');
  });
});
