import { describe, expect, it } from 'vitest';
import { query } from '../src/lib/db';
import { recordPriceChange } from '../src/lib/price-history';
// Necesita una base de datos con el esquema aplicado (npm run db:migrate). Sin DATABASE_URL se omite.
const run = !!process.env.DATABASE_URL;

describe.skipIf(!run)('historial de precios de insumos', () => {
  it('junta cambios seguidos, borra los que vuelven al valor anterior e ignora los que no cambian nada', async () => {
    const [u] = await query<{ id: number }>("INSERT INTO users (email, name, password_hash) VALUES ('h'||random()||'@x.co','h','x') RETURNING id");
    const [s] = await query<{ id: number }>("INSERT INTO supplies (user_id, name, price, qty) VALUES ($1,'Tela',10000,1) RETURNING id", [u.id]);
    await recordPriceChange(u.id, s.id, { price: '10000', qty: '1' }, { price: 11000, qty: 1 });
    await recordPriceChange(u.id, s.id, { price: '11000', qty: '1' }, { price: 12000, qty: 1 });
    let rows = await query<any>('SELECT * FROM supply_price_history WHERE supply_id=$1', [s.id]);
    expect(rows).toHaveLength(1); expect(Number(rows[0].old_price)).toBe(10000); expect(Number(rows[0].new_price)).toBe(12000);
    await recordPriceChange(u.id, s.id, { price: '12000', qty: '1' }, { price: 10000, qty: 1 });
    rows = await query<any>('SELECT * FROM supply_price_history WHERE supply_id=$1', [s.id]);
    expect(rows).toHaveLength(0);
    await recordPriceChange(u.id, s.id, { price: '10000', qty: '1' }, { price: '10000', qty: '1' });
    expect(await query('SELECT * FROM supply_price_history WHERE supply_id=$1', [s.id])).toHaveLength(0);
    await query('DELETE FROM users WHERE id=$1', [u.id]);
  });
});
