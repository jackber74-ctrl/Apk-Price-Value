import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireUser, jsonError } from '@/lib/auth';
import { RESOURCES, cleanRow } from '@/lib/resources';
import { checkRefs } from '@/lib/refs';
import { requireFeature } from '@/lib/plan-server';
import { EstimateNumberError, createEstimate } from '@/lib/estimate-number-server';
import { PERSON_TABLES, syncDirectorySafe } from '@/lib/links';

type Ctx = { params: Promise<{ resource: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const res = RESOURCES[(await ctx.params).resource];
  if (!res) return jsonError('Recurso no válido.', 404);
  const denied = await requireFeature(uid, res.feature);
  if (denied) return denied;
  // Clientes, proveedores y terceros son un solo directorio: antes de listar, se completa lo que falte en cada módulo.
  if (PERSON_TABLES.includes(res.table)) await syncDirectorySafe(uid);
  const rows = await query(`SELECT * FROM ${res.table} WHERE user_id = $1 ORDER BY ${res.order}`, [uid]);
  return NextResponse.json({ rows });
}

export async function POST(req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const res = RESOURCES[(await ctx.params).resource];
  if (!res) return jsonError('Recurso no válido.', 404);
  const denied = await requireFeature(uid, res.feature);
  if (denied) return denied;
  let row: Record<string, unknown>;
  try {
    row = cleanRow(res, await req.json(), false);
    await checkRefs(res, row, uid);
  } catch (e) {
    return jsonError((e as Error).message);
  }
  if (res.table === 'estimates') {
    // El número de la cotización lo pone el servidor (A0000, A0001…), no el navegador.
    try {
      return NextResponse.json({ row: await createEstimate(uid, row) }, { status: 201 });
    } catch (e) {
      if (e instanceof EstimateNumberError) return jsonError(e.message);
      throw e;
    }
  }
  const cols = Object.keys(row);
  const sql = `INSERT INTO ${res.table} (user_id${cols.map((c) => `, ${c}`).join('')})
    VALUES ($1${cols.map((_, i) => `, $${i + 2}`).join('')}) RETURNING *`;
  const [created] = await query(sql, [uid, ...cols.map((c) => row[c])]);
  if (PERSON_TABLES.includes(res.table)) await syncDirectorySafe(uid);
  return NextResponse.json({ row: created }, { status: 201 });
}
