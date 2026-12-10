// Bancos: importar extractos, aplicar reglas, sugerir y conciliar.
import { query } from '../db';
import { cleanCode, round2, type LineInput } from './core';
import { findMatch, keywordOf, lineHash, ruleMatches, similarity, type LedgerCandidate, type Rule, type StatementLine } from './bank-core';
import { AccError, accountMap, insertEntry, tx } from './server';

export type BankLine = StatementLine & {
  id: number; account_code: string; status: string; entry_id: number | null; entry_number: string | null; match_line_id: number | null; rule_id: number | null;
};
export type Suggestion =
  | { kind: 'match'; line_id: number; number: string; description: string; entry_date: string }
  | { kind: 'rule'; rule_id: number; rule_name: string; account_code: string; third_id: number | null; cost_center_id: number | null }
  | { kind: 'learned'; account_code: string; third_id: number | null; from: string };

const bankAccountOk = async (uid: number, code: string) => {
  const a = (await accountMap(uid)).get(code);
  if (!a || !a.postable || !code.startsWith('11')) throw new AccError('Elige una cuenta de caja o bancos (11…) auxiliar.');
};

/** Guarda los movimientos nuevos del extracto (los repetidos se ignoran) y contabiliza los que tienen regla automática. */
export async function importStatement(uid: number, account: string, lines: StatementLine[]) {
  const code = cleanCode(account);
  await bankAccountOk(uid, code);
  const seen = new Map<string, number>();
  let created = 0;
  for (const l of lines.slice(0, 5000)) {
    const base = lineHash(code, l, 0);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const res = await query(
      `INSERT INTO acc_bank_lines (user_id, account_code, line_date, description, reference, amount, hash) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, hash) DO NOTHING RETURNING id`,
      [uid, code, l.line_date, l.description, l.reference, l.amount, lineHash(code, l, n)],
    );
    created += res.length;
  }
  const auto = await applyAutoRules(uid, code);
  return { created, duplicates: lines.length - created, auto };
}

const rulesOf = (uid: number) => query<Rule>('SELECT * FROM acc_rules WHERE user_id = $1 AND active ORDER BY id', [uid]);

/** Contabiliza los movimientos pendientes que coinciden con una regla marcada como automática. */
export async function applyAutoRules(uid: number, account?: string) {
  const rules = (await rulesOf(uid)).filter((r) => r.auto);
  if (!rules.length) return 0;
  const pending = await query<BankLine>(`SELECT * FROM acc_bank_lines WHERE user_id = $1 AND status = 'pendiente' ${account ? 'AND account_code = $2' : ''} ORDER BY line_date, id`, account ? [uid, account] : [uid]);
  let n = 0;
  for (const l of pending) {
    const r = rules.find((x) => ruleMatches(x, { ...l, amount: Number(l.amount) }));
    if (!r) continue;
    try {
      await categorize(uid, l.id, { account_code: r.account_code, third_id: r.third_id, cost_center_id: r.cost_center_id, rule_id: r.id });
      n++;
    } catch {
      // Si la regla apunta a una cuenta que ya no sirve, el movimiento queda pendiente para revisarlo a mano.
    }
  }
  return n;
}

/** Movimientos del extracto de una cuenta con la mejor sugerencia para cada pendiente. */
export async function listBankLines(uid: number, account: string, status: string) {
  const code = cleanCode(account);
  const rows = await query<BankLine>(
    `SELECT b.id, b.account_code, b.line_date, b.description, b.reference, b.amount::float AS amount, b.status, b.entry_id, b.match_line_id, b.rule_id,
       COALESCE(e.type || e.seq, me.type || me.seq) AS entry_number
     FROM acc_bank_lines b LEFT JOIN acc_entries e ON e.id = b.entry_id
     LEFT JOIN acc_lines ml ON ml.id = b.match_line_id LEFT JOIN acc_entries me ON me.id = ml.entry_id
     WHERE b.user_id = $1 AND b.account_code = $2 ${status && status !== 'todos' ? 'AND b.status = $3' : ''}
     ORDER BY b.line_date DESC, b.id DESC LIMIT 1000`,
    status && status !== 'todos' ? [uid, code, status] : [uid, code],
  );
  const pending = rows.filter((r) => r.status === 'pendiente');
  const suggestions: Record<number, Suggestion> = {};
  if (pending.length) {
    const candidates = await ledgerCandidates(uid, code);
    const used = new Set<number>();
    const rules = await rulesOf(uid);
    const history = await query<{ description: string; account_code: string; third_id: number | null }>(
      `SELECT b.description, l.account_code, l.third_id FROM acc_bank_lines b JOIN acc_lines l ON l.entry_id = b.entry_id AND l.account_code <> b.account_code
       WHERE b.user_id = $1 AND b.status = 'conciliado' AND b.entry_id IS NOT NULL ORDER BY b.id DESC LIMIT 2000`,
      [uid],
    );
    for (const l of [...pending].reverse()) {
      const m = findMatch(l, candidates, used);
      if (m) {
        used.add(m.id);
        suggestions[l.id] = { kind: 'match', line_id: m.id, number: m.number, description: m.description, entry_date: m.entry_date };
        continue;
      }
      const r = rules.find((x) => ruleMatches(x, l));
      if (r) {
        suggestions[l.id] = { kind: 'rule', rule_id: r.id, rule_name: r.name || r.match_text, account_code: r.account_code, third_id: r.third_id, cost_center_id: r.cost_center_id };
        continue;
      }
      let best: (typeof history)[number] | null = null;
      let score = 0;
      for (const h of history) {
        const s = similarity(l.description, h.description);
        if (s > score) { score = s; best = h; }
      }
      if (best && score >= 0.5) suggestions[l.id] = { kind: 'learned', account_code: best.account_code, third_id: best.third_id, from: best.description };
    }
  }
  return { rows, suggestions, keywords: Object.fromEntries(pending.map((l) => [l.id, keywordOf(l.description)])) };
}

/** Líneas de libros en la cuenta del banco que aún no están conciliadas con ningún movimiento del extracto. */
async function ledgerCandidates(uid: number, code: string) {
  return query<LedgerCandidate>(
    `SELECT l.id, e.entry_date, l.debit::float AS debit, l.credit::float AS credit, e.type || e.seq AS number, COALESCE(NULLIF(l.description, ''), e.description) AS description
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND l.account_code = $2
       AND NOT EXISTS (SELECT 1 FROM acc_bank_lines b WHERE b.user_id = $1 AND (b.match_line_id = l.id OR b.entry_id = e.id))
     ORDER BY e.entry_date DESC LIMIT 3000`,
    [uid, code],
  );
}

async function pendingLine(uid: number, id: number) {
  const [l] = await query<BankLine>(`SELECT id, account_code, line_date, description, reference, amount::float AS amount, status FROM acc_bank_lines WHERE id = $1 AND user_id = $2`, [id, uid]);
  if (!l) throw new AccError('El movimiento no existe.');
  if (l.status !== 'pendiente') throw new AccError('Este movimiento ya está conciliado o ignorado.');
  return l;
}

/** Concilia con un movimiento que ya está en libros (por ejemplo, el pago de una factura). */
export async function matchLine(uid: number, id: number, ledgerLineId: number) {
  const l = await pendingLine(uid, id);
  const [c] = await query<{ debit: number; credit: number }>(
    `SELECT l.debit::float AS debit, l.credit::float AS credit FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id
     WHERE l.id = $1 AND e.user_id = $2 AND l.account_code = $3 AND e.status = 'Contabilizado'`,
    [ledgerLineId, uid, l.account_code],
  );
  if (!c) throw new AccError('El movimiento de libros no existe o es de otra cuenta.');
  const [taken] = await query('SELECT 1 FROM acc_bank_lines WHERE user_id = $1 AND match_line_id = $2', [uid, ledgerLineId]);
  if (taken) throw new AccError('Ese movimiento de libros ya está conciliado con otro del extracto.');
  await query(`UPDATE acc_bank_lines SET status = 'conciliado', match_line_id = $3 WHERE id = $1 AND user_id = $2`, [id, uid, ledgerLineId]);
}

/** Contabiliza el movimiento contra una cuenta (gasto, ingreso, cliente…) y opcionalmente crea una regla para la próxima vez. */
export async function categorize(uid: number, id: number, b: { account_code: string; third_id?: number | null; cost_center_id?: number | null; description?: string; rule_id?: number; new_rule?: { match_text: string; auto: boolean } | null }) {
  const l = await pendingLine(uid, id);
  const accounts = await accountMap(uid);
  const code = cleanCode(b.account_code);
  const a = accounts.get(code);
  if (!a || !a.postable || !a.active) throw new AccError(`La cuenta ${code || '(vacía)'} no existe o no es auxiliar.`);
  if (code === l.account_code) throw new AccError('Elige la contrapartida, no la misma cuenta del banco.');
  const third = b.third_id ? Number(b.third_id) : null;
  if (a.needs_third && !third) throw new AccError(`La cuenta ${code} pide un tercero.`);
  if (third) {
    const [t] = await query('SELECT 1 FROM acc_thirds WHERE id = $1 AND user_id = $2', [third, uid]);
    if (!t) throw new AccError('El tercero no existe.');
  }
  const cc = b.cost_center_id ? Number(b.cost_center_id) : null;
  if (cc) {
    const [c] = await query('SELECT 1 FROM acc_cost_centers WHERE id = $1 AND user_id = $2', [cc, uid]);
    if (!c) throw new AccError('El centro de costo no existe.');
  }
  const amount = round2(Math.abs(l.amount));
  const desc = (b.description || l.description || 'Movimiento bancario').slice(0, 300);
  const bankSide: LineInput = { account_code: l.account_code, third_id: null, cost_center_id: null, description: desc, debit: l.amount > 0 ? amount : 0, credit: l.amount < 0 ? amount : 0 };
  const other: LineInput = { account_code: code, third_id: third, cost_center_id: cc, description: desc, debit: l.amount < 0 ? amount : 0, credit: l.amount > 0 ? amount : 0 };
  await tx(async (c) => {
    const entryId = await insertEntry(c, uid, {
      type: l.amount > 0 ? 'CI' : 'CE', entry_date: l.line_date, description: desc, third_id: third, lines: [bankSide, other], source: 'banco', source_ref: String(id),
    });
    let ruleId = b.rule_id ?? null;
    if (b.new_rule?.match_text.trim()) {
      const { rows: [r] } = await c.query(
        `INSERT INTO acc_rules (user_id, name, match_text, direction, account_code, third_id, cost_center_id, auto) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [uid, b.new_rule.match_text.trim().slice(0, 80), b.new_rule.match_text.trim().toLowerCase().slice(0, 300), l.amount > 0 ? 'entrada' : 'salida', code, third, cc, b.new_rule.auto === true],
      );
      ruleId = r.id;
    }
    if (ruleId) await c.query('UPDATE acc_rules SET times_used = times_used + 1 WHERE id = $1 AND user_id = $2', [ruleId, uid]);
    await c.query(`UPDATE acc_bank_lines SET status = 'conciliado', entry_id = $3, rule_id = $4 WHERE id = $1 AND user_id = $2`, [id, uid, entryId, ruleId]);
  });
}

export async function ignoreLine(uid: number, id: number) {
  await pendingLine(uid, id);
  await query(`UPDATE acc_bank_lines SET status = 'ignorado' WHERE id = $1 AND user_id = $2`, [id, uid]);
}

/** Deshace una conciliación: si el comprobante lo creó la conciliación, se anula. */
export async function undoLine(uid: number, id: number) {
  const [l] = await query<{ entry_id: number | null; status: string }>('SELECT entry_id, status FROM acc_bank_lines WHERE id = $1 AND user_id = $2', [id, uid]);
  if (!l) throw new AccError('El movimiento no existe.');
  await tx(async (c) => {
    if (l.entry_id) await c.query(`UPDATE acc_entries SET status = 'Anulado' WHERE id = $1 AND user_id = $2 AND source = 'banco'`, [l.entry_id, uid]);
    await c.query(`UPDATE acc_bank_lines SET status = 'pendiente', entry_id = NULL, match_line_id = NULL, rule_id = NULL WHERE id = $1 AND user_id = $2`, [id, uid]);
  });
}

/** Aplica todas las sugerencias de una vez (coincidencias en libros, reglas y lo aprendido). */
export async function applySuggestions(uid: number, account: string, kinds: string[] = ['match', 'rule', 'learned']) {
  const { suggestions } = await listBankLines(uid, account, 'pendiente');
  let done = 0;
  const errors: string[] = [];
  for (const [id, s] of Object.entries(suggestions)) {
    if (!kinds.includes(s.kind)) continue;
    try {
      if (s.kind === 'match') await matchLine(uid, Number(id), s.line_id);
      else await categorize(uid, Number(id), { account_code: s.account_code, third_id: s.third_id, cost_center_id: s.kind === 'rule' ? s.cost_center_id : null, rule_id: s.kind === 'rule' ? s.rule_id : undefined });
      done++;
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { done, errors };
}

/** Resumen de conciliación a una fecha: saldo en libros, saldo según extracto y diferencias. */
export async function reconciliation(uid: number, account: string, to: string, statementBalance: number | null) {
  const code = cleanCode(account);
  const [b] = await query<{ books: number }>(
    `SELECT COALESCE(SUM(l.debit - l.credit), 0)::float AS books FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND l.account_code = $2 AND e.entry_date <= $3`,
    [uid, code, to],
  );
  const [s] = await query<{ imported: number; pending: number; pending_n: number }>(
    `SELECT COALESCE(SUM(amount), 0)::float AS imported,
       COALESCE(SUM(amount) FILTER (WHERE status = 'pendiente'), 0)::float AS pending,
       COUNT(*) FILTER (WHERE status = 'pendiente')::int AS pending_n
     FROM acc_bank_lines WHERE user_id = $1 AND account_code = $2 AND line_date <= $3 AND status <> 'ignorado'`,
    [uid, code, to],
  );
  const notInStatement = await query<{ id: number; entry_date: string; number: string; description: string; amount: number }>(
    `SELECT l.id, e.entry_date, e.type || e.seq AS number, COALESCE(NULLIF(l.description, ''), e.description) AS description, (l.debit - l.credit)::float AS amount
     FROM acc_lines l JOIN acc_entries e ON e.id = l.entry_id
     WHERE e.user_id = $1 AND e.status = 'Contabilizado' AND l.account_code = $2 AND e.entry_date <= $3
       AND e.entry_date >= COALESCE((SELECT MIN(line_date) FROM acc_bank_lines WHERE user_id = $1 AND account_code = $2), $3)
       AND NOT EXISTS (SELECT 1 FROM acc_bank_lines x WHERE x.user_id = $1 AND (x.match_line_id = l.id OR x.entry_id = e.id))
     ORDER BY e.entry_date LIMIT 500`,
    [uid, code, to],
  );
  const books = round2(b.books);
  const transit = round2(notInStatement.reduce((a, x) => a + x.amount, 0));
  // Saldo de libros conciliado = libros + lo del extracto aún sin contabilizar − lo de libros que el banco aún no muestra.
  const expectedStatement = round2(books + s.pending - transit);
  return {
    books, imported: round2(s.imported), pending: round2(s.pending), pending_n: s.pending_n, transit, notInStatement,
    expectedStatement, statementBalance, difference: statementBalance == null ? null : round2(statementBalance - expectedStatement),
  };
}
