import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireUser, jsonError } from '@/lib/auth';
import { RESOURCES, cleanRow } from '@/lib/resources';
import { checkRefs } from '@/lib/refs';
import { requireFeature } from '@/lib/plan-server';
import { PERSON_TABLES, beforeDeletePerson, propagatePerson } from '@/lib/links';

type Ctx = { params: Promise<{ resource: string; id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const p = await ctx.params;
  const res = RESOURCES[p.resource];
  const id = parseInt(p.id, 10);
  if (!res || !Number.isFinite(id)) return jsonError('Recurso no válido.', 404);
  const denied = await requireFeature(uid, res.feature);
  if (denied) return denied;
  let row: Record<string, unknown>;
  try {
    row = cleanRow(res, await req.json(), true);
    // El número de una cotización ya guardada no cambia, para no romper el consecutivo.
    if (res.table === 'estimates') delete row.number;
    await checkRefs(res, row, uid);
  } catch (e) {
    return jsonError((e as Error).message);
  }
  const cols = Object.keys(row);
  if (!cols.length) return jsonError('No hay cambios.');
  // Si cambia el precio de un insumo, queda en el historial (sirve para avisar cuando sube y baja tu margen).
  const [before] = res.table === 'supplies' && 'price' in row ? await query<{ price: number }>('SELECT price FROM supplies WHERE id = $1 AND user_id = $2', [id, uid]) : [];
  const sets = cols.map((c, i) => `${c} = $${i + 3}`).join(', ');
  const [updated] = await query(`UPDATE ${res.table} SET ${sets} WHERE id = $1 AND user_id = $2 RETURNING *`, [
    id,
    uid,
    ...cols.map((c) => row[c]),
  ]);
  if (!updated) return jsonError('No encontrado.', 404);
  if (before && Number(before.price) !== Number(updated.price))
    await query('INSERT INTO supply_price_history (user_id, supply_id, old_price, new_price) VALUES ($1, $2, $3, $4)', [uid, id, before.price, updated.price]);
  if (PERSON_TABLES.includes(res.table)) await propagatePerson(uid, res.table, id);
  return NextResponse.json({ row: updated });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const p = await ctx.params;
  const res = RESOURCES[p.resource];
  const id = parseInt(p.id, 10);
  if (!res || !Number.isFinite(id)) return jsonError('Recurso no válido.', 404);
  const denied = await requireFeature(uid, res.feature);
  if (denied) return denied;
  if (PERSON_TABLES.includes(res.table)) await beforeDeletePerson(uid, res.table, id);
  await query(`DELETE FROM ${res.table} WHERE id = $1 AND user_id = $2`, [id, uid]);
  return NextResponse.json({ ok: true });
}
