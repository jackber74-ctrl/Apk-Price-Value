import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, handle } from '@/lib/acc/api';
import { createFromPurchase, listSupportDocs, loadDsConfig, saveDsConfig } from '@/lib/soporte';

export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const [rows, config] = await Promise.all([listSupportDocs(uid), loadDsConfig(uid)]);
  return NextResponse.json({ rows, config });
}

/** { compra_id } crea el documento de esa compra; { accion: 'config', ... } guarda la numeración. */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => null);
  if (!b) return jsonError('Datos no válidos.');
  if (b.accion === 'config') return handle(() => saveDsConfig(uid, b));
  return handle(() => createFromPurchase(uid, Number(b.compra_id)), 201);
}
