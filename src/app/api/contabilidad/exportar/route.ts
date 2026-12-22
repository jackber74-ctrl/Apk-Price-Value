import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser } from '@/lib/acc/api';
import { todayCO } from '@/lib/acc/core';
import { SOFTWARE, accountantPackage, softwareSheet, type Software } from '@/lib/acc/export';
import { buildCsv, buildXlsx } from '@/lib/acc/io';
import { ensureSetup } from '@/lib/acc/server';
import { exogena } from '@/lib/acc/exogena';

const isDate = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/**
 * GET /api/contabilidad/exportar?tipo=contador&desde=&hasta=           → .zip (Excel + PDF + CSV)
 * GET /api/contabilidad/exportar?tipo=siigo|worldoffice|alegra|apv&formato=xlsx|csv&desde=&hasta=
 */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const to = isDate(u.get('hasta')) ? u.get('hasta')! : todayCO();
  const from = isDate(u.get('desde')) ? u.get('desde')! : `${to.slice(0, 4)}-01-01`;
  if (from > to) return jsonError('La fecha inicial es posterior a la final.');
  await ensureSetup(uid);
  const tipo = u.get('tipo') ?? 'contador';
  const file = (bytes: Uint8Array | string, name: string, type: string) =>
    new NextResponse(bytes as BodyInit, { headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });
  if (tipo === 'exogena') {
    const year = Number(u.get('anio')) || Number(to.slice(0, 4)) - 1;
    return file(buildXlsx(await exogena(uid, year)), `Exógena ${year} borrador.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
  if (tipo === 'contador') return file(await accountantPackage(uid, from, to), `Paquete contador ${from} a ${to}.zip`, 'application/zip');
  if (!(tipo in SOFTWARE)) return jsonError('Formato no válido.');
  const sheet = await softwareSheet(uid, tipo as Software, from, to);
  const base = `Movimientos ${SOFTWARE[tipo as Software].label} ${from} a ${to}`;
  if (u.get('formato') === 'csv') return file(buildCsv(sheet), `${base}.csv`, 'text/csv; charset=utf-8');
  return file(buildXlsx([sheet]), `${base}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
