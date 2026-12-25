// Alertas de margen: qué productos ya no dejan el margen que quieres y qué cambios de costo los afectaron.
import { computeProducts, type AdvancedData, type SupplyRow } from './advanced';
import { supplyUnitCost } from './pricing';

/** Un cambio de precio de un insumo (tabla supply_price_history). */
export type PriceChange = {
  id: number;
  supply_id: number;
  old_price: number;
  new_price: number;
  old_qty: number;
  new_qty: number;
  changed_at: string;
};

type Result = ReturnType<typeof computeProducts>[number];

export type UnderMargin = {
  result: Result;
  /** Precio que cobras hoy. */
  current: number;
  /** Precio sugerido con los costos de hoy. */
  suggested: number;
  /** Cuánto subir para volver al margen deseado. */
  raise: number;
  /** Margen deseado menos margen real (0,08 = te faltan 8 puntos). */
  gap: number;
};

/**
 * Productos con precio propio que pierden dinero o quedan por debajo del margen deseado.
 * Los que usan el precio sugerido siempre van al día, por eso no aparecen.
 */
export function underMarginProducts(results: Result[], tolerance = 0.01): UnderMargin[] {
  return results
    .filter((r) => r.price.ok && r.p.current_price != null && (r.profit < 0 || r.realMargin < r.margin - tolerance))
    .map((r) => ({
      result: r,
      current: r.inUse,
      suggested: r.price.finalPrice,
      raise: r.price.finalPrice - r.inUse,
      gap: r.margin - r.realMargin,
    }))
    .sort((a, b) => b.gap - a.gap);
}

export type AffectedProduct = {
  productId: number;
  name: string;
  hasOwnPrice: boolean;
  costBefore: number;
  costAfter: number;
  marginBefore: number;
  marginAfter: number;
  suggestedBefore: number;
  suggestedAfter: number;
};

export type CostChange = {
  supply: SupplyRow;
  since: string;
  unitBefore: number;
  unitAfter: number;
  /** 0,12 = el costo por unidad subió 12 %. */
  change: number;
  products: AffectedProduct[];
};

const DAY = 86_400_000;

/**
 * Insumos cuyo costo cambió en los últimos días y cómo cambió cada producto que los usa.
 * Compara contra el precio que tenía el insumo al inicio del periodo (el primer cambio registrado).
 */
export function costChanges(data: AdvancedData, history: PriceChange[], days = 90, now = new Date(), minChange = 0.005): CostChange[] {
  const from = now.getTime() - days * DAY;
  const first = new Map<number, PriceChange>();
  for (const h of [...history].sort((a, b) => Date.parse(a.changed_at) - Date.parse(b.changed_at))) {
    if (Date.parse(h.changed_at) < from) continue;
    if (!first.has(h.supply_id)) first.set(h.supply_id, h);
  }
  const iva = data.settings.iva_responsable;
  const after = new Map(computeProducts(data).map((r) => [r.p.id, r]));
  const out: CostChange[] = [];
  for (const [supplyId, h] of first) {
    const supply = data.supplies.find((s) => s.id === supplyId);
    if (!supply) continue;
    const unitAfter = supplyUnitCost(supply, iva);
    const unitBefore = supplyUnitCost({ ...supply, price: Number(h.old_price), qty: Number(h.old_qty) || supply.qty }, iva);
    if (unitBefore <= 0) continue;
    const change = unitAfter / unitBefore - 1;
    if (Math.abs(change) < minChange) continue;
    // Mismos datos con el insumo como estaba antes del cambio.
    const beforeData: AdvancedData = {
      ...data,
      supplies: data.supplies.map((s) => (s.id === supplyId ? { ...s, price: Number(h.old_price), qty: Number(h.old_qty) || s.qty } : s)),
    };
    const usedBy = new Set(data.recipes.filter((r) => r.supply_id === supplyId).map((r) => r.product_id));
    const products: AffectedProduct[] = computeProducts(beforeData)
      .filter((b) => usedBy.has(b.p.id))
      .map((b) => {
        const a = after.get(b.p.id)!;
        return {
          productId: b.p.id,
          name: b.p.name,
          hasOwnPrice: b.p.current_price != null,
          costBefore: b.total,
          costAfter: a.total,
          marginBefore: b.realMargin,
          marginAfter: a.realMargin,
          suggestedBefore: b.price.finalPrice,
          suggestedAfter: a.price.finalPrice,
        };
      });
    out.push({ supply, since: h.changed_at, unitBefore, unitAfter, change, products });
  }
  // Primero las subidas más grandes.
  return out.sort((a, b) => b.change - a.change);
}
