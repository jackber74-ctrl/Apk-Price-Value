import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { cleanEntryInput, createEntry, getEntry, listEntries, syncInvoices } from '@/lib/acc/server';

/** Lista de comprobantes con filtros (desde, hasta, tipo, texto). */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await syncInvoices(uid);
  const u = new URL(req.url).searchParams;
  const rows = await listEntries(uid, { from: u.get('desde') || undefined, to: u.get('hasta') || undefined, type: u.get('tipo') || undefined, q: u.get('q') || undefined });
  return NextResponse.json({ rows });
}

export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ row: await getEntry(uid, await createEntry(uid, cleanEntryInput(body))) }), 201);
}
