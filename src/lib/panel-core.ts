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

export type Insight = { tone: 'bien' | 'ojo' | 'info'; text: string };
const cop = (n: number) => `$ ${Math.round(n).toLocaleString('es-CO')}`;

/**
 * «¿Cómo voy?»: el panel explicado en frases cortas, sin términos contables.
 * Todo sale de los números del panel; si falta un dato, esa frase no aparece.
 */
export function insights(d: {
  today: string; ventasMes: number; ventasMesPasado: number; equilibrio: number | null;
  cartera: number; vencido: number; topDeudor: { name: string; saldo: number } | null;
  caja: number | null; porPagar: number | null; topCliente: { name: string; total: number } | null;
  topProducto: { name: string; revenue: number } | null; peorMargen: { name: string; atCurrent: number; planned: number } | null;
}): Insight[] {
  const out: Insight[] = [];
  const day = Number(d.today.slice(8, 10));
  const y = Number(d.today.slice(0, 4));
  const m = Number(d.today.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const projected = day > 0 ? (d.ventasMes / day) * daysInMonth : d.ventasMes;
  if (d.ventasMes > 0 && day >= 3) {
    const vs = d.ventasMesPasado > 0 ? projected / d.ventasMesPasado - 1 : null;
    out.push({
      tone: vs == null ? 'info' : vs >= 0 ? 'bien' : 'ojo',
      text: `A este ritmo cerrarías el mes en unos ${cop(projected)}${vs == null ? '.' : `, un ${Math.abs(Math.round(vs * 100))} % ${vs >= 0 ? 'más' : 'menos'} que el mes pasado (${cop(d.ventasMesPasado)}).`}`,
    });
  } else if (d.ventasMes === 0 && d.ventasMesPasado > 0) {
    out.push({ tone: 'ojo', text: `Este mes aún no registras ventas. El mes pasado vendiste ${cop(d.ventasMesPasado)}.` });
  }
  if (d.equilibrio && d.equilibrio > 0) {
    if (d.ventasMes >= d.equilibrio) out.push({ tone: 'bien', text: 'Ya cubriste tus gastos fijos del mes: desde aquí, cada venta deja ganancia.' });
    else {
      const perDay = day > 0 ? d.ventasMes / day : 0;
      const reach = perDay > 0 ? Math.ceil(d.equilibrio / perDay) : null;
      out.push({
        tone: reach != null && reach <= daysInMonth ? 'info' : 'ojo',
        text: `Te faltan ${cop(d.equilibrio - d.ventasMes)} para cubrir los gastos fijos del mes${reach != null ? (reach <= daysInMonth ? `; a este ritmo lo logras hacia el día ${reach}.` : '; a este ritmo no alcanzas este mes.') : '.'}`,
      });
    }
  }
  if (d.vencido > 0) out.push({ tone: 'ojo', text: `Tienes ${cop(d.vencido)} vencidos por cobrar${d.topDeudor ? `; quien más te debe es ${d.topDeudor.name} (${cop(d.topDeudor.saldo)})` : ''}. Mándale el recordatorio por WhatsApp desde Clientes.` });
  else if (d.cartera > 0) out.push({ tone: 'info', text: `Te deben ${cop(d.cartera)} y nada está vencido todavía.` });
  if (d.caja != null && d.porPagar != null && d.porPagar > 0) {
    out.push(d.caja >= d.porPagar
      ? { tone: 'bien', text: `Tu caja (${cop(d.caja)}) alcanza para pagar todo lo que debes (${cop(d.porPagar)}).` }
      : { tone: 'ojo', text: `Debes ${cop(d.porPagar)} y en caja tienes ${cop(d.caja)}: te faltan ${cop(d.porPagar - d.caja)}. Prioriza cobrar la cartera.` });
  }
  if (d.peorMargen) out.push({ tone: 'ojo', text: `${d.peorMargen.name} está dejando ${pct(d.peorMargen.atCurrent)} de margen y querías ${pct(d.peorMargen.planned)}: revisa su precio.` });
  if (d.topCliente && d.topCliente.total > 0) out.push({ tone: 'info', text: `Tu mejor cliente del año es ${d.topCliente.name} (${cop(d.topCliente.total)} facturados).` });
  if (d.topProducto && d.topProducto.revenue > 0) out.push({ tone: 'info', text: `Lo que más vendes este año: ${d.topProducto.name} (${cop(d.topProducto.revenue)}).` });
  return out;
}

export type SetupStep = { id: string; title: string; done: boolean; href: string; hint: string };
