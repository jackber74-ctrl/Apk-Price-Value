import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';

/** Cambios de precio de los insumos de los últimos 180 días (para las alertas de margen). */
export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'advanced');
  if (denied) return denied;
  const rows = await query(
    `SELECT id, supply_id, old_price, new_price, old_qty, new_qty, changed_at FROM supply_price_history
      WHERE user_id = $1 AND changed_at > now() - interval '180 days' ORDER BY changed_at`,
    [uid],
  );
  return NextResponse.json({ rows });
}
