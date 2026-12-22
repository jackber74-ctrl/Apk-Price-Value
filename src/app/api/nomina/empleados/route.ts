import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { handle } from '@/lib/acc/api';
import { saveEmployee } from '@/lib/nomina';

export async function POST(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const b = await req.json().catch(() => ({}));
  return handle(() => saveEmployee(uid, b), 201);
}
