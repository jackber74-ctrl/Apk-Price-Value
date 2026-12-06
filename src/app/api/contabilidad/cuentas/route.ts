import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { ensureSetup, listAccounts, saveAccount } from '@/lib/acc/server';

/** Plan de cuentas (lo crea con el PUC base la primera vez). */
export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  return NextResponse.json({ rows: await listAccounts(uid) });
}

export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ row: await saveAccount(uid, body) }), 201);
}
