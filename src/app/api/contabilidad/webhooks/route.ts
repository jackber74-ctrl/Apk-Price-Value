import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { createWebhook, deleteWebhook, listWebhooks } from '@/lib/acc/auto';

export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json({ rows: await listWebhooks(uid) });
}
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  return handle(async () => ({ row: await createWebhook(uid, String(b.url ?? '')) }), 201);
}
export async function DELETE(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await deleteWebhook(uid, parseInt(new URL(req.url).searchParams.get('id') ?? '0', 10));
  return NextResponse.json({ ok: true });
}
