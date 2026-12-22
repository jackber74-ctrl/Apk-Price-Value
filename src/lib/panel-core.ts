// Panel financiero: cuentas puras (sin base de datos), para poder probarlas.

/** Los últimos n meses en AAAA-MM, del más antiguo al actual. */
export function lastMonths(today: string, n: number) {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - (n - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/**
 * Punto de equilibrio en ventas: lo que hay que vender al mes (sin IVA) para cubrir los gastos fijos.
 * ratio = margen de contribución (lo que queda de cada peso vendido después de los costos variables).
 */
export function breakEvenSales(fixedMonthly: number, ratio: number | null) {
  if (!ratio || ratio <= 0 || !Number.isFinite(ratio)) return null;
  return Math.round(fixedMonthly / ratio);
}

export type MarginRow = { name: string; planned: number; atCurrentCost: number | null; real: number | null; price: number | null; soldUnits: number; revenue: number };

/** Margen real de lo vendido: (ventas − costo de lo vendido) / ventas. Sin costo registrado no hay margen real. */
export function realMargin(revenue: number, cost: number) {
  if (revenue <= 0 || cost <= 0) return null;
  return (revenue - cost) / revenue;
}

export type Alert = { kind: 'vencidas' | 'stock' | 'margen' | 'impuesto' | 'cotizacion'; level: 'alta' | 'media'; title: string; detail: string; href: string };

/**
 * Productos cuyo margen con los costos de hoy quedó por debajo del que elegiste (tolerancia de 1 punto).
 * rises: subidas recientes de los insumos de su receta, para explicar el porqué.
 */
export function marginAlerts(
  rows: { name: string; target: number; atCurrent: number; hasPrice: boolean }[],
  rises: Map<string, string[]>,
): Alert[] {
  return rows
    .filter((r) => r.hasPrice && r.atCurrent < r.target - 0.01)
    .sort((a, b) => a.atCurrent - a.target - (b.atCurrent - b.target))
    .map((r) => {
      const why = rises.get(r.name) ?? [];
      return {
        kind: 'margen' as const,
        level: r.atCurrent < 0 ? 'alta' as const : 'media' as const,
        title: `${r.name}: margen ${pct(r.atCurrent)} (elegiste ${pct(r.target)})`,
        detail: `${why.length ? `Subió ${why.join(', ')}. ` : ''}Con tu precio actual ya no alcanzas el margen; revisa el precio en la calculadora.`,
        href: '/app/avanzado',
      };
    });
}
export const pct = (x: number) => `${(x * 100).toFixed(1).replace('.', ',')} %`;
