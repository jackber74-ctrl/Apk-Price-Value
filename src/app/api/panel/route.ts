import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { buildPanel } from '@/lib/panel';

/** Panel financiero: ventas, utilidad, equilibrio, cartera, por pagar, caja, márgenes y alertas en una sola respuesta. */
export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json(await buildPanel(uid));
}
