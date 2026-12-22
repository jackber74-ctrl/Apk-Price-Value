import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { handle } from '@/lib/acc/api';
import { createRun, listEmployees, listRuns, loadPayrollSettings, savePayrollSettings } from '@/lib/nomina';
import { YEAR_VALUES } from '@/lib/nomina-core';

async function user() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  return (await requireFeature(uid, 'save')) ?? uid;
}

/** Empleados, liquidaciones, configuración y valores de ley. */
export async function GET() {
  const uid = await user();
  if (uid instanceof NextResponse) return uid;
  const [employees, runs, settings] = await Promise.all([listEmployees(uid), listRuns(uid), loadPayrollSettings(uid)]);
  return NextResponse.json({ employees, runs, settings, years: YEAR_VALUES });
}

/** { accion: 'liquidar', kind, period_start, period_end } o { accion: 'config', ... }. */
export async function POST(req: Request) {
  const uid = await user();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => null);
  if (!b) return jsonError('Datos no válidos.');
  if (b.accion === 'config') return handle(() => savePayrollSettings(uid, b));
  return handle(() => createRun(uid, b), 201);
}
