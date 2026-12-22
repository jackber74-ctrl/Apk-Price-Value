import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { closeChecklist, markStep, reviewBooks, setLock } from '@/lib/acc/review';
import { todayCO } from '@/lib/acc/core';

/** Revisión contable y lista de cierre del mes (?mes=AAAA-MM, por defecto el mes anterior). */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const today = todayCO();
  const prev = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
  const mes = new URL(req.url).searchParams.get('mes') ?? prev;
  return handle(async () => {
    const findings = await reviewBooks(uid, today);
    return { findings, cierre: await closeChecklist(uid, /^\d{4}-\d{2}$/.test(mes) ? mes : prev, findings) };
  });
}

/** { accion: 'marcar', mes, paso, hecho } | { accion: 'cerrar' | 'reabrir', mes } */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  return handle(async () => {
    if (b.accion === 'marcar') { await markStep(uid, String(b.mes), String(b.paso), b.hecho === true); return { ok: true }; }
    return { lockedUntil: await setLock(uid, String(b.mes), b.accion === 'cerrar') };
  });
}
