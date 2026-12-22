import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/auth';
import { accUser, handle, idParam } from '@/lib/acc/api';
import { categorize, ignoreLine, matchLine, payInvoiceFromBank, undoLine } from '@/lib/acc/bank';

type Ctx = { params: Promise<{ id: string }> };

/** { accion: 'conciliar', linea } | { accion: 'pagar-factura', factura } | { accion: 'contabilizar', account_code, third_id?, cost_center_id?, description?, regla? } | { accion: 'ignorar' } | { accion: 'deshacer' } */
export async function POST(req: Request, ctx: Ctx) {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  const id = idParam((await ctx.params).id);
  if (!id) return jsonError('El movimiento no existe.', 404);
  const b = await req.json().catch(() => ({}));
  return handle(async () => {
    if (b.accion === 'conciliar') await matchLine(uid, id, Number(b.linea));
    else if (b.accion === 'pagar-factura') await payInvoiceFromBank(uid, id, Number(b.factura));
    else if (b.accion === 'contabilizar') {
      await categorize(uid, id, {
        account_code: String(b.account_code ?? ''), third_id: b.third_id ? Number(b.third_id) : null, cost_center_id: b.cost_center_id ? Number(b.cost_center_id) : null,
        description: b.description ? String(b.description) : undefined, rule_id: b.rule_id ? Number(b.rule_id) : undefined,
        new_rule: b.regla?.match_text ? { match_text: String(b.regla.match_text), auto: b.regla.auto === true } : null,
      });
    } else if (b.accion === 'ignorar') await ignoreLine(uid, id);
    else if (b.accion === 'deshacer') await undoLine(uid, id);
    else throw new Error('Acción no válida.');
    return { ok: true };
  });
}
