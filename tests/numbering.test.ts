import { describe, expect, it } from 'vitest';
import { RANGE_MAX, formatRangeNumber, parseRangeNumber, splitRangeNumber } from '../src/lib/numbering';

describe('rango A0000 … Z9999', () => {
  it('empieza en A0000 y sigue en orden', () => {
    expect(formatRangeNumber(0)).toBe('A0000');
    expect(formatRangeNumber(1)).toBe('A0001');
    expect(formatRangeNumber(26)).toBe('A0026');
    expect(formatRangeNumber(9999)).toBe('A9999');
    expect(formatRangeNumber(10_000)).toBe('B0000');
    expect(formatRangeNumber(RANGE_MAX - 1)).toBe('Z9999');
  });
  it('lee lo que escribe la persona', () => {
    expect(parseRangeNumber('A0026')).toBe(26);
    expect(parseRangeNumber('a26')).toBe(26);
    expect(parseRangeNumber('A-26')).toBe(26);
    expect(parseRangeNumber('26')).toBe(26);
    expect(parseRangeNumber('C0100')).toBe(20_100);
    expect(parseRangeNumber('Z9999')).toBe(RANGE_MAX - 1);
    expect(parseRangeNumber('A12345')).toBeNull();
    expect(parseRangeNumber('COT-0001')).toBeNull();
    expect(parseRangeNumber('')).toBeNull();
    expect(parseRangeNumber(-1)).toBeNull();
  });
  it('ida y vuelta para todo el rango', () => {
    for (const i of [0, 7, 9999, 10_000, 123_456, RANGE_MAX - 1]) expect(parseRangeNumber(formatRangeNumber(i))).toBe(i);
  });
  it('separa letra y consecutivo para guardar la factura', () => {
    expect(splitRangeNumber(10_005)).toEqual({ prefix: 'B', seq: 5, number: 'B0005' });
  });
});
