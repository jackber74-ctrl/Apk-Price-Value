import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { customerStats } from '@/lib/customers-server';
import { todayCO } from '@/lib/acc/core';

/** Resumen por cliente (cotizaciones, facturado, saldo). Los datos del cliente se editan con /api/data/customers. */
export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  return NextResponse.json({ rows: await customerStats(uid, todayCO()) });
}
