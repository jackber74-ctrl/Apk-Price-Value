// Nómina: empleados, liquidaciones y su contabilización.
import type { PoolClient } from 'pg';
import { query } from './db';
import { cleanDoc } from './links';
import { pucBase } from './acc/core';
import { AccError, assertPeriodOpen, ensureSetup, insertEntry, tx } from './acc/server';
import { DEFAULT_PAYROLL, payrollLines, payslip, totals, type EmployeeBase, type Novelties, type PayrollSettings, type Payslip } from './nomina-core';

export type Employee = EmployeeBase & {
  doc_type: string; position: string; start_date: string | null; end_date: string | null; eps: string; afp: string; arl: string; ccf: string;
  phone: string; email: string; bank_account: string; active: boolean; third_id: number | null;
};
export type RunLine = { employee_id: number; nov: Novelties; slip: Payslip };
export type Run = { id: number; period_start: string; period_end: string; kind: string; status: string; lines: RunLine[]; totals: Record<string, number>; entry_id: number | null; notes: string; cune: Record<string, string>; created_at: string };

const EMP_COLS = `id, name, doc_type, doc, position, salary::float AS salary, integral, start_date::text, end_date::text, arl_class, eps, afp, arl, ccf, phone, email, bank_account, active, third_id`;
const RUN_COLS = `id, period_start::text, period_end::text, kind, status, lines, totals, entry_id, notes, cune, created_at`;
const text = (v: unknown, max = 120) => String(v ?? '').trim().slice(0, max);
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v));

export async function loadPayrollSettings(uid: number): Promise<PayrollSettings> {
  const [r] = await query<{ s: PayrollSettings }>('SELECT payroll_settings AS s FROM users WHERE id = $1', [uid]);
  return { ...DEFAULT_PAYROLL, ...(r?.s ?? {}) };
}
export async function savePayrollSettings(uid: number, b: Record<string, unknown>) {
  const s: PayrollSettings = { exonerated: b.exonerated !== false, smmlv: Number(b.smmlv) > 0 ? Number(b.smmlv) : undefined, aux: Number(b.aux) > 0 ? Number(b.aux) : undefined };
  await query('UPDATE users SET payroll_settings = $2 WHERE id = $1', [uid, JSON.stringify(s)]);
  return s;
}

export const listEmployees = (uid: number) => query<Employee>(`SELECT ${EMP_COLS} FROM employees WHERE user_id = $1 ORDER BY active DESC, name`, [uid]);

export async function saveEmployee(uid: number, b: Record<string, unknown>, id?: number) {
  const name = text(b.name);
  if (!name) throw new AccError('Escribe el nombre del empleado.');
  const salary = Number(b.salary);
  if (!(salary > 0)) throw new AccError('Escribe el salario mensual.');
  const vals = [uid, name, text(b.doc_type, 10) || 'CC', cleanDoc(b.doc), text(b.position), salary, b.integral === true,
    isDate(b.start_date) ? b.start_date : null, isDate(b.end_date) ? b.end_date : null, Math.min(Math.max(Math.round(Number(b.arl_class) || 1), 1), 5),
    text(b.eps), text(b.afp), text(b.arl), text(b.ccf), text(b.phone, 40), text(b.email), text(b.bank_account, 80), b.active !== false];
  if (id) {
    const [row] = await query<Employee>(`UPDATE employees SET name=$2, doc_type=$3, doc=$4, position=$5, salary=$6, integral=$7, start_date=$8, end_date=$9, arl_class=$10,
      eps=$11, afp=$12, arl=$13, ccf=$14, phone=$15, email=$16, bank_account=$17, active=$18 WHERE id=$19 AND user_id=$1 RETURNING ${EMP_COLS}`, [...vals, id]);
    if (!row) throw new AccError('El empleado no existe.');
    return row;
  }
  const [row] = await query<Employee>(`INSERT INTO employees (user_id, name, doc_type, doc, position, salary, integral, start_date, end_date, arl_class, eps, afp, arl, ccf, phone, email, bank_account, active)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING ${EMP_COLS}`, vals);
  return row;
}

export async function deleteEmployee(uid: number, id: number) {
  const [used] = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM payroll_runs WHERE user_id = $1 AND lines @> $2::jsonb`, [uid, JSON.stringify([{ employee_id: id }])]);
  if (used.n) {
    await query('UPDATE employees SET active = false WHERE id = $1 AND user_id = $2', [id, uid]);
    return { retired: true };
  }
  await query('DELETE FROM employees WHERE id = $1 AND user_id = $2', [id, uid]);
  return { retired: false };
}

export const listRuns = (uid: number) => query<Run>(`SELECT ${RUN_COLS} FROM payroll_runs WHERE user_id = $1 ORDER BY period_end DESC, id DESC LIMIT 120`, [uid]);
export async function getRun(uid: number, id: number) {
  const [r] = await query<Run>(`SELECT ${RUN_COLS} FROM payroll_runs WHERE id = $1 AND user_id = $2`, [id, uid]);
  return r ?? null;
}

/** Calcula las líneas con los empleados guardados (salario, riesgo) y las novedades recibidas. */
async function compute(uid: number, periodEnd: string, input: { employee_id: number; nov: Novelties }[]) {
  const emps = new Map((await listEmployees(uid)).map((e) => [e.id, e]));
  const settings = await loadPayrollSettings(uid);
  const lines: RunLine[] = [];
  for (const l of input) {
    const e = emps.get(Number(l.employee_id));
    if (!e) continue;
    lines.push({ employee_id: e.id, nov: l.nov, slip: payslip(e, l.nov, periodEnd, settings) });
  }
  return { lines, totals: totals(lines.map((l) => l.slip)) };
}

/** Nueva liquidación con los empleados activos (30 días si es mensual, 15 si es quincenal). */
export async function createRun(uid: number, b: Record<string, unknown>) {
  const kind = b.kind === 'Quincenal' ? 'Quincenal' : 'Mensual';
  if (!isDate(b.period_start) || !isDate(b.period_end) || String(b.period_end) < String(b.period_start)) throw new AccError('Revisa las fechas del período.');
  const days = kind === 'Quincenal' ? 15 : 30;
  const emps = (await listEmployees(uid)).filter((e) => e.active && (!e.start_date || e.start_date <= String(b.period_end)) && (!e.end_date || e.end_date >= String(b.period_start)));
  if (!emps.length) throw new AccError('Primero agrega a tus empleados.');
  const { lines, totals: t } = await compute(uid, String(b.period_end), emps.map((e) => ({ employee_id: e.id, nov: { days } })));
  const [row] = await query<Run>(`INSERT INTO payroll_runs (user_id, period_start, period_end, kind, lines, totals) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${RUN_COLS}`,
    [uid, b.period_start, b.period_end, kind, JSON.stringify(lines), JSON.stringify(t)]);
  return row;
}

export async function updateRun(uid: number, id: number, b: Record<string, unknown>) {
  const run = await getRun(uid, id);
  if (!run) throw new AccError('La nómina no existe.');
  if (run.status !== 'Borrador') throw new AccError('Esta nómina ya está contabilizada. Anúlala para cambiarla.');
  const input = Array.isArray(b.lines) ? (b.lines as { employee_id: number; nov: Novelties }[]) : run.lines;
  const { lines, totals: t } = await compute(uid, run.period_end, input);
  const [row] = await query<Run>(`UPDATE payroll_runs SET lines = $3, totals = $4, notes = $5 WHERE id = $1 AND user_id = $2 RETURNING ${RUN_COLS}`,
    [id, uid, JSON.stringify(lines), JSON.stringify(t), text(b.notes ?? run.notes, 500)]);
  return row;
}

/** Tercero por nombre (entidades de seguridad social) o por documento (empleados), creándolo si falta. */
async function third(c: PoolClient, uid: number, kind: string, name: string, doc = '', docType = 'NIT') {
  if (!name) return null;
  const { rows: [found] } = await c.query(
    `SELECT id FROM acc_thirds WHERE user_id = $1 AND (($2 <> '' AND regexp_replace(upper(doc), '[\\s.\\-]', '', 'g') = $2) OR ($2 = '' AND lower(name) = lower($3))) LIMIT 1`, [uid, doc, name]);
  if (found) return found.id as number;
  const { rows: [row] } = await c.query(`INSERT INTO acc_thirds (user_id, doc_type, doc, name, kind) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [uid, docType, doc, name, kind]);
  return row.id as number;
}

const PAYROLL_CODES = ['510506', '510515', '510518', '510527', '510530', '510533', '510536', '510539', '510548', '510568', '510569', '510570', '510572', '510575', '510578',
  '250505', '237005', '237006', '237010', '238030', '238095', '136595', '251010', '251505', '252005', '252505'];

/** Crea las cuentas de nómina que le falten a quien empezó la contabilidad antes de que existieran. */
async function ensurePayrollAccounts(c: PoolClient, uid: number) {
  const base = pucBase().filter((a) => PAYROLL_CODES.some((code) => code.startsWith(a.code) || a.code === code));
  for (const a of base) {
    await c.query(`INSERT INTO acc_accounts (user_id, code, name, nature, postable, needs_third, active) VALUES ($1, $2, $3, $4, $5, $6, true) ON CONFLICT (user_id, code) DO NOTHING`,
      [uid, a.code, a.name, a.nature, a.postable, a.needs_third]);
  }
}

/** Contabiliza la nómina (comprobante NE) con un tercero por empleado y por entidad. */
export async function postRun(uid: number, id: number) {
  const run = await getRun(uid, id);
  if (!run) throw new AccError('La nómina no existe.');
  if (run.status !== 'Borrador') throw new AccError('Esta nómina ya está contabilizada.');
  if (!run.lines.length) throw new AccError('La nómina no tiene empleados.');
  await assertPeriodOpen(uid, run.period_end);
  await ensureSetup(uid);
  const emps = new Map((await listEmployees(uid)).map((e) => [e.id, e]));
  return tx(async (c) => {
    await ensurePayrollAccounts(c, uid);
    const empThird = new Map<number, number | null>();
    const entityThird = new Map<string, number | null>();
    for (const l of run.lines) {
      const e = emps.get(l.employee_id);
      if (!e) continue;
      let t = e.third_id;
      if (!t) {
        t = await third(c, uid, 'Empleado', e.name, cleanDoc(e.doc), e.doc_type || 'CC');
        await c.query('UPDATE employees SET third_id = $3 WHERE id = $1 AND user_id = $2', [e.id, uid, t]);
      }
      empThird.set(e.id, t);
      for (const [k, name] of [['eps', e.eps], ['afp', e.afp], ['arl', e.arl], ['ccf', e.ccf]] as const) {
        if (name && !entityThird.has(`${k}|${name}`)) entityThird.set(`${k}|${name}`, await third(c, uid, 'Entidad', name));
      }
    }
    const lines = payrollLines(run.lines.map((l) => l.slip)).map((l) => {
      const e = l.employee_id ? emps.get(l.employee_id) : undefined;
      const entityName = l.entity && e ? e[l.entity] : '';
      const third_id = (l.entity && entityName ? entityThird.get(`${l.entity}|${entityName}`) : null) ?? (l.employee_id ? empThird.get(l.employee_id) ?? null : null);
      return { account_code: l.account_code, third_id, cost_center_id: null, description: l.description, debit: l.debit, credit: l.credit };
    });
    const entryId = await insertEntry(c, uid, {
      type: 'NE', entry_date: run.period_end, description: `Nómina ${run.kind.toLowerCase()} del ${run.period_start} al ${run.period_end}`,
      third_id: null, source: 'nomina', source_ref: String(run.id), lines,
    });
    await c.query(`UPDATE payroll_runs SET status = 'Contabilizada', entry_id = $3 WHERE id = $1 AND user_id = $2`, [id, uid, entryId]);
    return { entry_id: entryId };
  });
}

export async function voidRun(uid: number, id: number) {
  const run = await getRun(uid, id);
  if (!run) throw new AccError('La nómina no existe.');
  if (run.status === 'Borrador') {
    await query('DELETE FROM payroll_runs WHERE id = $1 AND user_id = $2', [id, uid]);
    return { deleted: true };
  }
  await assertPeriodOpen(uid, run.period_end);
  await tx(async (c) => {
    // Se libera la referencia para poder contabilizarla otra vez después de corregirla.
    await c.query(`UPDATE acc_entries SET status = 'Anulado', source_ref = source_ref || ':anulada:' || id WHERE user_id = $1 AND source = 'nomina' AND source_ref = $2`, [uid, String(id)]);
    await c.query(`UPDATE payroll_runs SET status = 'Borrador', entry_id = NULL WHERE id = $1 AND user_id = $2`, [id, uid]);
  });
  return { deleted: false };
}

/** Guarda el CUNE que devuelve la DIAN (solución gratuita o proveedor) al transmitir la nómina electrónica de un empleado. */
export async function setCune(uid: number, id: number, employeeId: number, cune: string) {
  const [row] = await query<Run>(`UPDATE payroll_runs SET cune = jsonb_set(cune, ARRAY[$3::text], to_jsonb($4::text)) WHERE id = $1 AND user_id = $2 RETURNING ${RUN_COLS}`,
    [id, uid, String(employeeId), cune.trim().slice(0, 120)]);
  if (!row) throw new AccError('La nómina no existe.');
  return row;
}
