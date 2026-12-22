import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { createShare, listShares, revokeShare } from '@/lib/acc/share';

/** Enlaces de solo lectura para el contador: listar, crear ({ nombre, dias }) y quitar (?id=). */
export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json({ rows: await listShares(uid) });
}
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  return handle(async () => ({ token: await createShare(uid, String(b.nombre ?? ''), Number(b.dias) || 90) }), 201);
}
export async function DELETE(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await revokeShare(uid, Number(new URL(req.url).searchParams.get('id')));
  return NextResponse.json({ ok: true });
}
