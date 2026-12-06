// Automatización: recurrentes, vencimientos, cierre del ejercicio, informes por correo y tokens de API.
import { createHash, randomBytes } from 'node:crypto';
import { query } from '../db';
import { ENTRY_TYPES, cleanLines, entryProblem, round2, todayCO, type LineInput } from './core';
import { FREQUENCIES, closingLines, dueDates, generateCalendar, type CalendarConfig } from './auto-core';
import { buildXlsx, type Sheet } from './io';
import { sendMail, mailConfigured } from './mail';
import { buildReport } from './reports';
import { REPORTS } from './report-list';
import { AccError, accountMap, ensureSetup, insertEntry, isDate, movements, syncInvoices, tx } from './server';
import { applyAutoRules } from './bank';

// ---------- Recurrentes ----------
export type Recurring = {
  id: number; name: string; type: string; third_id: number | null; lines: LineInput[]; frequency: string; next_date: string; end_date: string | null;
  auto: boolean; active: boolean; last_run: string | null; total?: number;
};
export const listRecurring = (uid: number) =>
  query<Recurring>(`SELECT * FROM acc_recurring WHERE user_id = $1 ORDER BY active DESC, next_date`, [uid]);

export async function saveRecurring(uid: number, b: Record<string, unknown>, id?: number) {
  const name = String(b.name ?? '').trim().slice(0, 120);
  if (!name) throw new AccError('Ponle un nombre (ej.: Arriendo local).');
  const type = ENTRY_TYPES[String(b.type)] && !['FV', 'RC', 'NC', 'CR'].includes(String(b.type)) ? String(b.type) : 'CC';
  const frequency = FREQUENCIES[String(b.frequency)] ? String(b.frequency) : 'mensual';
  if (!isDate(b.next_date)) throw new AccError('Elige la fecha del próximo registro.');
  const end = isDate(b.end_date) ? String(b.end_date) : null;
  const lines = cleanLines(b.lines);
  const problem = entryProblem(lines, await accountMap(uid));
  if (problem) throw new AccError(problem);
  const third = parseInt(String(b.third_id), 10);
  const thirdId = Number.isFinite(third) && third > 0 ? third : null;
  if (thirdId) {
    const [t] = await query('SELECT 1 FROM acc_thirds WHERE id = $1 AND user_id = $2', [thirdId, uid]);
    if (!t) throw new AccError('El tercero no existe.');
  }
  const params = [uid, name, type, thirdId, JSON.stringify(lines), frequency, b.next_date, end, b.auto !== false, b.active !== false];
  if (id) {
    const [row] = await query(
      `UPDATE acc_recurring SET name = $2, type = $3, third_id = $4, lines = $5, frequency = $6, next_date = $7, end_date = $8, auto = $9, active = $10
       WHERE user_id = $1 AND id = $11 RETURNING *`, [...params, id]);
    if (!row) throw new AccError('No existe.');
    return row;
  }
  const [row] = await query(
    `INSERT INTO acc_recurring (user_id, name, type, third_id, lines, frequency, next_date, end_date, auto, active) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`, params);
  return row;
}
export const deleteRecurring = (uid: number, id: number) => query('DELETE FROM acc_recurring WHERE user_id = $1 AND id = $2', [uid, id]);

/** Contabiliza los recurrentes automáticos que ya llegaron a su fecha. Idempotente (una vez por fecha). */
export async function processRecurring(uid: number, today = todayCO()) {
  const items = await query<Recurring>(`SELECT * FROM acc_recurring WHERE user_id = $1 AND active AND auto AND next_date <= $2`, [uid, today]);
  let posted = 0;
  const errors: string[] = [];
  const accounts = items.length ? await accountMap(uid) : new Map();
  for (const r of items) {
    const { dates, next } = dueDates(r.next_date, r.frequency, today, r.end_date);
    const problem = entryProblem(r.lines, accounts);
    if (problem) { errors.push(`${r.name}: ${problem}`); continue; }
    await tx(async (c) => {
      for (const d of dates) {
        const { rows: [exists] } = await c.query(`SELECT 1 FROM acc_entries WHERE user_id = $1 AND source = 'recurrente' AND source_ref = $2`, [uid, `${r.id}:${d}`]);
        if (exists) continue;
        await insertEntry(c, uid, { type: r.type, entry_date: d, description: r.name, third_id: r.third_id, lines: r.lines, source: 'recurrente', source_ref: `${r.id}:${d}` });
        posted++;
      }
      const active = !(r.end_date && next > r.end_date);
      await c.query('UPDATE acc_recurring SET next_date = $3, last_run = $4, active = $5 WHERE id = $1 AND user_id = $2', [r.id, uid, next, dates[dates.length - 1] ?? r.last_run, active]);
    });
  }
  return { posted, errors };
}

/** Registra ya un recurrente (para los que solo recuerdan) y pasa a la siguiente fecha. */
export async function runRecurringNow(uid: number, id: number) {
  const [r] = await query<Recurring>('SELECT * FROM acc_recurring WHERE user_id = $1 AND id = $2', [uid, id]);
  if (!r) throw new AccError('No existe.');
  const problem = entryProblem(r.lines, await accountMap(uid));
  if (problem) throw new AccError(problem);
  const { nextDate } = await import('./auto-core');
  await tx(async (c) => {
    await insertEntry(c, uid, { type: r.type, entry_date: r.next_date, description: r.name, third_id: r.third_id, lines: r.lines, source: 'recurrente', source_ref: `${r.id}:${r.next_date}` });
    await c.query('UPDATE acc_recurring SET next_date = $3, last_run = $4 WHERE id = $1 AND user_id = $2', [r.id, uid, nextDate(r.next_date, r.frequency), r.next_date]);
  });
}

// ---------- Vencimientos ----------
export type Obligation = { id: number; kind: string; name: string; period_from: string | null; period_to: string | null; due_date: string; done: boolean; notes: string; amount?: number | null; amount_label?: string };

export async function listObligations(uid: number, opts: { from?: string; to?: string; pendingOnly?: boolean } = {}) {
  const params: unknown[] = [uid];
  const where = ['user_id = $1'];
  if (opts.from) { params.push(opts.from); where.push(`due_date >= $${params.length}`); }
  if (opts.to) { params.push(opts.to); where.push(`due_date <= $${params.length}`); }
  if (opts.pendingOnly) where.push('NOT done');
  const rows = await query<Obligation>(`SELECT id, kind, name, period_from, period_to, due_date, done, notes FROM acc_obligations WHERE ${where.join(' AND ')} ORDER BY due_date, id`, params);
  for (const o of rows) Object.assign(o, await amountFor(uid, o));
  return rows;
}

/** Valor estimado a pagar de cada obligación, calculado con la contabilidad del periodo. */
async function amountFor(uid: number, o: Obligation): Promise<{ amount: number | null; amount_label: string }> {
  if (!o.period_from || !o.period_to) return { amount: null, amount_label: '' };
  const m = await movements(uid, { from: o.period_from, to: o.period_to, noClosing: true });
  const credit = (re: RegExp) => round2(m.filter((x) => re.test(x.account_code)).reduce((a, x) => a + x.credit - x.debit, 0));
  if (o.kind === 'iva') return { amount: round2(credit(/^2408(05|15)/) + credit(/^240810/)), amount_label: 'IVA generado − descontable' };
  if (o.kind === 'retefuente') return { amount: credit(/^236[578]/), amount_label: 'Retenciones practicadas' };
  if (o.kind === 'ica') return { amount: credit(/^41/), amount_label: 'Base: ingresos operacionales' };
  if (o.kind === 'renta') return { amount: credit(/^[4-7]/), amount_label: 'Utilidad contable del año' };
  return { amount: null, amount_label: '' };
}

export async function generateObligations(uid: number, c: CalendarConfig) {
  let created = 0;
  for (const o of generateCalendar(c)) {
    const r = await query(
      `INSERT INTO acc_obligations (user_id, kind, name, period_from, period_to, due_date, notes) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, kind, period_from, period_to) WHERE period_from IS NOT NULL DO NOTHING RETURNING id`,
      [uid, o.kind, o.name, o.period_from, o.period_to, o.due_date, o.notes],
    );
    created += r.length;
  }
  return created;
}

export type Reminder = { kind: string; title: string; date: string; amount: number | null; href: string; overdue: boolean };

/** Todo lo que vence pronto o ya venció: impuestos, compras por pagar, facturas por cobrar y recurrentes por registrar. */
export async function upcoming(uid: number, days = 15, today = todayCO()): Promise<Reminder[]> {
  const until = new Date(Date.parse(`${today}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
  const out: Reminder[] = [];
  for (const o of await listObligations(uid, { to: until, pendingOnly: true })) {
    // Retención e IVA en ceros no se declaran (art. 606 y 601 E.T.): un periodo sin movimiento no avisa.
    if (o.amount === 0) continue;
    out.push({ kind: 'impuesto', title: o.name, date: o.due_date, amount: o.amount ?? null, href: '/app/contabilidad/calendario', overdue: o.due_date < today });
  }
  const purchases = await query<{ id: number; number: string; name: string; due_date: string; pending: number }>(
    `SELECT p.id, p.number, t.name, p.due_date, (p.total - p.paid)::float AS pending FROM acc_purchases p LEFT JOIN acc_thirds t ON t.id = p.third_id
     WHERE p.user_id = $1 AND p.status = 'Pendiente' AND p.due_date <= $2 ORDER BY p.due_date LIMIT 50`, [uid, until]);
  for (const p of purchases) out.push({ kind: 'pagar', title: `Pagar a ${p.name ?? 'proveedor'}${p.number ? ` (${p.number})` : ''}`, date: p.due_date, amount: p.pending, href: '/app/contabilidad/compras', overdue: p.due_date < today });
  const invoices = await query<{ number: string; name: string; due_date: string; pending: number }>(
    `SELECT number, customer->>'name' AS name, due_date, (total - paid)::float AS pending FROM sales_invoices
     WHERE user_id = $1 AND status <> 'Anulada' AND total > paid AND due_date <= $2 ORDER BY due_date LIMIT 50`, [uid, until]);
  for (const i of invoices) out.push({ kind: 'cobrar', title: `Cobrar factura ${i.number} a ${i.name ?? 'cliente'}`, date: i.due_date, amount: i.pending, href: '/app/facturacion', overdue: i.due_date < today });
  const recs = await query<{ name: string; next_date: string }>(`SELECT name, next_date FROM acc_recurring WHERE user_id = $1 AND active AND NOT auto AND next_date <= $2`, [uid, until]);
  for (const r of recs) out.push({ kind: 'recurrente', title: `Registrar: ${r.name}`, date: r.next_date, amount: null, href: '/app/contabilidad/calendario', overdue: r.next_date < today });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Cierre del ejercicio ----------
export async function closeYear(uid: number, year: number) {
  if (!Number.isInteger(year) || year < 2000 || year > 2200) throw new AccError('Año no válido.');
  const [done] = await query(`SELECT 1 FROM acc_entries WHERE user_id = $1 AND source = 'cierre' AND source_ref = $2 AND status = 'Contabilizado'`, [uid, String(year)]);
  if (done) throw new AccError(`El año ${year} ya está cerrado. Si necesitas rehacerlo, usa «Reabrir año» y ciérralo de nuevo.`);
  const rows = await movements(uid, { from: `${year}-01-01`, to: `${year}-12-31`, noClosing: true });
  const lines = closingLines(rows, year);
  if (lines.length < 2) throw new AccError(`No hay ingresos, costos ni gastos en ${year} para cerrar.`);
  const problem = entryProblem(lines, await accountMap(uid));
  if (problem) throw new AccError(problem);
  // Un cierre anterior anulado deja ocupada la referencia: se libera para el nuevo.
  await query(`UPDATE acc_entries SET source_ref = source_ref || '-anulado-' || id WHERE user_id = $1 AND source = 'cierre' AND source_ref = $2 AND status = 'Anulado'`, [uid, String(year)]);
  const id = await tx((c) => insertEntry(c, uid, { type: 'CR', entry_date: `${year}-12-31`, description: `Cierre del ejercicio ${year}`, third_id: null, lines, source: 'cierre', source_ref: String(year) }));
  const net = lines.find((l) => l.account_code === '360505')?.credit ?? -(lines.find((l) => l.account_code === '361005')?.debit ?? 0);
  return { id, net };
}

/** Anular el cierre (para corregir algo del año y volver a cerrarlo). */
export async function reopenYear(uid: number, year: number) {
  const r = await query(`UPDATE acc_entries SET status = 'Anulado' WHERE user_id = $1 AND source = 'cierre' AND source_ref = $2 AND status = 'Contabilizado' RETURNING id`, [uid, String(year)]);
  if (!r.length) throw new AccError(`El año ${year} no tiene cierre.`);
}

// ---------- Informes por correo ----------
export type Schedule = { id: number; email: string; reports: string; frequency: string; reminders: boolean; active: boolean; last_sent: string | null };

/** ¿Toca enviar hoy? Semanal: los lunes. Mensual: el día 1 (con el mes anterior completo). */
export function scheduleDue(s: Schedule, today: string) {
  if (!s.active || s.last_sent === today) return false;
  const d = new Date(`${today}T12:00:00Z`);
  return s.frequency === 'semanal' ? d.getUTCDay() === 1 : d.getUTCDate() === 1;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cop = (v: number) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(v);

export async function sendSchedule(uid: number, s: Schedule, today = todayCO()) {
  const d = new Date(`${today}T12:00:00Z`);
  let from: string;
  let to: string;
  if (s.frequency === 'semanal') {
    to = new Date(d.getTime() - 86400000).toISOString().slice(0, 10);
    from = new Date(d.getTime() - 7 * 86400000).toISOString().slice(0, 10);
  } else {
    const prev = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
    from = prev.toISOString().slice(0, 10);
    to = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 0)).toISOString().slice(0, 10);
  }
  const ids = s.reports.split(',').map((x) => x.trim()).filter((x) => REPORTS[x]).slice(0, 8);
  const reports = [];
  for (const id of ids) reports.push(await buildReport(uid, id, { from, to, level: 3, prefix: '', costCenter: null, third: null }));
  const sheets: Sheet[] = reports.map((r) => ({ name: r.title, headers: r.columns.map((c) => c.label), rows: r.rows.map((row) => r.columns.map((c) => row.cells[c.key] ?? null)) }));
  const reminders = s.reminders ? await upcoming(uid, 15, today) : [];
  const res = await movements(uid, { from, to, noClosing: true });
  const ingresos = round2(res.filter((m) => /^4/.test(m.account_code)).reduce((a, m) => a + m.credit - m.debit, 0));
  const utilidad = round2(res.filter((m) => /^[4-7]/.test(m.account_code)).reduce((a, m) => a + m.credit - m.debit, 0));
  const text = [
    `Resumen contable del ${from} al ${to}`,
    `Ingresos: ${cop(ingresos)} · Utilidad: ${cop(utilidad)}`,
    reminders.length ? `\nVencimientos próximos:\n${reminders.map((r) => `- ${r.date} ${r.title}${r.amount != null ? ` (${cop(r.amount)})` : ''}${r.overdue ? ' VENCIDO' : ''}`).join('\n')}` : '',
    `\nAdjuntamos: ${reports.map((r) => r.title).join(', ')} en Excel.`,
  ].join('\n');
  const html = `<h2>Resumen contable</h2><p>Del ${from} al ${to}</p><p><b>Ingresos:</b> ${cop(ingresos)}<br><b>Utilidad:</b> ${cop(utilidad)}</p>`
    + (reminders.length ? `<h3>Vencimientos próximos</h3><ul>${reminders.map((r) => `<li>${r.date} · ${esc(r.title)}${r.amount != null ? ` · ${cop(r.amount)}` : ''}${r.overdue ? ' <b style="color:#b91c1c">vencido</b>' : ''}</li>`).join('')}</ul>` : '')
    + `<p>Adjuntamos ${reports.map((r) => esc(r.title)).join(', ')} en Excel.</p>`;
  const ok = await sendMail({
    to: s.email, subject: `Informe contable ${from} a ${to}`, text, html,
    attachments: sheets.length ? [{ filename: `Informes ${from} a ${to}.xlsx`, content: Buffer.from(buildXlsx(sheets)).toString('base64') }] : [],
  });
  if (ok) await query('UPDATE acc_schedules SET last_sent = $3 WHERE id = $1 AND user_id = $2', [s.id, uid, today]);
  return ok;
}

/** Aviso por correo de lo que vence en los próximos 3 días (una vez por obligación). */
async function sendReminderDigest(uid: number, today: string) {
  const [u] = await query<{ email: string }>('SELECT email FROM users WHERE id = $1', [uid]);
  const [sched] = await query<{ email: string }>('SELECT email FROM acc_schedules WHERE user_id = $1 AND active AND reminders ORDER BY id LIMIT 1', [uid]);
  const to = sched?.email || u?.email;
  if (!to) return false;
  const soon = (await upcoming(uid, 3, today)).filter((r) => r.kind === 'impuesto' || r.kind === 'pagar');
  const obligations = await query<{ id: number }>(`SELECT id FROM acc_obligations WHERE user_id = $1 AND NOT done AND due_date <= $2 AND (reminded_at IS NULL OR reminded_at < $3)`,
    [uid, new Date(Date.parse(`${today}T12:00:00Z`) + 3 * 86400000).toISOString().slice(0, 10), today]);
  if (!soon.length || !obligations.length) return false;
  const ok = await sendMail({
    to, subject: `Vencimientos próximos (${soon.length})`,
    text: soon.map((r) => `- ${r.date} ${r.title}${r.amount != null ? ` (${cop(r.amount)})` : ''}`).join('\n'),
    html: `<h3>Vencimientos de los próximos 3 días</h3><ul>${soon.map((r) => `<li>${r.date} · ${esc(r.title)}${r.amount != null ? ` · ${cop(r.amount)}` : ''}</li>`).join('')}</ul>`,
  });
  if (ok) await query('UPDATE acc_obligations SET reminded_at = $2 WHERE id = ANY($1::int[])', [obligations.map((o) => o.id), today]);
  return ok;
}

/** Trabajo diario de cada persona (lo llama el cron): facturas, recurrentes, reglas de bancos, correos. */
export async function runDaily(uid: number, today = todayCO()) {
  await ensureSetup(uid);
  const inv = await syncInvoices(uid);
  const rec = await processRecurring(uid, today);
  const bank = await applyAutoRules(uid);
  let sent = 0;
  if (mailConfigured()) {
    for (const s of await query<Schedule>('SELECT * FROM acc_schedules WHERE user_id = $1 AND active', [uid])) if (scheduleDue(s, today) && (await sendSchedule(uid, s, today))) sent++;
    if (await sendReminderDigest(uid, today)) sent++;
  }
  return { facturas: inv.facturas + inv.pagos, recurrentes: rec.posted, banco: bank, correos: sent };
}

// ---------- Tokens de API ----------
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

export async function createToken(uid: number, name: string) {
  const token = `apv_${randomBytes(24).toString('base64url')}`;
  await query('INSERT INTO acc_api_tokens (user_id, name, prefix, token_hash) VALUES ($1, $2, $3, $4)', [uid, name.trim().slice(0, 80) || 'Token', token.slice(0, 10), hash(token)]);
  return token; // solo se muestra una vez
}
export const listTokens = (uid: number) => query('SELECT id, name, prefix, last_used, created_at FROM acc_api_tokens WHERE user_id = $1 ORDER BY id', [uid]);
export const revokeToken = (uid: number, id: number) => query('DELETE FROM acc_api_tokens WHERE user_id = $1 AND id = $2', [uid, id]);

/** Usuario dueño del token Bearer, o null. */
export async function userFromToken(header: string | null) {
  const m = /^Bearer\s+(apv_[A-Za-z0-9_-]{20,})$/.exec(header ?? '');
  if (!m) return null;
  const [r] = await query<{ id: number; user_id: number }>('SELECT id, user_id FROM acc_api_tokens WHERE token_hash = $1', [hash(m[1])]);
  if (!r) return null;
  await query('UPDATE acc_api_tokens SET last_used = now() WHERE id = $1', [r.id]);
  return r.user_id;
}

export async function createWebhook(uid: number, url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new AccError('Escribe una URL válida (https://…).');
  }
  if (u.protocol !== 'https:') throw new AccError('El webhook debe usar https.');
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|\[)/.test(u.hostname) || u.hostname.endsWith('.internal')) throw new AccError('Esa dirección no está permitida.');
  const secret = randomBytes(24).toString('hex');
  const [row] = await query('INSERT INTO acc_webhooks (user_id, url, secret) VALUES ($1, $2, $3) RETURNING id, url, secret, active, last_status', [uid, u.toString(), secret]);
  return row;
}
export const listWebhooks = (uid: number) => query('SELECT id, url, secret, active, last_status FROM acc_webhooks WHERE user_id = $1 ORDER BY id', [uid]);
export const deleteWebhook = (uid: number, id: number) => query('DELETE FROM acc_webhooks WHERE user_id = $1 AND id = $2', [uid, id]);
