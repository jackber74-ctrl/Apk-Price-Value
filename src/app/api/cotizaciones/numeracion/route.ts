import { NextResponse } from 'next/server';
import { jsonError, requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { formatRangeNumber } from '@/lib/numbering';
import { EstimateNumberError, nextEstimateIndex, setNextEstimate } from '@/lib/estimate-number-server';

/** Siguiente número de cotización de la cuenta (p. ej. A0003). */
export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  return NextResponse.json({ next: formatRangeNumber(await nextEstimateIndex(uid)) });
}

/** Fija a mano el siguiente número de cotización. */
export async function PUT(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const body = (await req.json().catch(() => ({}))) as { next?: unknown };
  try {
    return NextResponse.json({ next: formatRangeNumber(await setNextEstimate(uid, body.next)) });
  } catch (e) {
    if (e instanceof EstimateNumberError) return jsonError(e.message);
    throw e;
  }
}
