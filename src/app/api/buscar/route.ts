import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { requireFeature } from '@/lib/plan-server';

type Hit = { kind: string; label: string; detail: string; href: string };

/** Buscador global: clientes, facturas, cotizaciones, productos, insumos, compras y terceros que coinciden con el texto. */
export async function GET(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ hits: [] });
  const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const can = async (f: 'save' | 'advanced') => !(await requireFeature(uid, f));
  const [save, adv] = await Promise.all([can('save'), can('advanced')]);
  const run = async (ok: boolean, sql: string, map: (r: Record<string, unknown>) => Hit) => (ok ? (await query<Record<string, unknown>>(sql, [uid, like]).catch(() => [])).map(map) : []);
  const money = (v: unknown) => `$ ${Math.round(Number(v) || 0).toLocaleString('es-CO')}`;
  const groups = await Promise.all([
    run(save, `SELECT id, name, doc, phone FROM customers WHERE user_id = $1 AND (name ILIKE $2 OR doc ILIKE $2 OR phone ILIKE $2 OR email ILIKE $2) ORDER BY name LIMIT 5`,
      (r) => ({ kind: 'Cliente', label: String(r.name), detail: [r.doc, r.phone].filter(Boolean).join(' · '), href: `/app/clientes?id=${r.id}` })),
    run(save, `SELECT id, number, customer->>'name' AS cname, total, status FROM sales_invoices WHERE user_id = $1 AND (number ILIKE $2 OR customer->>'name' ILIKE $2 OR customer->>'doc' ILIKE $2) ORDER BY issue_date DESC, id DESC LIMIT 5`,
      (r) => ({ kind: 'Factura', label: `${r.number} · ${r.cname ?? ''}`, detail: `${money(r.total)} · ${r.status}`, href: `/app/facturacion?id=${r.id}` })),
    run(save, `SELECT e.id, e.number, e.title, e.total, e.status, c.name AS cname FROM estimates e LEFT JOIN customers c ON c.id = e.customer_id WHERE e.user_id = $1 AND (e.number ILIKE $2 OR e.title ILIKE $2 OR c.name ILIKE $2) ORDER BY e.created_at DESC LIMIT 5`,
      (r) => ({ kind: 'Cotización', label: `${r.number}${r.title ? ` · ${r.title}` : ''}`, detail: `${r.cname ?? 'Sin cliente'} · ${money(r.total)} · ${r.status}`, href: `/app/cotizador?id=${r.id}` })),
    run(save, `SELECT id, name, price FROM quotes WHERE user_id = $1 AND name ILIKE $2 ORDER BY created_at DESC LIMIT 5`,
      (r) => ({ kind: 'Cálculo', label: String(r.name), detail: money(r.price), href: `/app/calculadora?id=${r.id}` })),
    run(adv, `SELECT id, name, current_price FROM products WHERE user_id = $1 AND name ILIKE $2 ORDER BY name LIMIT 5`,
      (r) => ({ kind: 'Producto', label: String(r.name), detail: r.current_price ? money(r.current_price) : '', href: '/app/avanzado' })),
    run(save, `SELECT id, name, price FROM supplies WHERE user_id = $1 AND name ILIKE $2 ORDER BY name LIMIT 5`,
      (r) => ({ kind: 'Insumo', label: String(r.name), detail: money(r.price), href: '/app/avanzado/insumos' })),
    run(adv, `SELECT p.id, p.number, t.name AS tname, p.total, p.status FROM acc_purchases p LEFT JOIN acc_thirds t ON t.id = p.third_id WHERE p.user_id = $1 AND (p.number ILIKE $2 OR t.name ILIKE $2) ORDER BY p.doc_date DESC LIMIT 5`,
      (r) => ({ kind: 'Compra', label: `${r.number || 'Sin número'} · ${r.tname ?? ''}`, detail: `${money(r.total)} · ${r.status}`, href: `/app/contabilidad/compras?id=${r.id}` })),
    run(adv, `SELECT id, name, doc, kind FROM acc_thirds WHERE user_id = $1 AND customer_id IS NULL AND (name ILIKE $2 OR doc ILIKE $2) ORDER BY name LIMIT 5`,
      (r) => ({ kind: String(r.kind || 'Tercero'), label: String(r.name), detail: String(r.doc ?? ''), href: '/app/contabilidad/terceros' })),
    run(adv, `SELECT code, name FROM acc_accounts WHERE user_id = $1 AND (code LIKE replace($2, '%', '') || '%' OR name ILIKE $2) ORDER BY code LIMIT 5`,
      (r) => ({ kind: 'Cuenta', label: `${r.code} ${r.name}`, detail: '', href: `/app/contabilidad/informes?tipo=auxiliar&cuenta=${r.code}` })),
  ]);
  return NextResponse.json({ hits: groups.flat().slice(0, 30) });
}
