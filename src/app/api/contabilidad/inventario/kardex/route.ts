import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { todayCO } from '@/lib/acc/core';
import { kardexReport } from '@/lib/acc/inventory';
import { isDate } from '@/lib/acc/server';

/** Kárdex de un producto: ?producto=ID&desde=AAAA-MM-DD&hasta=AAAA-MM-DD */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const to = isDate(u.get('hasta')) ? u.get('hasta')! : todayCO();
  const from = isDate(u.get('desde')) ? u.get('desde')! : `${to.slice(0, 4)}-01-01`;
  const id = parseInt(u.get('producto') ?? '0', 10);
  return handle(async () => ({ report: await kardexReport(uid, id, from, to) }));
}
