import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, idParam } from '@/lib/acc/api';
import { todayCO } from '@/lib/acc/core';
import { REPORTS, buildReport } from '@/lib/acc/reports';
import { ensureSetup, syncInvoices } from '@/lib/acc/server';

const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** GET /api/contabilidad/informes?tipo=general&desde=2026-01-01&hasta=2026-12-31&nivel=3&cuenta=1305&centro=1&tercero=2 */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const tipo = u.get('tipo') ?? 'general';
  if (!REPORTS[tipo]) return jsonError('Informe no válido.');
  const today = todayCO();
  const to = isDate(u.get('hasta')) ? u.get('hasta')! : today;
  const from = isDate(u.get('desde')) ? u.get('desde')! : `${to.slice(0, 4)}-01-01`;
  if (from > to) return jsonError('La fecha inicial es posterior a la final.');
  await ensureSetup(uid);
  await syncInvoices(uid);
  const level = Math.min(Math.max(parseInt(u.get('nivel') ?? '3', 10) || 3, 1), 5);
  const report = await buildReport(uid, tipo, {
    from, to, level, prefix: (u.get('cuenta') ?? '').replace(/\D/g, '').slice(0, 12),
    costCenter: idParam(u.get('centro') ?? ''), third: idParam(u.get('tercero') ?? ''),
  });
  return NextResponse.json({ report });
}
