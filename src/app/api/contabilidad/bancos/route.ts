import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, handle } from '@/lib/acc/api';
import { mapStatement } from '@/lib/acc/bank-core';
import { applyAutoRules, applySuggestions, importStatement, listBankLines } from '@/lib/acc/bank';
import { ensureSetup, syncInvoices } from '@/lib/acc/server';

/** Movimientos del extracto de una cuenta (?cuenta=111005&estado=pendiente|conciliado|ignorado|todos) con sugerencias. */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const u = new URL(req.url).searchParams;
  const cuenta = u.get('cuenta') ?? '';
  if (!cuenta) return jsonError('Elige la cuenta del banco.');
  await syncInvoices(uid);
  return NextResponse.json(await listBankLines(uid, cuenta, u.get('estado') ?? 'pendiente'));
}

/**
 * { accion: 'importar', cuenta, tabla, probar? } — importa un extracto (tabla leída en el navegador).
 * { accion: 'aplicar', cuenta, tipos? } — aplica todas las sugerencias.
 * { accion: 'reglas' } — vuelve a pasar las reglas automáticas por los pendientes.
 */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  const b = await req.json().catch(() => ({}));
  if (b.accion === 'importar') {
    const table: string[][] = Array.isArray(b.tabla) ? b.tabla.slice(0, 10001).map((r: unknown[]) => (Array.isArray(r) ? r.slice(0, 30).map((c) => String(c ?? '').slice(0, 300)) : [])) : [];
    const m = mapStatement(table);
    if (b.probar === true) return NextResponse.json({ total: m.rows.length, preview: m.rows.slice(0, 10), errors: m.errors });
    if (!m.rows.length) return jsonError(m.errors[0] ?? 'El extracto no tiene movimientos.');
    return handle(async () => ({ ...(await importStatement(uid, String(b.cuenta ?? ''), m.rows)), errors: m.errors }));
  }
  if (b.accion === 'aplicar') return handle(async () => applySuggestions(uid, String(b.cuenta ?? ''), Array.isArray(b.tipos) ? b.tipos : undefined));
  if (b.accion === 'reglas') return handle(async () => ({ auto: await applyAutoRules(uid) }));
  return jsonError('Acción no válida.');
}
