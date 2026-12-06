import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser } from '@/lib/acc/api';
import { mapAccounts, mapEntries, mapThirds } from '@/lib/acc/io';
import { ensureSetup, importAccounts, importEntries, importThirds } from '@/lib/acc/server';

/**
 * Importa una tabla ya leída en el navegador (CSV o Excel convertido a filas).
 * Body: { tipo: 'cuentas' | 'terceros' | 'asientos', tabla: string[][], probar?: boolean }
 * Con probar=true solo revisa y devuelve una vista previa, sin guardar.
 */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  const table: string[][] = Array.isArray(b.tabla) ? b.tabla.slice(0, 20001).map((r: unknown[]) => (Array.isArray(r) ? r.slice(0, 40).map((c) => String(c ?? '').slice(0, 500)) : [])) : [];
  if (table.length < 2) return jsonError('El archivo está vacío o solo tiene encabezados.');
  await ensureSetup(uid);
  const dry = b.probar === true;
  if (b.tipo === 'cuentas') {
    const m = mapAccounts(table);
    if (dry) return NextResponse.json({ total: m.rows.length, preview: m.rows.slice(0, 10), errors: m.errors });
    return NextResponse.json({ created: await importAccounts(uid, m.rows), errors: m.errors });
  }
  if (b.tipo === 'terceros') {
    const m = mapThirds(table);
    if (dry) return NextResponse.json({ total: m.rows.length, preview: m.rows.slice(0, 10), errors: m.errors });
    const r = await importThirds(uid, m.rows);
    return NextResponse.json({ ...r, errors: m.errors });
  }
  if (b.tipo === 'asientos') {
    const m = mapEntries(table);
    if (dry) return NextResponse.json({ total: m.rows.length, preview: m.rows.slice(0, 10), errors: m.errors });
    const r = await importEntries(uid, m.rows);
    return NextResponse.json({ created: r.created, errors: [...m.errors, ...r.errors] });
  }
  return jsonError('Tipo de importación no válido.');
}
