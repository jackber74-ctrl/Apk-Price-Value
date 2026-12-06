import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser } from '@/lib/acc/api';
import { sendSchedule, type Schedule } from '@/lib/acc/auto';
import { mailConfigured } from '@/lib/acc/mail';
import { query } from '@/lib/db';

/** Envía ya un informe programado ({ id }) para probarlo. */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  if (!mailConfigured()) return jsonError('El correo aún no está configurado en el servidor (falta RESEND_API_KEY en Vercel).');
  const b = await req.json().catch(() => ({}));
  const [s] = await query<Schedule>('SELECT * FROM acc_schedules WHERE id = $1 AND user_id = $2', [parseInt(b.id, 10) || 0, uid]);
  if (!s) return jsonError('No existe.', 404);
  return (await sendSchedule(uid, s)) ? NextResponse.json({ ok: true }) : jsonError('No se pudo enviar el correo.', 502);
}
