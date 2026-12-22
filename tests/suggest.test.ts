import { describe, expect, it } from 'vitest';
import { guessAccount } from '@/lib/acc/suggest';

describe('cuenta sugerida por la descripción', () => {
  it.each([
    ['Arriendo local diciembre', '512010'],
    ['Factura Enel energía', '513530'],
    ['Plan internet Claro hogar', '513595'],
    ['Envío Servientrega a Medellín', '513540'],
    ['Pauta Meta Ads campaña navidad', '523560'],
    ['Comisión Wompi ventas', '529505'],
    ['GMF 4x1000', '530595'],
    ['Honorarios contador noviembre', '511030'],
    ['Cajas de cartón y cintas para empaque', '621005'],
    ['Resma de papel', '519530'],
  ])('%s → %s', (t, code) => expect(guessAccount(t)?.code).toBe(code));
  it('sin pistas no adivina', () => expect(guessAccount('pago varios')).toBeNull());
});
