import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { ensureSetup, loadSettings, saveSettings, syncInvoices } from '@/lib/acc/server';

export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json({ settings: await loadSettings(uid) });
}

export async function PUT(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ settings: await saveSettings(uid, body) }));
}

/** Contabiliza ya las facturas pendientes. */
export async function POST() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json({ result: await syncInvoices(uid) });
}
