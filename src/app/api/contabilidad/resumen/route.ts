import { NextResponse } from 'next/server';
import { accUser } from '@/lib/acc/api';
import { netIncome, round2, todayCO } from '@/lib/acc/core';
import { ensureSetup, movements, syncInvoices } from '@/lib/acc/server';
import { query } from '@/lib/db';
import { processRecurring, upcoming } from '@/lib/acc/auto';

/** Indicadores del tablero: plata disponible, cartera, deudas, resultado del mes y del año. */
export async function GET() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const created = await ensureSetup(uid);
  const sync = await syncInvoices(uid);
  const recurring = await processRecurring(uid);
  const today = todayCO();
  const month = `${today.slice(0, 7)}-01`;
  const year = `${today.slice(0, 4)}-01-01`;
  const all = await movements(uid, { to: today });
  const bal = (prefix: string, nature: 'D' | 'C') =>
    round2(all.filter((m) => m.account_code.startsWith(prefix)).reduce((a, m) => a + (nature === 'D' ? m.debit - m.credit : m.credit - m.debit), 0));
  const monthMov = await movements(uid, { from: month, to: today, noClosing: true });
  const yearMov = await movements(uid, { from: year, to: today, noClosing: true });
  const sum = (rows: typeof all, prefix: RegExp, nature: 'D' | 'C') =>
    round2(rows.filter((m) => prefix.test(m.account_code)).reduce((a, m) => a + (nature === 'D' ? m.debit - m.credit : m.credit - m.debit), 0));
  const [counts] = await query<{ entries: number; last: string | null }>(
    `SELECT COUNT(*)::int AS entries, MAX(entry_date)::text AS last FROM acc_entries WHERE user_id = $1 AND status = 'Contabilizado'`, [uid],
  );
  return NextResponse.json({
    created, sync, counts, recurring, reminders: await upcoming(uid, 15),
    kpi: {
      disponible: bal('11', 'D'), cartera: bal('13', 'D'), inventario: bal('14', 'D'), proveedores: bal('22', 'C'),
      impuestos: bal('24', 'C'), pasivo: bal('2', 'C'),
      ingresosMes: sum(monthMov, /^4/, 'C'), gastosMes: sum(monthMov, /^[5-7]/, 'D'), utilidadMes: netIncome(monthMov),
      ingresosAno: sum(yearMov, /^4/, 'C'), utilidadAno: netIncome(yearMov),
    },
  });
}
