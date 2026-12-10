// Webhooks: avisan a otras apps (Zapier, Make, n8n, tu propio sistema) cada vez que se crea un comprobante.
import { createHmac } from 'node:crypto';
import { after } from 'next/server';
import { query } from '../db';

type Hook = { id: number; url: string; secret: string };

export function sign(secret: string, body: string) {
  return createHmac('sha256', secret).update(body).digest('hex');
}

async function deliver(h: Hook, event: string, data: unknown) {
  const body = JSON.stringify({ event, created_at: new Date().toISOString(), data });
  let status = '';
  try {
    const res = await fetch(h.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-APV-Event': event, 'X-APV-Signature': `sha256=${sign(h.secret, body)}` },
      body,
      signal: AbortSignal.timeout(5000),
    });
    status = `${res.status} ${new Date().toISOString().slice(0, 16)}`;
  } catch (e) {
    status = `error: ${(e as Error).message.slice(0, 80)}`;
  }
  await query('UPDATE acc_webhooks SET last_status = $2 WHERE id = $1', [h.id, status]).catch(() => {});
}

/** Envía «asiento.creado» con el comprobante y sus líneas. No bloquea ni falla la operación que lo originó. */
export function notifyEntriesCreated(created: { uid: number; id: number }[]) {
  const byUser = new Map<number, number[]>();
  for (const c of created) byUser.set(c.uid, [...(byUser.get(c.uid) ?? []), c.id]);
  const work = (async () => {
    for (const [uid, ids] of byUser) {
      const hooks = await query<Hook>('SELECT id, url, secret FROM acc_webhooks WHERE user_id = $1 AND active', [uid]);
      if (!hooks.length) continue;
      const entries = await query(
        `SELECT e.id, e.type || e.seq AS number, e.entry_date, e.description, e.source, e.total::float AS total,
           json_agg(json_build_object('cuenta', l.account_code, 'debito', l.debit::float, 'credito', l.credit::float, 'detalle', l.description) ORDER BY l.id) AS lineas
         FROM acc_entries e JOIN acc_lines l ON l.entry_id = e.id WHERE e.user_id = $1 AND e.id = ANY($2::int[]) GROUP BY e.id`,
        [uid, ids],
      );
      for (const h of hooks) for (const e of entries) await deliver(h, 'asiento.creado', e);
    }
  })().catch((e) => console.error('[webhooks]', e));
  // En Vercel, after() mantiene viva la función hasta que terminen los envíos, sin demorar la respuesta.
  try {
    after(() => work);
  } catch {
    void work; // fuera de una petición (pruebas, scripts)
  }
}
