import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { saveConfig } from '@/lib/sales-invoice-server';

/** Guarda prefijo, consecutivo, régimen de IVA, resolución y pie de página de las facturas. */
export async function PUT(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const config = await saveConfig(uid, await req.json().catch(() => ({})));
  return NextResponse.json({ config });
}
