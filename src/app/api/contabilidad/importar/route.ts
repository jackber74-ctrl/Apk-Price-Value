import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser } from '@/lib/acc/api';
import { mapAccounts, mapEntries, mapThirds } from '@/lib/acc/io';
import { AccError, ensureSetup, importAccounts, importEntries, importThirds } from '@/lib/acc/server';
import { mapFixedCosts, mapProducts, mapSales, mapSupplies } from '@/lib/data-io';
import { importFixedCosts, importProducts, importSales, importSupplies } from '@/lib/data-import';

/**
 * Importa una tabla ya leída en el navegador (CSV o Excel convertido a filas).
 * Body: { tipo, tabla: string[][], probar?: boolean }
 * tipo: cuentas | terceros | asientos | productos | insumos | gastos | ventas
 * Con probar=true solo revisa y devuelve una vista previa (cuántos son nuevos, cuántos se actualizan o ya estaban), sin guardar.
 * Respuesta: { total, nuevos, actualizados, omitidos, preview, errors }
 */
export async function POST(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const b = await req.json().catch(() => ({}));
  const table: string[][] = Array.isArray(b.tabla) ? b.tabla.slice(0, 20001).map((r: unknown[]) => (Array.isArray(r) ? r.slice(0, 40).map((c) => String(c ?? '').slice(0, 500)) : [])) : [];
  if (table.length < 2) return jsonError('El archivo está vacío o solo tiene encabezados.');
  await ensureSetup(uid);
  const dry = b.probar === true;
  const reply = (rows: unknown[], r: { nuevos: number; actualizados?: number; omitidos?: number }, errors: string[]) =>
    NextResponse.json({ total: rows.length, nuevos: r.nuevos, actualizados: r.actualizados ?? 0, omitidos: r.omitidos ?? 0, preview: rows.slice(0, 10), errors });
  try {
    switch (b.tipo) {
      case 'cuentas': {
        const m = mapAccounts(table);
        const n = dry ? m.rows.length : await importAccounts(uid, m.rows);
        return reply(m.rows, { nuevos: n }, m.errors);
      }
      case 'terceros': {
        const m = mapThirds(table);
        const r = await importThirds(uid, m.rows, dry);
        return reply(m.rows, { nuevos: r.created, actualizados: r.updated }, m.errors);
      }
      case 'asientos': {
        const m = mapEntries(table);
        const r = await importEntries(uid, m.rows, dry);
        return reply(m.rows, { nuevos: r.created, omitidos: r.skipped }, [...m.errors, ...r.errors]);
      }
      case 'productos': {
        const m = mapProducts(table);
        const r = await importProducts(uid, m.rows, dry);
        return reply(m.rows, r, [...m.errors, ...r.avisos]);
      }
      case 'insumos': {
        const m = mapSupplies(table);
        const r = await importSupplies(uid, m.rows, dry);
        return reply(m.rows, r, [...m.errors, ...r.avisos]);
      }
      case 'gastos': {
        const m = mapFixedCosts(table);
        const r = await importFixedCosts(uid, m.rows, dry);
        return reply(m.rows, r, [...m.errors, ...r.avisos]);
      }
      case 'ventas': {
        const m = mapSales(table);
        const r = await importSales(uid, m.rows, dry);
        return reply(m.rows, r, [...m.errors, ...r.avisos]);
      }
    }
  } catch (e) {
    if (e instanceof AccError) return jsonError(e.message);
    throw e;
  }
  return jsonError('Tipo de importación no válido.');
}
