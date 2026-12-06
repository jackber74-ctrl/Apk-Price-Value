import { NextResponse } from 'next/server';
import { accUser, handle } from '@/lib/acc/api';
import { round2, todayCO } from '@/lib/acc/core';
import { loadTax, saveTax } from '@/lib/acc/purchases';
import { ensureSetup, isDate, movements, syncInvoices } from '@/lib/acc/server';
import { query } from '@/lib/db';

/**
 * Configuración de retenciones y resumen de impuestos de un periodo (?desde=&hasta=):
 * IVA generado y descontable (ayuda para el formulario 300), retenciones practicadas por pagar (formulario 350)
 * y retenciones que te practicaron (anticipos).
 */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const tax = await loadTax(uid);
  if (!u.get('desde')) return NextResponse.json({ tax });
  await ensureSetup(uid);
  await syncInvoices(uid);
  const to = isDate(u.get('hasta')) ? u.get('hasta')! : todayCO();
  const from = isDate(u.get('desde')) ? u.get('desde')! : `${to.slice(0, 7)}-01`;
  const m = await movements(uid, { from, to });
  const names = new Map((await query<{ code: string; name: string }>('SELECT code, name FROM acc_accounts WHERE user_id = $1', [uid])).map((a) => [a.code, a.name]));
  const credit = (re: RegExp) => round2(m.filter((x) => re.test(x.account_code)).reduce((a, x) => a + x.credit - x.debit, 0));
  const detail = (re: RegExp, sign: 1 | -1) => m.filter((x) => re.test(x.account_code))
    .map((x) => ({ code: x.account_code, name: names.get(x.account_code) ?? '', amount: round2(sign * (x.credit - x.debit)) }))
    .filter((x) => Math.abs(x.amount) >= 0.01).sort((a, b) => a.code.localeCompare(b.code));
  const ivaGenerado = credit(/^2408(05|15)/);
  const ivaDescontable = -credit(/^240810/);
  return NextResponse.json({
    tax,
    summary: {
      from, to,
      iva: { generado: ivaGenerado, descontable: round2(ivaDescontable), saldo: round2(ivaGenerado - ivaDescontable) },
      retenciones: { detalle: detail(/^236[578]/, 1), total: credit(/^236[578]/) },
      anticipos: { detalle: detail(/^1355/, -1), total: round2(-credit(/^1355/)) },
      ica: credit(/^2412/),
    },
  });
}

export async function PUT(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  const body = await req.json().catch(() => ({}));
  return handle(async () => ({ tax: await saveTax(uid, body) }));
}
