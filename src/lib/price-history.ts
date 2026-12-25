// Historial de precios de los insumos: se registra cada vez que cambia el precio o la presentación.
import { query } from './db';

/** Cambios seguidos del mismo insumo dentro de esta ventana se juntan en uno (para no guardar cada tecla). */
const MERGE_MINUTES = 10;

const same = (a: unknown, b: unknown) => Number(a) === Number(b);

export async function recordPriceChange(
  uid: number,
  supplyId: number,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  if (same(before.price, after.price) && same(before.qty, after.qty)) return;
  const [recent] = await query<{ id: number; old_price: string; old_qty: string }>(
    `SELECT id, old_price, old_qty FROM supply_price_history
      WHERE user_id = $1 AND supply_id = $2 AND changed_at > now() - ($3 || ' minutes')::interval
      ORDER BY changed_at DESC LIMIT 1`,
    [uid, supplyId, String(MERGE_MINUTES)],
  );
  if (recent) {
    // Si volvió al valor de antes, el cambio no cuenta.
    if (same(recent.old_price, after.price) && same(recent.old_qty, after.qty)) {
      await query('DELETE FROM supply_price_history WHERE id = $1', [recent.id]);
    } else {
      await query('UPDATE supply_price_history SET new_price = $2, new_qty = $3, changed_at = now() WHERE id = $1', [
        recent.id, Number(after.price), Number(after.qty),
      ]);
    }
    return;
  }
  await query(
    `INSERT INTO supply_price_history (user_id, supply_id, old_price, new_price, old_qty, new_qty)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [uid, supplyId, Number(before.price), Number(after.price), Number(before.qty), Number(after.qty)],
  );
}
