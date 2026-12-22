import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { cashSummary, closeCash, posCatalog } from '@/lib/pos';
import { loadConfig } from '@/lib/sales-invoice-server';

/** Catálogo para vender, configuración de facturación y caja del día (?fecha=). */
export async function GET(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const fecha = new URL(req.url).searchParams.get('fecha') ?? undefined;
  const [catalog, config, caja] = await Promise.all([posCatalog(uid), loadConfig(uid), cashSummary(uid, fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : undefined)]);
  return NextResponse.json({ catalog, config, caja });
}

/** Cierre de caja: { fecha?, cash_start, cash_counted, notes }. Las ventas se emiten con POST /api/facturas. */
export async function POST(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const b = await req.json().catch(() => null);
  if (!b) return jsonError('Datos no válidos.');
  return NextResponse.json(await closeCash(uid, b));
}
