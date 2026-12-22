// Panel financiero único: junta calculadora, cotizaciones, facturas, contabilidad, bancos e inventario en una pantalla.
import { query } from './db';
import { computeProducts, fixedTotals, type AdvancedData } from './advanced';
import { monthlyAmount } from './pricing';
import { loadPricingSettings } from './settings-server';
import { requireFeature } from './plan-server';
import { netIncome, round2, todayCO } from './acc/core';
import { ensureSetup, movements, syncInvoices } from './acc/server';
import { upcoming, type Reminder } from './acc/auto';
import { listItems, normName } from './acc/inventory';
import { breakEvenSales, insights, lastMonths, marginAlerts, pct, realMargin, type Alert, type Insight, type MarginRow, type SetupStep } from './panel-core';

export type Panel = {
  today: string;
  accounting: boolean;
  months: { month: string; ventas: number; utilidad: number | null }[];
  ventasMes: number; ventasAno: number; utilidadMes: number | null; utilidadAno: number | null;
  caja: number | null;
  cartera: { total: number; vencido: number; n: number };
  porPagar: { total: number; vencido: number; n: number } | null;
  equilibrio: { fijosMes: number; ratio: number | null; ventas: number | null; fuente: 'real' | 'plan' | null; avance: number | null };
  cotizaciones: { abiertas: number; valor: number; aprobadas: number; valorAprobadas: number };
  margenes: MarginRow[];
  alertas: Alert[];
  vencimientos: Reminder[];
  comoVoy: Insight[];
  pasos: SetupStep[];
};

async function advancedData(uid: number): Promise<AdvancedData> {
  const q = <T>(t: string) => query<T>(`SELECT * FROM ${t} WHERE user_id = $1 ORDER BY id`, [uid]);
  const [settings, supplies, workers, equipment, fixed, products, recipes, steps] = await Promise.all([
    loadPricingSettings(uid), q<AdvancedData['supplies'][number]>('supplies'), q<AdvancedData['workers'][number]>('workers'), q<AdvancedData['equipment'][number]>('equipment'),
    q<AdvancedData['fixed'][number]>('fixed_costs'), q<AdvancedData['products'][number]>('products'), q<AdvancedData['recipes'][number]>('recipe_items'), q<AdvancedData['steps'][number]>('process_steps'),
  ]);
  return { settings, supplies, workers, equipment, fixed, products, recipes, steps };
}

const sumBy = <T>(rows: T[], f: (r: T) => number) => round2(rows.reduce((a, r) => a + f(r), 0));

export async function buildPanel(uid: number): Promise<Panel> {
  const today = todayCO();
  const months = lastMonths(today, 6);
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const accounting = !(await requireFeature(uid, 'advanced'));
  if (accounting) {
    await ensureSetup(uid);
    await syncInvoices(uid).catch(() => null);
  }

  // ---------- Ventas (facturas + ventas históricas importadas), sin IVA ----------
  const since = months[0] < yearStart.slice(0, 7) ? `${months[0]}-01` : yearStart;
  const invoices = await query<{ id: number; number: string; month: string; issue_date: string; due_date: string; base: number; total: number; paid: number; status: string; customer: string; items: { name: string; qty: number; price: number; kind?: string }[] }>(
    `SELECT id, number, to_char(issue_date, 'YYYY-MM') AS month, issue_date::text AS issue_date, due_date::text AS due_date, (subtotal - discount)::float AS base,
       total::float AS total, paid::float AS paid, status, COALESCE(customer->>'name', '') AS customer, items
     FROM sales_invoices WHERE user_id = $1 AND (issue_date >= $2 OR (status = 'Emitida' AND total > paid)) ORDER BY issue_date`, [uid, since]);
  const live = invoices.filter((i) => i.status !== 'Anulada');
  const hist = await query<{ month: string; base: number }>(
    `SELECT to_char(e.entry_date, 'YYYY-MM') AS month, SUM(l.credit - l.debit)::float AS base FROM acc_entries e JOIN acc_lines l ON l.entry_id = e.id
     WHERE e.user_id = $1 AND e.source = 'venta-importada' AND e.status = 'Contabilizado' AND e.entry_date >= $2 AND l.account_code LIKE '41%'
     GROUP BY 1`, [uid, since]);
  const salesOf = (m: string) => round2(sumBy(live.filter((i) => i.month === m), (i) => i.base) + sumBy(hist.filter((h) => h.month === m), (h) => h.base));
  const thisMonth = today.slice(0, 7);
  const ventasMes = salesOf(thisMonth);
  const yearMonths = Array.from({ length: Number(today.slice(5, 7)) }, (_, i) => `${today.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`);
  const ventasAno = round2(yearMonths.reduce((a, m) => a + salesOf(m), 0));

  // ---------- Utilidad real (contabilidad) ----------
  const monthRows: Panel['months'] = [];
  for (const m of months) {
    let utilidad: number | null = null;
    if (accounting) {
      const last = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
      utilidad = round2(netIncome(await movements(uid, { from: `${m}-01`, to: last, noClosing: true })));
    }
    monthRows.push({ month: m, ventas: salesOf(m), utilidad });
  }
  const yearMov = accounting ? await movements(uid, { from: yearStart, to: today, noClosing: true }) : [];
  const utilidadAno = accounting ? round2(netIncome(yearMov)) : null;
  const utilidadMes = monthRows[monthRows.length - 1]?.utilidad ?? null;
  const caja = accounting ? sumBy((await movements(uid, { to: today })).filter((x) => x.account_code.startsWith('11')), (x) => x.debit - x.credit) : null;

  // ---------- Cartera y cuentas por pagar ----------
  const pending = live.filter((i) => i.status === 'Emitida' && i.total > i.paid);
  const overdue = pending.filter((i) => i.due_date < today);
  const cartera = { total: sumBy(pending, (i) => i.total - i.paid), vencido: sumBy(overdue, (i) => i.total - i.paid), n: pending.length };
  let porPagar: Panel['porPagar'] = null;
  if (accounting) {
    const [p] = await query<{ total: number; vencido: number; n: number }>(
      `SELECT COALESCE(SUM(total - paid), 0)::float AS total, COALESCE(SUM(total - paid) FILTER (WHERE due_date < $2), 0)::float AS vencido, COUNT(*)::int AS n
       FROM acc_purchases WHERE user_id = $1 AND status = 'Pendiente'`, [uid, today]);
    porPagar = { total: round2(p.total), vencido: round2(p.vencido), n: p.n };
  }

  // ---------- Punto de equilibrio ----------
  const adv = await advancedData(uid);
  const computed = computeProducts(adv);
  const fijosMes = round2(adv.products.length || adv.workers.length || adv.equipment.length ? fixedTotals(adv).total : adv.fixed.reduce((a, f) => a + monthlyAmount(f.amount, f.frequency), 0));
  let ratio: number | null = null;
  let fuente: 'real' | 'plan' | null = null;
  if (accounting) {
    const ingresos = sumBy(yearMov.filter((x) => x.account_code.startsWith('41')), (x) => x.credit - x.debit);
    const costos = sumBy(yearMov.filter((x) => x.account_code.startsWith('6')), (x) => x.debit - x.credit);
    if (ingresos > 0 && costos > 0) { ratio = (ingresos - costos) / ingresos; fuente = 'real'; }
  }
  if (ratio == null) {
    const sales = computed.reduce((a, c) => a + (c.inUse / (1 + c.iva)) * (c.p.units_month || 0), 0);
    const contrib = computed.reduce((a, c) => a + c.contribution * (c.p.units_month || 0), 0);
    if (sales > 0) { ratio = contrib / sales; fuente = 'plan'; }
  }
  const equilibrioVentas = fijosMes > 0 ? breakEvenSales(fijosMes, ratio) : null;

  // ---------- Cotizaciones abiertas ----------
  const [est] = await query<{ abiertas: number; valor: number; aprobadas: number; valor_aprobadas: number }>(
    `SELECT COUNT(*) FILTER (WHERE status IN ('Borrador', 'Enviada'))::int AS abiertas, COALESCE(SUM(total) FILTER (WHERE status IN ('Borrador', 'Enviada')), 0)::float AS valor,
       COUNT(*) FILTER (WHERE status = 'Aprobada')::int AS aprobadas, COALESCE(SUM(total) FILTER (WHERE status = 'Aprobada'), 0)::float AS valor_aprobadas
     FROM estimates e WHERE user_id = $1 AND NOT EXISTS (SELECT 1 FROM sales_invoices s WHERE s.estimate_id = e.id AND s.status <> 'Anulada')`, [uid]);

  // ---------- Margen planeado contra margen real ----------
  const sold = new Map<string, { units: number; revenue: number; name: string }>();
  for (const inv of live.filter((i) => i.issue_date >= yearStart)) {
    for (const it of inv.items ?? []) {
      const k = normName(it.name);
      const cur = sold.get(k) ?? { units: 0, revenue: 0, name: it.name };
      cur.units += Number(it.qty) || 0;
      cur.revenue += (Number(it.qty) || 0) * (Number(it.price) || 0);
      sold.set(k, cur);
    }
  }
  const costs = new Map((await query<{ name: string; cost: number }>(
    `SELECT i.name, -SUM(m.total)::float AS cost FROM acc_stock_moves m JOIN acc_items i ON i.id = m.item_id
     WHERE m.user_id = $1 AND m.source = 'factura' AND m.move_date >= $2 GROUP BY i.name`, [uid, yearStart])).map((r) => [normName(r.name), r.cost]));
  const margenes: MarginRow[] = computed.map((c) => {
    const s = sold.get(normName(c.p.name));
    const cost = costs.get(normName(c.p.name)) ?? 0;
    return {
      name: c.p.name, planned: c.margin, atCurrentCost: c.price.ok || c.p.current_price ? c.realMargin : null,
      real: s ? realMargin(s.revenue, cost) : null, price: c.inUse, soldUnits: s?.units ?? 0, revenue: round2(s?.revenue ?? 0),
    };
  }).sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name)).slice(0, 30);

  // ---------- Alertas ----------
  const alertas: Alert[] = [];
  if (overdue.length) {
    const top = overdue.slice(0, 3).map((i) => `${i.number} ${i.customer}`.trim()).join(', ');
    alertas.push({
      kind: 'vencidas', level: 'alta', title: `${overdue.length} factura(s) vencida(s) por cobrar`,
      detail: `${top}${overdue.length > 3 ? '…' : ''}. Total vencido: $ ${cartera.vencido.toLocaleString('es-CO')}.`, href: '/app/facturacion',
    });
  }
  if (est.aprobadas > 0) {
    alertas.push({ kind: 'cotizacion', level: 'media', title: `${est.aprobadas} cotización(es) aprobada(s) sin facturar`, detail: `Por $ ${est.valor_aprobadas.toLocaleString('es-CO')}. Pásalas a factura desde el cotizador.`, href: '/app/cotizador' });
  }
  if (accounting) {
    const low = (await listItems(uid)).filter((i) => i.active && i.min_stock > 0 && i.stock <= i.min_stock);
    if (low.length) {
      alertas.push({
        kind: 'stock', level: low.some((i) => i.stock <= 0) ? 'alta' : 'media', title: `${low.length} producto(s) con stock bajo`,
        detail: low.slice(0, 5).map((i) => `${i.name}: ${i.stock} ${i.unit} (mínimo ${i.min_stock})`).join(' · '), href: '/app/contabilidad/inventario',
      });
    }
  }
  // Insumos que subieron en los últimos 90 días, por producto que los usa.
  const rises = await query<{ supply_id: number; name: string; old_price: number; new_price: number }>(
    `SELECT DISTINCT ON (h.supply_id) h.supply_id, s.name, first_value(h.old_price) OVER w::float AS old_price, s.price::float AS new_price
     FROM supply_price_history h JOIN supplies s ON s.id = h.supply_id
     WHERE h.user_id = $1 AND h.changed_at >= now() - interval '90 days'
     WINDOW w AS (PARTITION BY h.supply_id ORDER BY h.changed_at)
     ORDER BY h.supply_id, h.changed_at`, [uid]);
  const risen = new Map(rises.filter((r) => r.new_price > r.old_price).map((r) => [r.supply_id, `${r.name} (${pct(r.new_price / r.old_price - 1)})`]));
  const whyByProduct = new Map<string, string[]>();
  for (const c of computed) {
    const why = adv.recipes.filter((r) => r.product_id === c.p.id && risen.has(r.supply_id)).map((r) => risen.get(r.supply_id)!);
    if (why.length) whyByProduct.set(c.p.name, why);
  }
  alertas.push(...marginAlerts(computed.map((c) => ({ name: c.p.name, target: c.margin, atCurrent: c.realMargin, hasPrice: c.p.current_price != null && c.p.current_price > 0 })), whyByProduct).slice(0, 8));
  const vencimientos = accounting ? await upcoming(uid, 15, today) : [];
  const taxSoon = vencimientos.filter((v) => v.kind === 'impuesto');
  if (taxSoon.length) {
    alertas.push({ kind: 'impuesto', level: taxSoon.some((t) => t.overdue) ? 'alta' : 'media', title: `${taxSoon.length} declaración(es) en los próximos 15 días`, detail: taxSoon.slice(0, 3).map((t) => `${t.title} (${t.date})`).join(' · '), href: '/app/contabilidad/calendario' });
  }
  alertas.sort((a, b) => (a.level === b.level ? 0 : a.level === 'alta' ? -1 : 1));

  // ---------- ¿Cómo voy? ----------
  const byCustomer = (rows: typeof live, f: (i: (typeof live)[number]) => number) => {
    const m = new Map<string, number>();
    for (const i of rows) if (i.customer) m.set(i.customer, (m.get(i.customer) ?? 0) + f(i));
    const [name, v] = [...m.entries()].sort((a, b) => b[1] - a[1])[0] ?? [];
    return name ? { name, v: round2(v!) } : null;
  };
  const deudor = byCustomer(overdue, (i) => i.total - i.paid);
  const mejor = byCustomer(live.filter((i) => i.issue_date >= yearStart), (i) => i.total);
  const topSold = [...sold.values()].sort((a, b) => b.revenue - a.revenue)[0];
  const worst = computed.filter((c) => c.p.current_price && c.realMargin < c.margin - 0.01).sort((a, b) => (a.realMargin - a.margin) - (b.realMargin - b.margin))[0];
  const comoVoy = insights({
    today, ventasMes, ventasMesPasado: monthRows[monthRows.length - 2]?.ventas ?? 0, equilibrio: equilibrioVentas,
    cartera: cartera.total, vencido: cartera.vencido, topDeudor: deudor && { name: deudor.name, saldo: deudor.v }, caja, porPagar: porPagar?.total ?? null,
    topCliente: mejor && { name: mejor.name, total: mejor.v }, topProducto: topSold ? { name: topSold.name, revenue: topSold.revenue } : null,
    peorMargen: worst ? { name: worst.p.name, atCurrent: worst.realMargin, planned: worst.margin } : null,
  });

  // ---------- Primeros pasos ----------
  const [cnt] = await query<Record<string, number | string>>(
    `SELECT u.name, u.biz_nit, u.biz_pay_info, (u.logo IS NOT NULL) AS logo,
       (SELECT COUNT(*) FROM fixed_costs WHERE user_id = $1)::int AS fijos, (SELECT COUNT(*) FROM quotes WHERE user_id = $1)::int AS calculos,
       (SELECT COUNT(*) FROM customers WHERE user_id = $1)::int AS clientes, (SELECT COUNT(*) FROM estimates WHERE user_id = $1)::int AS cotizaciones,
       (SELECT COUNT(*) FROM sales_invoices WHERE user_id = $1)::int AS facturas,
       (SELECT COUNT(*) FROM acc_bank_lines WHERE user_id = $1)::int AS extractos, (SELECT COUNT(*) FROM acc_purchases WHERE user_id = $1)::int AS compras
     FROM users u WHERE u.id = $1`, [uid]);
  const pasos: SetupStep[] = [
    { id: 'negocio', title: 'Datos de tu negocio', done: !!(cnt.name && cnt.biz_nit), href: '/app/cuenta', hint: 'Nombre y NIT o cédula: salen en cotizaciones y facturas.' },
    { id: 'logo', title: 'Tu logo', done: !!cnt.logo, href: '/app/cuenta', hint: 'Tus documentos salen con tu marca y tus colores.' },
    { id: 'pagos', title: 'Cómo te pagan', done: !!String(cnt.biz_pay_info ?? '').trim(), href: '/app/cuenta', hint: 'Nequi, cuenta o llave Bre-B: van en los cobros por WhatsApp.' },
    { id: 'fijos', title: 'Tus gastos fijos', done: Number(cnt.fijos) > 0, href: '/app/calculadora', hint: 'Arriendo, servicios, internet… para precios reales y el punto de equilibrio.' },
    { id: 'calculo', title: 'Tu primer precio calculado', done: Number(cnt.calculos) > 0, href: '/app/calculadora', hint: 'Costos + margen = el precio que te deja ganancia.' },
    { id: 'cliente', title: 'Tu primer cliente', done: Number(cnt.clientes) > 0, href: '/app/clientes?nuevo=1', hint: 'O tráelos todos de Excel.' },
    { id: 'cotizacion', title: 'Tu primera cotización', done: Number(cnt.cotizaciones) > 0, href: '/app/cotizador?nueva=1', hint: 'Con tu logo, lista para enviar.' },
    { id: 'factura', title: 'Tu primera factura', done: Number(cnt.facturas) > 0, href: '/app/facturacion?nueva=1', hint: 'Se contabiliza sola.' },
    ...(accounting ? [
      { id: 'compra', title: 'Tu primera compra o gasto', done: Number(cnt.compras) > 0, href: '/app/contabilidad/compras?nueva=1', hint: 'La app calcula IVA y retenciones.' },
      { id: 'banco', title: 'Tu primer extracto del banco', done: Number(cnt.extractos) > 0, href: '/app/contabilidad/bancos', hint: 'Bancolombia, Nequi, Daviplata…: la app concilia sola.' },
    ] : []),
  ];

  return {
    comoVoy, pasos,
    today, accounting, months: monthRows, ventasMes, ventasAno, utilidadMes, utilidadAno, caja, cartera, porPagar,
    equilibrio: { fijosMes, ratio, ventas: equilibrioVentas, fuente, avance: equilibrioVentas ? ventasMes / equilibrioVentas : null },
    cotizaciones: { abiertas: est.abiertas, valor: round2(est.valor), aprobadas: est.aprobadas, valorAprobadas: round2(est.valor_aprobadas) },
    margenes, alertas, vencimientos: vencimientos.slice(0, 8),
  };
}
