import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { listRecurring, processRecurring, saveRecurring } from '@/lib/acc/auto';

export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await processRecurring(uid);
  return NextResponse.json({ rows: await listRecurring(uid) });
}

export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const body = await req.json().catch(() => ({}));
  return handle(async () => {
    const row = await saveRecurring(uid, body);
    const run = await processRecurring(uid);
    return { row, posted: run.posted };
  }, 201);
}
