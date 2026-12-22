import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { createPurchase, listPurchases, previewPurchase, voidPurchase } from '@/lib/acc/purchases';
import { query } from '@/lib/db';
import { AccError } from '@/lib/acc/server';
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
  // Corregir: la compra nueva reemplaza a la anterior, que se anula (comprobante e inventario incluidos).
  const replaces = Number(body.replaces_id) || null;
  return handle(async () => {
    if (replaces) {
      const [old] = await query<{ status: string; paid: number }>('SELECT status, paid::float AS paid FROM acc_purchases WHERE id = $1 AND user_id = $2', [replaces, uid]);
      if (!old || old.status === 'Anulada') throw new AccError('La compra que quieres corregir no existe o ya está anulada.');
      if (old.paid > 0) throw new AccError('Esa compra ya tiene pagos. Anúlala y regístrala de nuevo, o corrige con un comprobante manual.');
    }
    const r = await createPurchase(uid, body);
    if (replaces) await voidPurchase(uid, replaces);
    return { ...r, replaced: replaces };
  }, 201);
}
