import { NextResponse } from 'next/server';
import { jsonError, requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { idParam } from '@/lib/acc/api';
import { syncInvoices } from '@/lib/acc/server';
import { trail } from '@/lib/links';

const KINDS = ['cotizacion', 'factura', 'comprobante', 'compra'];

/** GET /api/vinculos?tipo=cotizacion|factura|comprobante|compra&id=12 → cadena de documentos relacionados. */
export async function GET(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const tipo = u.get('tipo') ?? '';
  const id = idParam(u.get('id') ?? '');
  if (!KINDS.includes(tipo) || !id) return jsonError('Documento no válido.');
  // Con contabilidad, primero se contabiliza lo pendiente para que la cadena salga completa.
  if (!(await requireFeature(uid, 'advanced'))) await syncInvoices(uid).catch(() => null);
  return NextResponse.json({ nodes: await trail(uid, tipo, id) });
}
