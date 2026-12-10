import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { createPurchase, listPurchases, previewPurchase } from '@/lib/acc/purchases';
import { ensureSetup } from '@/lib/acc/server';

export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json({ rows: await listPurchases(uid) });
}

/** Registra una compra o gasto. Con { probar: true } solo calcula IVA y retenciones. */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  const body = await req.json().catch(() => ({}));
  if (body.probar === true) return handle(async () => ({ calc: await previewPurchase(uid, body) }));
  return handle(async () => createPurchase(uid, body), 201);
}
