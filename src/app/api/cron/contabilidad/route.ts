import { NextResponse } from 'next/server';
import { runDaily } from '@/lib/acc/auto';
import { query } from '@/lib/db';

export const maxDuration = 60;

/** Trabajo diario (Vercel Cron): contabiliza facturas y recurrentes, aplica reglas de bancos y envía informes y recordatorios. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  const users = await query<{ user_id: number }>('SELECT DISTINCT user_id FROM acc_accounts');
  const results: Record<number, unknown> = {};
  for (const u of users) {
    try {
      results[u.user_id] = await runDaily(u.user_id);
    } catch (e) {
      results[u.user_id] = { error: (e as Error).message };
    }
  }
  return NextResponse.json({ ok: true, users: users.length, results });
}
