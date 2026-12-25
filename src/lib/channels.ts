// Precio por canal de venta: un mismo producto cuesta distinto venderlo en el local, con datáfono, por link de pago,
// en Mercado Libre o por domicilios. Cada canal tiene su comisión, su cobro fijo por venta y su costo extra (envío, empaque).
import { suggestedPrice, type PriceResult } from './pricing';

export type Channel = {
  id: number;
  name: string;
  /** 0,13 = 13 % del precio sin IVA. */
  commission: number;
  /** Cobro fijo por cada venta ($). */
  fixed_fee: number;
  /** Costo extra por unidad en este canal: envío que asumes, empaque especial… ($). */
  extra_cost: number;
  /** La plataforma cobra IVA sobre su comisión y su cobro fijo. */
  fee_iva: boolean;
  active: boolean;
};

/** IVA que cobran las plataformas sobre su comisión. */
export const FEE_IVA = 0.19;

/** Canales de ejemplo. Son valores de referencia: cada quien los cambia por los de su contrato o categoría. */
export const CHANNEL_PRESETS: Omit<Channel, 'id'>[] = [
  { name: 'Venta directa (efectivo o transferencia)', commission: 0, fixed_fee: 0, extra_cost: 0, fee_iva: false, active: true },
  { name: 'Datáfono', commission: 0.03, fixed_fee: 0, extra_cost: 0, fee_iva: true, active: true },
  { name: 'Link de pago o pasarela', commission: 0.03, fixed_fee: 800, extra_cost: 0, fee_iva: true, active: true },
  { name: 'Mercado Libre', commission: 0.13, fixed_fee: 0, extra_cost: 0, fee_iva: true, active: true },
  { name: 'Domicilios (Rappi y similares)', commission: 0.2, fixed_fee: 0, extra_cost: 0, fee_iva: true, active: true },
];

/** Canales en memoria para quien no puede guardar (ids negativos: nunca chocan con los de la base). */
export const presetChannels = (): Channel[] => CHANNEL_PRESETS.map((c, i) => ({ ...c, id: -(i + 1) }));

const n = (v: unknown) => {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(x) ? x : 0;
};

/**
 * Lo que de verdad cuesta el canal. Si no eres responsable de IVA, el IVA de la comisión no lo recuperas y es costo;
 * si lo eres, lo descuentas en tu declaración y no cuenta.
 */
export function channelCosts(ch: Pick<Channel, 'commission' | 'fixed_fee' | 'extra_cost' | 'fee_iva'>, ivaResponsable: boolean) {
  const ivaFactor = ch.fee_iva && !ivaResponsable ? 1 + FEE_IVA : 1;
  return {
    commission: Math.max(0, n(ch.commission)) * ivaFactor,
    perSale: Math.max(0, n(ch.fixed_fee)) * ivaFactor + Math.max(0, n(ch.extra_cost)),
  };
}

export type ChannelBase = {
  /** Costo total por unidad sin contar el canal (variables + fijos asignados). */
  unitCost: number;
  margin: number;
  marginMode?: 'precio' | 'costo';
  /** 0 si no cobras IVA. */
  ivaRate: number;
  roundTo: number;
  ivaResponsable: boolean;
};

export type ChannelPrice = PriceResult & { channel: Channel; commission: number; perSale: number };

/** Precio sugerido en un canal: el cobro fijo y el costo extra se suman al costo; la comisión reemplaza la general. */
export function channelPrice(base: ChannelBase, ch: Channel): ChannelPrice {
  const { commission, perSale } = channelCosts(ch, base.ivaResponsable);
  const r = suggestedPrice({
    unitCost: n(base.unitCost) + perSale,
    margin: base.margin,
    commission,
    ivaRate: base.ivaRate,
    roundTo: base.roundTo,
    marginMode: base.marginMode,
  });
  return { ...r, channel: ch, commission, perSale };
}

/** Ganancia por unidad si cobras un precio dado (con IVA) en ese canal. */
export function profitAt(price: number, base: ChannelBase, ch: Channel) {
  const { commission, perSale } = channelCosts(ch, base.ivaResponsable);
  const noTax = n(price) / (1 + n(base.ivaRate));
  const profit = noTax * (1 - commission) - n(base.unitCost) - perSale;
  return { profit, realMargin: noTax > 0 ? profit / noTax : 0 };
}

/** Precio sugerido en cada canal activo, en el orden en que vienen. */
export function priceByChannel(base: ChannelBase, channels: Channel[]) {
  return channels.filter((c) => c.active).map((c) => channelPrice(base, c));
}
