// Revisión contable automática y cierre de mes: lo que un contador revisa antes de entregar informes.
import { query } from '../db';
import { round2, todayCO } from './core';
import { AccError, ensureSetup, syncInvoices } from './server';
import { listItems } from './inventory';

export type Finding = { id: string; level: 'error' | 'aviso'; title: string; detail: string; fix: string; href: string; n: number };

const money = (n: number) => `$ ${Math.round(n).toLocaleString('es-CO')}`;
const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

/** Revisa la contabilidad y devuelve los problemas, de los más graves a los menores, cada uno con cómo arreglarlo. */
export async function reviewBooks(uid: number, today = todayCO()): Promise<Finding[]> {
  await ensureSetup(uid);
  const sync = await syncInvoices(uid).catch(() => null);
  const out: Finding[] = [];
  const add = (f: Omit<Finding, 'n'> & { n?: number }) => out.push({ n: 1, ...f });

  if (sync?.errores?.length) {
    add({ id: 'sin-contabilizar', level: 'error', title: `${sync.errores.length} documento(s) sin contabilizar`, detail: sync.errores.slice(0, 3).join(' · '),
      fix: 'Revisa la cuenta o el período que indica el mensaje y vuelve a abrir esta revisión.', href: '/app/contabilidad/automatizacion', n: sync.errores.length });
  }
  // Descuadres: no deberían existir, pero un contador lo revisa primero.
  const unbalanced = await query<{ number: string }>(
    `SELECT e.type || e.seq AS number FROM acc_entries e JOIN acc_lines l ON l.entry_id = e.id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' GROUP BY e.id HAVING abs(SUM(l.debit) - SUM(l.credit)) >= 1`, [uid]);
  if (unbalanced.length) add({ id: 'descuadre', level: 'error', title: `${unbalanced.length} comprobante(s) descuadrado(s)`, detail: unbalanced.slice(0, 5).map((r) => r.number).join(', '),
    fix: 'Abre cada comprobante y ajusta débitos y créditos para que sumen lo mismo.', href: '/app/contabilidad/comprobantes', n: unbalanced.length });

  // Saldos al revés de su naturaleza.
  const bal = await query<{ code: string; name: string; saldo: number }>(
    `SELECT l.account_code AS code, COALESCE(a.name, l.account_code) AS name, SUM(l.debit - l.credit)::float AS saldo
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id LEFT JOIN acc_accounts a ON a.user_id = e.user_id AND a.code = l.account_code
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND e.entry_date <= $2
       AND (l.account_code LIKE '11%' OR l.account_code LIKE '13%' OR l.account_code LIKE '14%' OR l.account_code LIKE '22%' OR l.account_code LIKE '2408%')
     GROUP BY 1, 2`, [uid, today]);
  const wrong = bal.filter((b) => (/^1[134]/.test(b.code) ? b.saldo < -1 : b.code.startsWith('22') ? b.saldo > 1 : false));
  for (const b of wrong.slice(0, 6)) {
    const why = b.code.startsWith('11') ? 'Caja o banco en negativo: falta registrar una entrada de plata o un pago quedó doble.'
      : b.code.startsWith('13') ? 'Los clientes deben en negativo: hay un pago registrado de más o una factura sin contabilizar.'
      : b.code.startsWith('14') ? 'Inventario en negativo: se vendió más de lo que se compró. Registra la compra o el saldo inicial.'
      : 'Proveedores con saldo a favor: un pago quedó doble o falta la compra.';
    add({ id: `saldo-${b.code}`, level: 'error', title: `${b.code} ${b.name}: saldo ${money(b.saldo)}`, detail: why,
      fix: 'Mira el auxiliar de la cuenta para encontrar el movimiento.', href: `/app/contabilidad/informes?tipo=auxiliar&cuenta=${b.code}` });
  }

  const future = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM acc_entries WHERE user_id = $1 AND status = 'Contabilizado' AND entry_date > $2::date + 1`, [uid, today]);
  if (future[0].n) add({ id: 'futuro', level: 'aviso', title: `${future[0].n} comprobante(s) con fecha futura`, detail: 'Pueden ser un error al escribir el año.', fix: 'Corrige la fecha.', href: '/app/contabilidad/comprobantes', n: future[0].n });

  const noThird = await query<{ n: number }>(
    `SELECT COUNT(DISTINCT e.id)::int AS n FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id JOIN acc_accounts a ON a.user_id = e.user_id AND a.code = l.account_code
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND a.needs_third AND l.third_id IS NULL`, [uid]);
  if (noThird[0].n) add({ id: 'sin-tercero', level: 'aviso', title: `${noThird[0].n} comprobante(s) sin tercero en cuentas que lo piden`, detail: 'Clientes, proveedores, retenciones e impuestos necesitan el tercero para la información exógena y los certificados.',
    fix: 'Edita el comprobante y elige el tercero.', href: '/app/contabilidad/comprobantes', n: noThird[0].n });

  const dupThirds = await query<{ doc: string; names: string; n: number }>(
    `SELECT upper(regexp_replace(doc, '[\\s.\\-]', '', 'g')) AS doc, string_agg(name, ' / ') AS names, COUNT(*)::int AS n
     FROM acc_thirds WHERE user_id = $1 AND doc <> '' GROUP BY 1 HAVING COUNT(*) > 1`, [uid]);
  if (dupThirds.length) add({ id: 'terceros-duplicados', level: 'aviso', title: `${dupThirds.length} tercero(s) repetido(s) con el mismo documento`, detail: dupThirds.slice(0, 3).map((d) => `${d.doc}: ${d.names}`).join(' · '),
    fix: 'Deja uno solo: los informes por tercero y la exógena salen partidos.', href: '/app/contabilidad/terceros', n: dupThirds.length });

  const noDoc = await query<{ number: string }>(
    `SELECT number FROM sales_invoices WHERE user_id = $1 AND status <> 'Anulada' AND COALESCE(customer->>'doc', '') = '' ORDER BY issue_date DESC`, [uid]);
  if (noDoc.length) add({ id: 'factura-sin-doc', level: 'aviso', title: `${noDoc.length} factura(s) sin NIT o cédula del cliente`, detail: noDoc.slice(0, 5).map((r) => r.number).join(', '),
    fix: 'Usa «Corregir» en la factura y escribe el documento (o «Consumidor final»).', href: '/app/facturacion', n: noDoc.length });

  const gaps = await query<{ prefix: string; missing: number }>(
    `SELECT prefix, (MAX(seq) - MIN(seq) + 1 - COUNT(DISTINCT seq))::int AS missing FROM sales_invoices WHERE user_id = $1 GROUP BY prefix HAVING MAX(seq) - MIN(seq) + 1 > COUNT(DISTINCT seq)`, [uid]);
  if (gaps.length) add({ id: 'consecutivo', level: 'aviso', title: 'Faltan números en el consecutivo de facturas', detail: gaps.map((g) => `${g.prefix || 'sin prefijo'}: ${g.missing} número(s)`).join(' · '),
    fix: 'Si cambiaste el siguiente número a mano, deja una nota para el contador; una factura nunca se borra, se anula.', href: '/app/facturacion' });

  const noNumber = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM acc_purchases WHERE user_id = $1 AND status <> 'Anulada' AND trim(number) = ''`, [uid]);
  if (noNumber[0].n) add({ id: 'compra-sin-numero', level: 'aviso', title: `${noNumber[0].n} compra(s) sin número de factura del proveedor`, detail: 'Sin el número no se puede soportar el IVA descontable ni el costo ante la DIAN.',
    fix: 'Usa «Corregir» en la compra y escribe el número.', href: '/app/contabilidad/compras', n: noNumber[0].n });

  const bank = await query<{ n: number; total: number }>(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(abs(amount)), 0)::float AS total FROM acc_bank_lines WHERE user_id = $1 AND status = 'pendiente' AND line_date < $2::date - 30`, [uid, today]);
  if (bank[0].n) add({ id: 'bancos', level: 'aviso', title: `${bank[0].n} movimiento(s) del banco sin conciliar hace más de 30 días`, detail: `Suman ${money(bank[0].total)}.`,
    fix: 'Contabilízalos o márcalos como ignorados.', href: '/app/contabilidad/bancos', n: bank[0].n });

  const neg = (await listItems(uid)).filter((i) => i.active && i.stock < 0);
  if (neg.length) add({ id: 'stock-negativo', level: 'error', title: `${neg.length} producto(s) con existencias negativas`, detail: neg.slice(0, 5).map((i) => `${i.name}: ${i.stock}`).join(' · '),
    fix: 'Registra la compra o un ajuste de entrada para que el costo de ventas quede bien.', href: '/app/contabilidad/inventario', n: neg.length });

  const [gen] = await query<{ total: number; diversos: number }>(
    `SELECT COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.account_code LIKE '5%'), 0)::float AS total,
       COALESCE(SUM(l.debit - l.credit) FILTER (WHERE l.account_code LIKE '5195%' OR l.account_code LIKE '5295%'), 0)::float AS diversos
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND e.entry_date >= $2`, [uid, `${today.slice(0, 4)}-01-01`]);
  if (gen.total > 0 && gen.diversos / gen.total > 0.15) add({ id: 'diversos', level: 'aviso', title: `El ${Math.round((gen.diversos / gen.total) * 100)} % de los gastos está en «Diversos»`, detail: `${money(gen.diversos)} este año.`,
    fix: 'Clasifícalos en su cuenta (arriendo, servicios, publicidad…): la DIAN y los bancos miran ese detalle.', href: '/app/contabilidad/informes?tipo=auxiliar&cuenta=5195' });

  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1));
}

// ---------- Cierre de mes ----------
export type CloseStep = { id: string; title: string; done: boolean; auto: boolean; detail: string; href: string };

/** Período cerrado: nada con fecha igual o anterior se puede crear, editar ni anular. */
export async function lockedUntil(uid: number) {
  const [r] = await query<{ d: string | null }>('SELECT acc_locked_until::text AS d FROM users WHERE id = $1', [uid]);
  return r?.d ?? null;
}
/** Lista de chequeo del cierre de un mes (AAAA-MM): lo que se verifica solo y lo que marca la persona. */
export async function closeChecklist(uid: number, month: string, findings?: Finding[]) {
  const from = `${month}-01`;
  const to = lastDay(month);
  const [r] = await query<Record<string, number>>(
    `SELECT
       (SELECT COUNT(*) FROM acc_bank_lines WHERE user_id = $1 AND status = 'pendiente' AND line_date BETWEEN $2 AND $3)::int AS bancos_pend,
       (SELECT COUNT(*) FROM acc_bank_lines WHERE user_id = $1 AND line_date BETWEEN $2 AND $3)::int AS bancos,
       (SELECT COUNT(*) FROM acc_purchases WHERE user_id = $1 AND status <> 'Anulada' AND doc_date BETWEEN $2 AND $3)::int AS compras,
       (SELECT COUNT(*) FROM sales_invoices WHERE user_id = $1 AND issue_date BETWEEN $2 AND $3)::int AS facturas,
       (SELECT COUNT(*) FROM acc_recurring WHERE user_id = $1 AND active AND next_date <= $3)::int AS recurrentes_pend`,
    [uid, from, to]).catch(() => [{} as Record<string, number>]);
  const [u] = await query<{ acc_close_marks: Record<string, string[]> | null; d: string | null }>('SELECT acc_close_marks, acc_locked_until::text AS d FROM users WHERE id = $1', [uid]);
  const marks = new Set(u?.acc_close_marks?.[month] ?? []);
  const errors = (findings ?? []).filter((f) => f.level === 'error').length;
  const steps: CloseStep[] = [
    { id: 'ventas', title: 'Ventas del mes facturadas', auto: false, done: marks.has('ventas'), detail: `${r.facturas ?? 0} factura(s) en el mes. Confirma que no quedó ninguna venta sin factura.`, href: '/app/facturacion' },
    { id: 'compras', title: 'Compras y gastos registrados', auto: false, done: marks.has('compras'), detail: `${r.compras ?? 0} compra(s) en el mes. Revisa recibos, servicios públicos, arriendo y nómina.`, href: '/app/contabilidad/compras' },
    { id: 'bancos', title: 'Bancos conciliados', auto: true, done: (r.bancos ?? 0) > 0 && (r.bancos_pend ?? 0) === 0, detail: (r.bancos ?? 0) === 0 ? 'No has subido el extracto de este mes.' : `${r.bancos_pend} movimiento(s) pendientes.`, href: '/app/contabilidad/bancos' },
    { id: 'recurrentes', title: 'Comprobantes recurrentes al día', auto: true, done: (r.recurrentes_pend ?? 0) === 0, detail: (r.recurrentes_pend ?? 0) ? `${r.recurrentes_pend} pendiente(s) (depreciación, arriendo…).` : 'Todo contabilizado.', href: '/app/contabilidad/automatizacion' },
    { id: 'inventario', title: 'Inventario contado y ajustado', auto: false, done: marks.has('inventario'), detail: 'Cuenta lo que tienes y registra el ajuste si no coincide.', href: '/app/contabilidad/inventario' },
    { id: 'revision', title: 'Revisión sin errores', auto: true, done: errors === 0, detail: errors ? `${errors} error(es) por corregir.` : 'Sin errores.', href: '/app/contabilidad/revision' },
    { id: 'impuestos', title: 'Impuestos del período revisados', auto: false, done: marks.has('impuestos'), detail: 'IVA, retenciones e ICA calculados en Impuestos y en el Calendario.', href: '/app/contabilidad/impuestos' },
  ];
  return { month, from, to, steps, lockedUntil: u?.d ?? null, closed: !!u?.d && u.d >= to };
}

export async function markStep(uid: number, month: string, step: string, done: boolean) {
  if (!/^\d{4}-\d{2}$/.test(month) || !/^[a-z]{3,20}$/.test(step)) throw new AccError('Datos no válidos.');
  const [u] = await query<{ m: Record<string, string[]> | null }>('SELECT acc_close_marks AS m FROM users WHERE id = $1', [uid]);
  const all = { ...(u?.m ?? {}) };
  const set = new Set(all[month] ?? []);
  if (done) set.add(step); else set.delete(step);
  all[month] = [...set];
  await query('UPDATE users SET acc_close_marks = $2 WHERE id = $1', [uid, JSON.stringify(all)]);
}

/** Cierra el mes (bloquea todo hasta su último día) o lo reabre (bloquea hasta el mes anterior). */
export async function setLock(uid: number, month: string, close: boolean) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new AccError('Mes no válido.');
  const until = close ? lastDay(month) : (() => { const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 0)); return d.toISOString().slice(0, 10); })();
  const cur = await lockedUntil(uid);
  if (close && cur && cur >= until) return cur;
  if (!close && (!cur || cur < `${month}-01`)) return cur;
  await query('UPDATE users SET acc_locked_until = $2 WHERE id = $1', [uid, until]);
  return until;
}

export const reviewSummary = (f: Finding[]) => ({ errores: f.filter((x) => x.level === 'error').length, avisos: f.filter((x) => x.level === 'aviso').length, total: round2(f.length) });
