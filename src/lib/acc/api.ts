import { NextResponse } from 'next/server';
import { jsonError, requireUser } from '../auth';
import { requireFeature } from '../plan-server';
import { AccError } from './server';

/** Sesión + plan con modo avanzado. Devuelve el id del usuario o la respuesta de error. */
export async function accUser(): Promise<number | NextResponse> {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'advanced');
  return denied ?? uid;
}

/** Convierte los errores de validación en 400 con el mensaje en español. */
export async function handle<T>(fn: () => Promise<T>, status = 200) {
  try {
    return NextResponse.json(await fn(), { status });
  } catch (e) {
    if (e instanceof AccError) return jsonError(e.message);
    throw e;
  }
}

export const idParam = (v: string) => {
  const x = parseInt(v, 10);
  return Number.isFinite(x) && x > 0 ? x : null;
};
