import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { generateObligations, listObligations, upcoming } from '@/lib/acc/auto';

/** Vencimientos con el valor estimado de cada uno (?anio=2027) y lo próximo a vencer. */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const year = parseInt(new URL(req.url).searchParams.get('anio') ?? '', 10);
  const rows = Number.isFinite(year) ? await listObligations(uid, { from: `${year}-01-01`, to: `${year + 1}-12-31` }) : await listObligations(uid);
  return NextResponse.json({ rows, upcoming: await upcoming(uid, 30) });
}

/** Genera los vencimientos del año: { year, iva, retefuente, ica, renta, due_day }. */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  return handle(async () => ({
    created: await generateObligations(uid, {
      year: Math.min(Math.max(parseInt(b.year, 10) || new Date().getFullYear(), 2000), 2200),
      iva: ['bimestral', 'cuatrimestral'].includes(b.iva) ? b.iva : 'no',
      retefuente: b.retefuente === true,
      ica: ['bimestral', 'anual'].includes(b.ica) ? b.ica : 'no',
      renta: ['natural', 'juridica'].includes(b.renta) ? b.renta : 'no',
      due_day: parseInt(b.due_day, 10) || 15,
    }),
  }));
}
