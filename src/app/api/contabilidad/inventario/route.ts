import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { listItems, saveItem } from '@/lib/acc/inventory';
import { ensureSetup, syncInvoices } from '@/lib/acc/server';

/** Productos con cantidad, costo promedio y valor. Antes costea las facturas nuevas. */
export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  const sync = await syncInvoices(uid).catch(() => null);
  return NextResponse.json({ rows: await listItems(uid), errores: sync?.errores ?? [] });
}

/** Crea un producto (con saldo inicial opcional: initial_qty, initial_cost, initial_date, counter). */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ row: await saveItem(uid, body) }), 201);
}
