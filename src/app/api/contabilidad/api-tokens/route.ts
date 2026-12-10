import { NextResponse } from 'next/server';
import { accUser } from '@/lib/acc/api';
import { createToken, listTokens, revokeToken } from '@/lib/acc/auto';

export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json({ rows: await listTokens(uid) });
}
/** Crea un token. Se muestra completo solo en esta respuesta. */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  return NextResponse.json({ token: await createToken(uid, String(b.name ?? '')) }, { status: 201 });
}
export async function DELETE(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await revokeToken(uid, parseInt(new URL(req.url).searchParams.get('id') ?? '0', 10));
  return NextResponse.json({ ok: true });
}
