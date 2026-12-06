import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { closeYear, reopenYear } from '@/lib/acc/auto';

/** { accion: 'cerrar' | 'reabrir', anio } */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  const year = parseInt(b.anio, 10);
  return handle(async () => (b.accion === 'reabrir' ? (await reopenYear(uid, year), { ok: true }) : closeYear(uid, year)));
}
