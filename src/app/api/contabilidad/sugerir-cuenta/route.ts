import { NextResponse } from 'next/server';
import { accUser } from '@/lib/acc/api';
import { query } from '@/lib/db';
import { guessAccount } from '@/lib/acc/suggest';
import { keywordOf } from '@/lib/acc/bank-core';

/**
 * Cuenta sugerida para un gasto: primero lo que tú ya usaste (misma palabra o mismo proveedor), después las palabras
 * conocidas (arriendo, energía, publicidad…). ?texto=…&tercero=id
 */
export async function GET(req: Request) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const sp = new URL(req.url).searchParams;
  const texto = (sp.get('texto') ?? '').slice(0, 200);
  const tercero = Number(sp.get('tercero')) || null;
  const name = async (code: string) => (await query<{ name: string }>('SELECT name FROM acc_accounts WHERE user_id = $1 AND code = $2 AND postable AND active', [uid, code]))[0]?.name ?? null;
  const word = keywordOf(texto);
  if (word) {
    const [byWord] = await query<{ code: string; n: number }>(
      `SELECT l->>'account' AS code, COUNT(*)::int AS n FROM acc_purchases p, jsonb_array_elements(p.lines) l
       WHERE p.user_id = $1 AND p.status <> 'Anulada' AND lower(l->>'description') LIKE $2 GROUP BY 1 ORDER BY 2 DESC LIMIT 1`, [uid, `%${word}%`]);
    if (byWord && (await name(byWord.code))) return NextResponse.json({ code: byWord.code, name: await name(byWord.code), why: `la usaste antes para «${word}»` });
  }
  const guess = guessAccount(texto);
  if (guess && (await name(guess.code))) return NextResponse.json({ ...guess, name: await name(guess.code) });
  if (tercero) {
    const [byThird] = await query<{ code: string; n: number }>(
      `SELECT l->>'account' AS code, COUNT(*)::int AS n FROM acc_purchases p, jsonb_array_elements(p.lines) l
       WHERE p.user_id = $1 AND p.third_id = $2 AND p.status <> 'Anulada' GROUP BY 1 ORDER BY 2 DESC LIMIT 1`, [uid, tercero]);
    if (byThird && (await name(byThird.code))) return NextResponse.json({ code: byThird.code, name: await name(byThird.code), why: 'es la que más usas con este proveedor' });
  }
  return NextResponse.json({ code: null });
}
