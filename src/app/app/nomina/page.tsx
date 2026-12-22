'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import PlanGate from '@/components/PlanGate';
import Attachments from '@/components/Attachments';
import { api, downloadCsv } from '@/lib/client';
import { money } from '@/lib/format';
import { waLink } from '@/lib/collect';
import { usePlan } from '@/lib/use-plan';
import { ARL_RATES, pilaSummary, yearValues, type Novelties, type PayrollSettings, type Payslip, type YearValues } from '@/lib/nomina-core';
import type { Employee, Run } from '@/lib/nomina';

type Data = { employees: Employee[]; runs: Run[]; settings: PayrollSettings; years: Record<number, YearValues> };
const EMPTY: Partial<Employee> = { name: '', doc_type: 'CC', doc: '', position: '', salary: 0, integral: false, arl_class: 1, eps: '', afp: '', arl: '', ccf: '', phone: '', email: '', bank_account: '', start_date: null, active: true };
const NOV: [keyof Novelties, string][] = [['days', 'Días'], ['hed', 'H. extra diurnas'], ['hen', 'H. extra nocturnas'], ['hedf', 'Extra diurna dom./fest.'], ['henf', 'Extra nocturna dom./fest.'], ['rn', 'Horas recargo nocturno'], ['rdf', 'Horas dominical/festivo'], ['commissions', 'Comisiones $'], ['bonus', 'Bonificación salarial $'], ['bonus_ns', 'Bonificación no salarial $'], ['loans', 'Cuota préstamo $'], ['other_ded', 'Otros descuentos $']];

function today() { return new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10); }
function monthBounds(d = today()) {
  const [y, m] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${d.slice(0, 7)}-01`, end: `${d.slice(0, 7)}-${String(last).padStart(2, '0')}`, mid: `${d.slice(0, 7)}-15`, next: `${d.slice(0, 7)}-16` };
}

function Nomina() {
  const plan = usePlan();
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<'liq' | 'emp' | 'cfg'>('liq');
  const [emp, setEmp] = useState<Partial<Employee> | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [newRun, setNewRun] = useState(() => { const b = monthBounds(); return { kind: 'Mensual', period_start: b.start, period_end: b.end }; });
  const load = () => api<Data>('/api/nomina').then((d) => { setData(d); if (!d.employees.length) setTab('emp'); }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const emps = useMemo(() => new Map((data?.employees ?? []).map((e) => [e.id, e])), [data]);
  const year = Number(today().slice(0, 4));
  const yv = yearValues(year, { smmlv: data?.settings.smmlv, aux: data?.settings.aux });

  const run1 = async (fn: () => Promise<unknown>, ok = '') => { setError(''); setMsg(''); try { await fn(); if (ok) setMsg(ok); } catch (e) { setError((e as Error).message); } };

  async function saveEmp() {
    if (!emp) return;
    await run1(async () => {
      await api(emp.id ? `/api/nomina/empleados/${emp.id}` : '/api/nomina/empleados', { method: emp.id ? 'PUT' : 'POST', body: emp });
      setEmp(null);
      await load();
    }, 'Empleado guardado.');
  }
  async function delEmp(e: Employee) {
    if (!window.confirm(`¿Borrar a ${e.name}? Si ya tiene nóminas, queda como retirado.`)) return;
    await run1(async () => { await api(`/api/nomina/empleados/${e.id}`, { method: 'DELETE' }); await load(); });
  }
  async function createRun() {
    await run1(async () => { const r = await api<Run>('/api/nomina', { method: 'POST', body: newRun }); setRun(r); await load(); });
  }
  const setNov = (i: number, k: keyof Novelties, v: string) => run && setRun({ ...run, lines: run.lines.map((l, j) => (j === i ? { ...l, nov: { ...l.nov, [k]: Number(v.replace(/[^\d.]/g, '')) || 0 } } : l)) });
  async function saveRun() {
    if (!run) return;
    await run1(async () => { const r = await api<Run>(`/api/nomina/${run.id}`, { method: 'PUT', body: { lines: run.lines.map((l) => ({ employee_id: l.employee_id, nov: l.nov })), notes: run.notes } }); setRun(r); await load(); }, 'Nómina recalculada.');
  }
  async function postRun() {
    if (!run) return;
    if (!window.confirm('¿Contabilizar esta nómina? Se crea el comprobante NE con gastos, aportes y provisiones.')) return;
    await run1(async () => { await saveRun(); await api(`/api/nomina/${run.id}`, { method: 'POST' }); setRun(await api<{ run: Run }>(`/api/nomina/${run.id}`).then((d) => d.run)); await load(); }, 'Nómina contabilizada.');
  }
  async function voidRun(r: Run) {
    if (!window.confirm(r.status === 'Borrador' ? '¿Borrar este borrador?' : '¿Anular la contabilización? La nómina vuelve a borrador para corregirla.')) return;
    await run1(async () => { const d = await api<{ deleted: boolean }>(`/api/nomina/${r.id}`, { method: 'DELETE' }); setRun(d.deleted ? null : await api<{ run: Run }>(`/api/nomina/${r.id}`).then((x) => x.run)); await load(); });
  }
  async function saveCfg(s: PayrollSettings) {
    await run1(async () => { await api('/api/nomina', { method: 'POST', body: { accion: 'config', ...s } }); await load(); }, 'Configuración guardada.');
  }
  function slipText(s: Payslip) {
    return [`Desprendible de nómina ${run?.period_start} a ${run?.period_end}`, `${s.name} (${s.doc})`, `Básico (${s.days} días): ${money(s.basic)}`,
      s.overtime ? `Extras y recargos: ${money(s.overtime)}` : '', s.commissions ? `Comisiones: ${money(s.commissions)}` : '', s.bonus + s.bonus_ns ? `Bonificaciones: ${money(s.bonus + s.bonus_ns)}` : '',
      s.transport ? `Auxilio de transporte: ${money(s.transport)}` : '', `Salud 4 %: −${money(s.health)}`, `Pensión 4 %: −${money(s.pension)}`, s.fsp ? `Fondo de solidaridad: −${money(s.fsp)}` : '',
      s.loans ? `Préstamo: −${money(s.loans)}` : '', s.other_ded ? `Otros descuentos: −${money(s.other_ded)}` : '', `Neto a pagar: ${money(s.net)}`].filter(Boolean).join('\n');
  }

  if (!data) return error ? <div className="alert bad">{error}</div> : <p className="muted">Cargando…</p>;
  const t = run?.totals ?? {};
  const pila = run ? pilaSummary(run.lines.map((l) => { const e = emps.get(l.employee_id); return { ...l.slip, eps: e?.eps, afp: e?.afp, arl_name: e?.arl, ccf_name: e?.ccf }; })) : [];
  return (
    <>
      <div className="page-head no-print">
        <h1>Nómina</h1>
        <p className="muted">Liquida sueldos, horas extra, aportes y prestaciones con los valores de ley de {year} (mínimo {money(yv.smmlv)}, auxilio {money(yv.aux)}). Te da el desprendible de cada empleado, lo que pagas en la PILA y el asiento contable.</p>
      </div>
      <nav className="subnav no-print">
        <a href="#" className={tab === 'liq' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setTab('liq'); }}>Liquidaciones</a>
        <a href="#" className={tab === 'emp' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setTab('emp'); }}>Empleados ({data.employees.filter((e) => e.active).length})</a>
        <a href="#" className={tab === 'cfg' ? 'active' : ''} onClick={(e) => { e.preventDefault(); setTab('cfg'); }}>Configuración</a>
      </nav>
      {error && <div className="alert bad no-print">{error}</div>}
      {msg && <div className="alert no-print">{msg}</div>}

      {tab === 'emp' && (
        <section className="card no-print">
          <div className="row"><h2 className="grow">Empleados</h2><button type="button" className="shrink" onClick={() => setEmp({ ...EMPTY, salary: yv.smmlv })}>+ Agregar empleado</button></div>
          {!data.employees.length && !emp && <p className="muted small">Agrega a las personas que tienes con contrato laboral. A contratistas por prestación de servicios regístralos como compra (cuenta de cobro o documento soporte).</p>}
          {emp && (
            <div className="card" style={{ background: 'var(--bg)' }}>
              <div className="row">
                <div className="field"><label htmlFor="en">Nombre completo</label><input id="en" value={emp.name ?? ''} onChange={(e) => setEmp({ ...emp, name: e.target.value })} /></div>
                <div className="field shrink"><label htmlFor="edt">Tipo</label><select id="edt" value={emp.doc_type} onChange={(e) => setEmp({ ...emp, doc_type: e.target.value })}><option>CC</option><option>CE</option><option>PPT</option><option>PA</option></select></div>
                <div className="field"><label htmlFor="ed">Documento</label><input id="ed" value={emp.doc ?? ''} onChange={(e) => setEmp({ ...emp, doc: e.target.value })} /></div>
              </div>
              <div className="row">
                <div className="field"><label htmlFor="ep">Cargo</label><input id="ep" value={emp.position ?? ''} onChange={(e) => setEmp({ ...emp, position: e.target.value })} /></div>
                <div className="field"><label htmlFor="es">Salario mensual</label><input id="es" inputMode="numeric" value={emp.salary || ''} onChange={(e) => setEmp({ ...emp, salary: Number(e.target.value.replace(/\D/g, '')) })} /></div>
                <div className="field"><label htmlFor="esd">Fecha de ingreso</label><input id="esd" type="date" value={emp.start_date ?? ''} onChange={(e) => setEmp({ ...emp, start_date: e.target.value || null })} /></div>
              </div>
              {(emp.salary ?? 0) > 0 && (emp.salary ?? 0) < yv.smmlv && <p className="warn-text small">El salario está por debajo del mínimo ({money(yv.smmlv)}). Si trabaja medio tiempo, liquídalo por días.</p>}
              <div className="row">
                <div className="field"><label htmlFor="eeps">EPS</label><input id="eeps" value={emp.eps ?? ''} onChange={(e) => setEmp({ ...emp, eps: e.target.value })} placeholder="Ej.: Sura EPS" /></div>
                <div className="field"><label htmlFor="eafp">Fondo de pensiones</label><input id="eafp" value={emp.afp ?? ''} onChange={(e) => setEmp({ ...emp, afp: e.target.value })} placeholder="Ej.: Colpensiones" /></div>
                <div className="field"><label htmlFor="eccf">Caja de compensación</label><input id="eccf" value={emp.ccf ?? ''} onChange={(e) => setEmp({ ...emp, ccf: e.target.value })} placeholder="Ej.: Comfama" /></div>
              </div>
              <div className="row">
                <div className="field"><label htmlFor="earl">ARL</label><input id="earl" value={emp.arl ?? ''} onChange={(e) => setEmp({ ...emp, arl: e.target.value })} /></div>
                <div className="field shrink"><label htmlFor="ercl">Riesgo</label><select id="ercl" value={emp.arl_class} onChange={(e) => setEmp({ ...emp, arl_class: Number(e.target.value) })}>{Object.entries(ARL_RATES).map(([k, v]) => <option key={k} value={k}>Clase {k} ({v} %)</option>)}</select></div>
                <div className="field"><label htmlFor="eph">Celular</label><input id="eph" inputMode="tel" value={emp.phone ?? ''} onChange={(e) => setEmp({ ...emp, phone: e.target.value })} /></div>
                <div className="field"><label htmlFor="eba">Cuenta para pagarle</label><input id="eba" value={emp.bank_account ?? ''} onChange={(e) => setEmp({ ...emp, bank_account: e.target.value })} placeholder="Banco y número o Nequi" /></div>
              </div>
              <label className="check"><input type="checkbox" checked={!!emp.integral} onChange={(e) => setEmp({ ...emp, integral: e.target.checked })} /> Salario integral (mínimo 13 salarios mínimos; ya incluye prestaciones)</label>
              {emp.id && <label className="check"><input type="checkbox" checked={emp.active !== false} onChange={(e) => setEmp({ ...emp, active: e.target.checked })} /> Activo (desmárcalo si se retiró)</label>}
              <div className="row"><button type="button" onClick={saveEmp}>Guardar</button><button type="button" className="ghost shrink" onClick={() => setEmp(null)}>Cancelar</button></div>
            </div>
          )}
          {data.employees.map((e) => (
            <div key={e.id} className="check-row">
              <span className="grow"><strong>{e.name}</strong>{!e.active && <span className="muted"> · retirado</span>}<br /><span className="muted small">{e.position || 'Sin cargo'} · {money(e.salary)}{e.integral ? ' integral' : ''} · riesgo {e.arl_class}</span></span>
              <button type="button" className="ghost shrink" onClick={() => setEmp(e)}>Editar</button>
              <button type="button" className="ghost shrink" aria-label={`Borrar ${e.name}`} onClick={() => delEmp(e)}>✕</button>
            </div>
          ))}
        </section>
      )}

      {tab === 'cfg' && <Config settings={data.settings} year={year} yv={yv} onSave={saveCfg} />}

      {tab === 'liq' && !run && (
        <>
          <section className="card no-print">
            <h2>Nueva liquidación</h2>
            <div className="row" style={{ alignItems: 'end' }}>
              <div className="field shrink"><label htmlFor="nk">Período</label>
                <select id="nk" value={newRun.kind} onChange={(e) => { const b = monthBounds(newRun.period_start); setNewRun(e.target.value === 'Quincenal' ? { kind: 'Quincenal', period_start: b.start, period_end: b.mid } : { kind: 'Mensual', period_start: b.start, period_end: b.end }); }}>
                  <option>Mensual</option><option>Quincenal</option>
                </select>
              </div>
              <div className="field"><label htmlFor="ns">Desde</label><input id="ns" type="date" value={newRun.period_start} onChange={(e) => setNewRun({ ...newRun, period_start: e.target.value })} /></div>
              <div className="field"><label htmlFor="ne">Hasta</label><input id="ne" type="date" value={newRun.period_end} onChange={(e) => setNewRun({ ...newRun, period_end: e.target.value })} /></div>
              <div className="field shrink"><label>&nbsp;</label><button type="button" onClick={createRun} disabled={!data.employees.some((e) => e.active)}>Liquidar</button></div>
            </div>
            {!data.employees.some((e) => e.active) && <p className="muted small">Primero agrega a tus empleados.</p>}
          </section>
          <section className="card no-print">
            <h2>Liquidaciones</h2>
            {!data.runs.length && <p className="muted small">Aún no hay nóminas.</p>}
            {data.runs.map((r) => (
              <div key={r.id} className="check-row">
                <span className="grow"><strong>{r.kind} {r.period_start} a {r.period_end}</strong><br /><span className="muted small">{r.status} · {r.lines.length} empleado(s) · neto {money(r.totals.net ?? 0)} · costo total {money(r.totals.cost ?? 0)}</span></span>
                <button type="button" className="ghost shrink" onClick={() => setRun(r)}>Abrir</button>
              </div>
            ))}
          </section>
        </>
      )}

      {tab === 'liq' && run && (
        <>
          <section className="card no-print">
            <div className="row"><h2 className="grow">Nómina {run.kind.toLowerCase()} {run.period_start} a {run.period_end} · {run.status}</h2><button type="button" className="ghost shrink" onClick={() => setRun(null)}>← Volver</button></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Empleado</th>{NOV.map(([k, l]) => <th key={k} className="small">{l}</th>)}<th>Neto</th></tr></thead>
                <tbody>
                  {run.lines.map((l, i) => (
                    <tr key={l.employee_id}>
                      <td><strong>{l.slip.name}</strong></td>
                      {NOV.map(([k]) => (
                        <td key={k}><input aria-label={`${k} ${l.slip.name}`} style={{ width: k === 'days' ? 52 : 90 }} inputMode="numeric" disabled={run.status !== 'Borrador'} value={l.nov[k] ?? ''} onChange={(e) => setNov(i, k, e.target.value)} /></td>
                      ))}
                      <td className="num"><strong>{money(l.slip.net)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {run.status === 'Borrador' && (
              <div className="row" style={{ marginTop: 10 }}>
                <button type="button" onClick={saveRun}>Recalcular y guardar</button>
                {plan.can('advanced') ? <button type="button" className="ghost" onClick={postRun}>Contabilizar</button> : <span className="muted small">Con el plan Pro+Plus se contabiliza sola.</span>}
                <button type="button" className="ghost shrink" onClick={() => voidRun(run)}>Borrar borrador</button>
              </div>
            )}
            {run.status === 'Contabilizada' && (
              <div className="row" style={{ marginTop: 10 }}>
                <Link className="btn ghost shrink" href="/app/contabilidad/comprobantes">Ver comprobante NE</Link>
                <button type="button" className="ghost shrink" onClick={() => voidRun(run)}>Anular contabilización</button>
              </div>
            )}
          </section>

          <section className="card">
            <h2>Resumen</h2>
            <div className="kpis">
              <div className="kpi"><div className="label">Devengado</div><div className="value">{money(t.earned ?? 0)}</div></div>
              <div className="kpi"><div className="label">Deducciones</div><div className="value">{money(t.deductions ?? 0)}</div></div>
              <div className="kpi"><div className="label">Neto a pagar</div><div className="value">{money(t.net ?? 0)}</div></div>
              <div className="kpi"><div className="label">Aportes empresa</div><div className="value">{money(t.employer ?? 0)}</div></div>
              <div className="kpi"><div className="label">Prestaciones (provisión)</div><div className="value">{money(t.provisions ?? 0)}</div></div>
              <div className="kpi"><div className="label">Costo total</div><div className="value">{money(t.cost ?? 0)}</div></div>
            </div>
            <h3>Para pagar la planilla PILA</h3>
            <div className="table-wrap"><table><thead><tr><th>Concepto</th><th>Entidad</th><th className="num">Valor</th></tr></thead>
              <tbody>{pila.map((p) => <tr key={p.kind + p.entity}><td>{p.kind}</td><td>{p.entity}</td><td className="num">{money(p.value)}</td></tr>)}
                <tr><td colSpan={2}><strong>Total PILA</strong></td><td className="num"><strong>{money(pila.reduce((a, p) => a + p.value, 0))}</strong></td></tr></tbody></table></div>
            <p className="muted small">Nómina electrónica: si estás obligado, transmítela cada mes en la solución gratuita de la DIAN (Muisca → Nómina electrónica) con los valores del Excel y registra el CUNE de cada empleado; o conéctala con un proveedor tecnológico.</p>
            <p className="muted small">Paga la planilla en un operador PILA (Aportes en Línea, SOI, Mi Planilla o el de tu banco) con estos valores. Las cesantías se consignan al fondo antes del 14 de febrero y la prima se paga en junio y diciembre.</p>
            <div className="row no-print">
              <button type="button" className="ghost shrink" onClick={() => window.print()}>Imprimir desprendibles</button>
              <button type="button" className="ghost shrink" onClick={() => downloadCsv(`nomina-${run.period_end}.csv`,
                ['Empleado', 'Documento', 'Días', 'Básico', 'Extras', 'Comisiones', 'Bonificaciones', 'Auxilio', 'Devengado', 'Salud', 'Pensión', 'FSP', 'Préstamos', 'Otros', 'Neto', 'Salud empresa', 'Pensión empresa', 'ARL', 'Caja', 'ICBF', 'SENA', 'Cesantías', 'Intereses', 'Prima', 'Vacaciones', 'Costo total'],
                run.lines.map(({ slip: s }) => [s.name, s.doc, s.days, s.basic, s.overtime, s.commissions, s.bonus + s.bonus_ns, s.transport, s.earned, s.health, s.pension, s.fsp, s.loans, s.other_ded, s.net, s.er_health, s.er_pension, s.arl, s.ccf, s.icbf, s.sena, s.cesantias, s.intereses, s.prima, s.vacaciones, s.cost]))}>Exportar a Excel</button>
            </div>
            <Attachments tipo="nomina" id={run.id} title="Soportes (planilla PILA pagada, transferencias)" />
          </section>

          {run.lines.map(({ slip: s }) => (
            <section key={s.employee_id} className="card payslip">
              <div className="row"><h3 className="grow">{s.name} · {s.doc}</h3>
                <a className="btn ghost shrink no-print" target="_blank" rel="noopener noreferrer" href={waLink(emps.get(s.employee_id)?.phone ?? '', slipText(s))}>Enviar por WhatsApp</a>
                <button type="button" className="ghost shrink no-print" title="Nómina electrónica: el código que te da la DIAN al transmitirla" onClick={async () => {
                  const c = window.prompt('CUNE que te dio la DIAN al transmitir la nómina electrónica de este empleado:', run.cune?.[s.employee_id] ?? '');
                  if (c == null) return;
                  await run1(async () => setRun(await api<Run>(`/api/nomina/${run.id}`, { method: 'PUT', body: { employee_id: s.employee_id, cune: c } })), 'CUNE guardado.');
                }}>{run.cune?.[s.employee_id] ? 'CUNE ✓' : 'Registrar CUNE'}</button></div>
              <p className="muted small">Período {run.period_start} a {run.period_end} · {s.days} días · IBC {money(s.ibc)}{run.cune?.[s.employee_id] ? ` · CUNE ${run.cune[s.employee_id].slice(0, 16)}…` : ''}</p>
              <div className="grid2">
                <div>
                  <strong>Devengado</strong>
                  <div className="kv"><span>Salario básico</span><span>{money(s.basic)}</span></div>
                  {s.overtime > 0 && <div className="kv"><span>Extras y recargos</span><span>{money(s.overtime)}</span></div>}
                  {s.commissions > 0 && <div className="kv"><span>Comisiones</span><span>{money(s.commissions)}</span></div>}
                  {s.bonus + s.bonus_ns > 0 && <div className="kv"><span>Bonificaciones</span><span>{money(s.bonus + s.bonus_ns)}</span></div>}
                  {s.transport > 0 && <div className="kv"><span>Auxilio de transporte</span><span>{money(s.transport)}</span></div>}
                  <div className="kv"><strong>Total devengado</strong><strong>{money(s.earned)}</strong></div>
                </div>
                <div>
                  <strong>Deducciones</strong>
                  <div className="kv"><span>Salud (4 %)</span><span>{money(s.health)}</span></div>
                  <div className="kv"><span>Pensión (4 %)</span><span>{money(s.pension)}</span></div>
                  {s.fsp > 0 && <div className="kv"><span>Fondo de solidaridad</span><span>{money(s.fsp)}</span></div>}
                  {s.loans > 0 && <div className="kv"><span>Préstamo</span><span>{money(s.loans)}</span></div>}
                  {s.other_ded > 0 && <div className="kv"><span>Otros descuentos</span><span>{money(s.other_ded)}</span></div>}
                  <div className="kv"><strong>Neto a pagar</strong><strong>{money(s.net)}</strong></div>
                </div>
              </div>
            </section>
          ))}
        </>
      )}
    </>
  );
}

function Config({ settings, year, yv, onSave }: { settings: PayrollSettings; year: number; yv: YearValues; onSave: (s: PayrollSettings) => void }) {
  const [s, setS] = useState(settings);
  return (
    <section className="card no-print">
      <h2>Configuración</h2>
      <label className="check"><input type="checkbox" checked={s.exonerated} onChange={(e) => setS({ ...s, exonerated: e.target.checked })} /> Estoy exonerado de salud del empleador, SENA e ICBF (art. 114-1 del Estatuto Tributario)</label>
      <p className="muted small">Aplica a sociedades y a personas naturales que tienen 2 o más empleados, por los trabajadores que ganan menos de 10 salarios mínimos. Si no estás seguro, pregúntale a tu contador: cambia bastante el costo.</p>
      <p className="small">Valores de {year}: mínimo {money(yv.smmlv)} y auxilio de transporte {money(yv.aux)} ({yv.source}). Si cambian, escríbelos aquí:</p>
      <div className="row">
        <div className="field"><label htmlFor="cs">Salario mínimo</label><input id="cs" inputMode="numeric" value={s.smmlv ?? ''} placeholder={String(yv.smmlv)} onChange={(e) => setS({ ...s, smmlv: Number(e.target.value.replace(/\D/g, '')) || undefined })} /></div>
        <div className="field"><label htmlFor="ca">Auxilio de transporte</label><input id="ca" inputMode="numeric" value={s.aux ?? ''} placeholder={String(yv.aux)} onChange={(e) => setS({ ...s, aux: Number(e.target.value.replace(/\D/g, '')) || undefined })} /></div>
      </div>
      <p className="muted small">La jornada (44 h, 42 h desde el 15 de julio de 2026) y el recargo dominical (90 % desde julio de 2026, 100 % desde julio de 2027) se aplican solos según la fecha del período.</p>
      <button type="button" onClick={() => onSave(s)}>Guardar</button>
    </section>
  );
}

export default function Page() {
  return <PlanGate feature="save" title="Nómina"><Nomina /></PlanGate>;
}
