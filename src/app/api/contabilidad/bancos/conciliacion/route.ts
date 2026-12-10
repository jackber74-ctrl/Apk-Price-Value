import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser } from '@/lib/acc/api';
import { todayCO } from '@/lib/acc/core';
import { reconciliation } from '@/lib/acc/bank';
import { isDate } from '@/lib/acc/server';

/** ?cuenta=111005&hasta=2026-12-31&saldo=1234567 (saldo final que muestra el extracto, opcional). */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const cuenta = u.get('cuenta') ?? '';
  if (!cuenta) return jsonError('Elige la cuenta del banco.');
  const saldo = u.get('saldo');
  const x = saldo ? parseFloat(saldo.replace(/\./g, '').replace(',', '.')) : NaN;
  return NextResponse.json(await reconciliation(uid, cuenta, isDate(u.get('hasta')) ? u.get('hasta')! : todayCO(), Number.isFinite(x) ? x : null));
}
