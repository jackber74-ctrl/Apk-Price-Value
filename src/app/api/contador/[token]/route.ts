import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { query } from '@/lib/db';
import { todayCO } from '@/lib/acc/core';
import { resolveShare } from '@/lib/acc/share';
import { REPORT_LIST } from '@/lib/acc/report-list';
import { buildReport } from '@/lib/acc/reports';
import { reviewBooks } from '@/lib/acc/review';
import { accountantPackage } from '@/lib/acc/export';
import { exogena } from '@/lib/acc/exogena';
import { buildXlsx } from '@/lib/acc/io';
import { requireFeature } from '@/lib/plan-server';

type Ctx = { params: Promise<{ token: string }> };
const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/**
 * Vista del contador, solo lectura, con el enlace que le compartió el dueño.
 * ?vista=inicio | ?informe=<id>&desde&hasta&nivel&cuenta | ?descargar=paquete|exogena
 */
export async function GET(req: Request, ctx: Ctx) {
  const share = await resolveShare((await ctx.params).token);
  if (!share) return jsonError('Este enlace no existe, venció o el dueño lo quitó. Pídele uno nuevo.', 404);
  const uid = share.uid;
  if (await requireFeature(uid, 'advanced')) return jsonError('La cuenta ya no tiene el plan con contabilidad.', 402);
  const u = new URL(req.url).searchParams;
  const to = isDate(u.get('hasta')) ? u.get('hasta')! : todayCO();
  const from = isDate(u.get('desde')) ? u.get('desde')! : `${to.slice(0, 4)}-01-01`;
  const file = (bytes: Uint8Array, name: string, type: string) =>
    new NextResponse(bytes as BodyInit, { headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });
  if (u.get('descargar') === 'paquete') return file(await accountantPackage(uid, from, to), `Paquete contador ${from} a ${to}.zip`, 'application/zip');
  if (u.get('descargar') === 'exogena') {
    const year = Number(u.get('anio')) || Number(todayCO().slice(0, 4)) - 1;
    return file(buildXlsx(await exogena(uid, year)), `Exógena ${year} borrador.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  const id = u.get('informe');
  if (id) {
    if (!REPORT_LIST.some((r) => r.id === id)) return jsonError('Informe no válido.');
    const report = await buildReport(uid, id, { from, to, level: Number(u.get('nivel')) || 4, prefix: (u.get('cuenta') ?? '').replace(/\D/g, ''), costCenter: null, third: null });
    return NextResponse.json({ report });
  }
  const [biz] = await query<{ name: string; biz_nit: string; d: string | null }>('SELECT name, biz_nit, acc_locked_until::text AS d FROM users WHERE id = $1', [uid]);
  const findings = await reviewBooks(uid).catch(() => []);
  return NextResponse.json({ business: { name: biz?.name ?? '', nit: biz?.biz_nit ?? '' }, para: share.name, lockedUntil: biz?.d ?? null, reports: REPORT_LIST.map((r) => ({ id: r.id, title: r.title })), findings });
}
