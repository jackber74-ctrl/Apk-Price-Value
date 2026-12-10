import { NextResponse } from 'next/server';
import { userFromToken } from '@/lib/acc/auto';
import { todayCO } from '@/lib/acc/core';
import { addMove, listItems } from '@/lib/acc/inventory';
import { createPurchase, listPurchases } from '@/lib/acc/purchases';
import { REPORTS, buildReport } from '@/lib/acc/reports';
import { AccError, cleanEntryInput, createEntry, ensureSetup, getEntry, isDate, listAccounts, listEntries, syncInvoices } from '@/lib/acc/server';
import { requireFeature } from '@/lib/plan-server';
import { query } from '@/lib/db';

// API pública de la contabilidad. Autenticación: «Authorization: Bearer apv_…» (token creado en Contabilidad > Automatización).
// GET  /api/v1/contabilidad/informes?tipo=resultados&desde=AAAA-MM-DD&hasta=AAAA-MM-DD&nivel=3
// GET  /api/v1/contabilidad/asientos?desde=&hasta=      POST /api/v1/contabilidad/asientos  { type, entry_date, description, lines: [{ account_code, debit, credit }] }
// GET  /api/v1/contabilidad/cuentas
// GET  /api/v1/contabilidad/terceros                     POST /api/v1/contabilidad/terceros  { name, doc, doc_type, kind, email, phone }
// GET  /api/v1/contabilidad/inventario                   POST /api/v1/contabilidad/inventario { item_id, qty, unit_cost, date, counter } (ajuste)
// GET  /api/v1/contabilidad/compras                      POST /api/v1/contabilidad/compras   { third_id, number, doc_date, credit_days, lines: [{ account, base, iva_pct }] }

type Ctx = { params: Promise<{ recurso: string }> };
const err = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

async function auth(req: Request) {
  const uid = await userFromToken(req.headers.get('authorization'));
  if (!uid) return err('Token inválido. Usa «Authorization: Bearer apv_…».', 401);
  const denied = await requireFeature(uid, 'advanced');
  if (denied) return denied;
  await ensureSetup(uid);
  return uid;
}

export async function GET(req: Request, ctx: Ctx) {
  const uid = await auth(req);
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const r = (await ctx.params).recurso;
  if (r === 'informes') {
    const tipo = u.get('tipo') ?? 'general';
    if (!REPORTS[tipo]) return err(`Informe no válido. Opciones: ${Object.keys(REPORTS).join(', ')}.`);
    await syncInvoices(uid);
    const to = isDate(u.get('hasta')) ? u.get('hasta')! : todayCO();
    const from = isDate(u.get('desde')) ? u.get('desde')! : `${to.slice(0, 4)}-01-01`;
    return NextResponse.json(await buildReport(uid, tipo, { from, to, level: Math.min(Math.max(parseInt(u.get('nivel') ?? '3', 10) || 3, 1), 5), prefix: (u.get('cuenta') ?? '').replace(/\D/g, ''), costCenter: null, third: null }));
  }
  if (r === 'asientos') {
    await syncInvoices(uid);
    return NextResponse.json({ data: await listEntries(uid, { from: u.get('desde') ?? undefined, to: u.get('hasta') ?? undefined, type: u.get('tipo') ?? undefined, limit: 2000 }) });
  }
  if (r === 'cuentas') return NextResponse.json({ data: await listAccounts(uid) });
  if (r === 'terceros') return NextResponse.json({ data: await query('SELECT id, doc_type, doc, name, kind, person_type, email, phone, address, city FROM acc_thirds WHERE user_id = $1 ORDER BY name', [uid]) });
  if (r === 'compras') return NextResponse.json({ data: await listPurchases(uid) });
  if (r === 'inventario') {
    await syncInvoices(uid);
    return NextResponse.json({ data: await listItems(uid, isDate(u.get('hasta')) ? u.get('hasta')! : undefined) });
  }
  return err('Recurso no válido.', 404);
}

export async function POST(req: Request, ctx: Ctx) {
  const uid = await auth(req);
  if (uid instanceof NextResponse) return uid;
  const r = (await ctx.params).recurso;
  const b = await req.json().catch(() => ({}));
  try {
    if (r === 'asientos') return NextResponse.json({ data: await getEntry(uid, await createEntry(uid, cleanEntryInput(b))) }, { status: 201 });
    if (r === 'compras') return NextResponse.json({ data: await createPurchase(uid, b) }, { status: 201 });
    if (r === 'inventario') return NextResponse.json({ data: await addMove(uid, b) }, { status: 201 });
    if (r === 'terceros') {
      const name = String(b.name ?? '').trim().slice(0, 200);
      if (!name) return err('Falta «name».');
      const t = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n);
      const [row] = await query(
        `INSERT INTO acc_thirds (user_id, doc_type, doc, name, kind, person_type, email, phone, address, city) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
        [uid, t(b.doc_type, 10) || 'CC', t(b.doc, 40), name, ['Cliente', 'Proveedor', 'Empleado', 'Otro'].includes(b.kind) ? b.kind : 'Cliente',
          ['juridica', 'natural_declarante', 'natural_no_declarante'].includes(b.person_type) ? b.person_type : 'natural_declarante', t(b.email, 120), t(b.phone, 40), t(b.address, 200), t(b.city, 80)],
      );
      return NextResponse.json({ data: row }, { status: 201 });
    }
  } catch (e) {
    if (e instanceof AccError) return err(e.message);
    throw e;
  }
  return err('Recurso no válido.', 404);
}
