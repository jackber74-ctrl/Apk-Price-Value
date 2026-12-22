'use client';
import { useEffect, useMemo, useState } from 'react';
import { api, list } from '@/lib/client';
import { money } from '@/lib/format';
import type { Account } from '@/lib/acc/core';
import { parseAmount, parseTable } from '@/lib/acc/io';
import { downloadXlsx } from '@/lib/acc/download';
import type { BankLine, Suggestion } from '@/lib/acc/bank';
import CrudTable from '@/components/CrudTable';

type Opt = { id: number; name: string };
type Rule = { id: number; name: string; match_text: string; direction: string; min_amount: number | null; max_amount: number | null; account_code: string; third_id: number | null; cost_center_id: number | null; auto: boolean; active: boolean };
type Recon = { books: number; pending: number; pending_n: number; transit: number; expectedStatement: number; statementBalance: number | null; difference: number | null; notInStatement: { id: number; entry_date: string; number: string; description: string; amount: number }[] };
type Edit = { id: number; account_code: string; third_id: string; cost_center_id: string; rule: boolean; keyword: string; auto: boolean };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export default function Bancos() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [thirds, setThirds] = useState<Opt[]>([]);
  const [centers, setCenters] = useState<Opt[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [cuenta, setCuenta] = useState('111005');
  const [estado, setEstado] = useState('pendiente');
  const [data, setData] = useState<{ rows: BankLine[]; suggestions: Record<number, Suggestion>; keywords: Record<number, string> }>({ rows: [], suggestions: {}, keywords: {} });
  const [preview, setPreview] = useState<{ table: string[][]; total: number; errors: string[]; name: string } | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [recon, setRecon] = useState<Recon | null>(null);
  const [saldo, setSaldo] = useState('');
  const [hasta, setHasta] = useState(today());
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const names = useMemo(() => new Map(accounts.map((a) => [a.code, a.name])), [accounts]);
  const banks = accounts.filter((a) => a.postable && a.active && a.code.startsWith('11'));
  const postable = accounts.filter((a) => a.postable && a.active);

  const load = () => api<typeof data>(`/api/contabilidad/bancos?cuenta=${cuenta}&estado=${estado}`).then(setData).catch((e) => setError(e.message));
  const loadRecon = () => api<Recon>(`/api/contabilidad/bancos/conciliacion?cuenta=${cuenta}&hasta=${hasta}${saldo ? `&saldo=${Math.abs(parseAmount(saldo)) * (parseAmount(saldo) < 0 ? -1 : 1)}` : ''}`).then(setRecon).catch(() => {});
  useEffect(() => {
    api<{ rows: Account[] }>('/api/contabilidad/cuentas').then((d) => setAccounts(d.rows)).catch((e) => setError(e.message));
    list<Opt>('acc_thirds').then(setThirds).catch(() => {});
    list<Opt>('acc_cost_centers').then(setCenters).catch(() => {});
    list<Rule>('acc_rules').then(setRules).catch(() => {});
  }, []);
  useEffect(() => { load(); loadRecon(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cuenta, estado]);

  async function onFile(f?: File) {
    setMsg(''); setError('');
    if (!f) return;
    try {
      const table = parseTable(f.name, new Uint8Array(await f.arrayBuffer()));
      const r = await api<{ total: number; errors: string[] }>('/api/contabilidad/bancos', { method: 'POST', body: { accion: 'importar', cuenta, tabla: table, probar: true } });
      setPreview({ table, total: r.total, errors: r.errors, name: f.name });
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function doImport() {
    if (!preview) return;
    setBusy(true);
    try {
      const r = await api<{ created: number; duplicates: number; auto: number; enLibros: number; facturas: number }>('/api/contabilidad/bancos', { method: 'POST', body: { accion: 'importar', cuenta, tabla: preview.table } });
      const solos = [
        r.auto ? `${r.auto} con tus reglas` : '',
        r.enLibros ? `${r.enLibros} que ya estaban en libros` : '',
        r.facturas ? `${r.facturas} pago(s) de facturas (quedaron abonados en la factura)` : '',
      ].filter(Boolean);
      setMsg(`Importados ${r.created} movimientos${r.duplicates ? ` (${r.duplicates} ya estaban)` : ''}.${solos.length ? ` Se conciliaron solos: ${solos.join(', ')}.` : ''}`);
      setPreview(null);
      load(); loadRecon();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function act(id: number, body: Record<string, unknown>) {
    setError('');
    try {
      await api(`/api/contabilidad/bancos/${id}`, { method: 'POST', body });
      setEdit(null);
      load(); loadRecon();
      if (body.regla) list<Rule>('acc_rules').then(setRules).catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function accept(l: BankLine, s: Suggestion) {
    if (s.kind === 'match') act(l.id, { accion: 'conciliar', linea: s.line_id });
    else if (s.kind === 'invoice') act(l.id, { accion: 'pagar-factura', factura: s.invoice_id });
    else act(l.id, { accion: 'contabilizar', account_code: s.account_code, third_id: s.third_id, cost_center_id: s.kind === 'rule' ? s.cost_center_id : null, rule_id: s.kind === 'rule' ? s.rule_id : undefined });
  }
  async function applyAll() {
    setBusy(true); setError('');
    try {
      const r = await api<{ done: number; errors: string[] }>('/api/contabilidad/bancos', { method: 'POST', body: { accion: 'aplicar', cuenta } });
      setMsg(`Se aplicaron ${r.done} sugerencias.`);
      if (r.errors.length) setError(r.errors.slice(0, 3).join(' · '));
      load(); loadRecon();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const nSug = Object.keys(data.suggestions).length;
  const sugText = (s: Suggestion) =>
    s.kind === 'match' ? `Ya está en libros: ${s.number} · ${s.description}` :
    s.kind === 'invoice' ? `Pago de la factura ${s.number}${s.customer ? ` de ${s.customer}` : ''}` :
    s.kind === 'rule' ? `Regla «${s.rule_name}» → ${s.account_code} ${names.get(s.account_code) ?? ''}` :
    `Como «${s.from.slice(0, 30)}» → ${s.account_code} ${names.get(s.account_code) ?? ''}`;

  return (
    <>
      <div className="page-head">
        <h1>Bancos y conciliación</h1>
        <p className="muted">Sube el extracto de tu banco o billetera. La app reconoce lo que ya está en libros, aplica tus reglas y aprende de cómo clasificas cada movimiento.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}
      <section className="card">
        <div className="row">
          <div className="field">
            <label htmlFor="cu">Cuenta</label>
            <select id="cu" value={cuenta} onChange={(e) => setCuenta(e.target.value)}>
              {banks.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
            </select>
          </div>
          <div className="field shrink">
            <label className="btn" style={{ margin: 0, color: 'var(--accent-ink)' }}>
              Subir extracto (Excel o CSV)
              <input type="file" accept=".xlsx,.csv,.txt" style={{ display: 'none' }} onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>
          <div className="field shrink">
            <button type="button" className="ghost" onClick={() => downloadXlsx('Plantilla extracto', [{ name: 'Extracto', headers: ['Fecha', 'Descripción', 'Referencia', 'Valor'], rows: [['2026-12-01', 'PAGO PSE CLARO', '123', -89900], ['2026-12-02', 'TRANSFERENCIA DE ANA PEREZ', '', 120000]] }])}>Plantilla</button>
          </div>
        </div>
        {preview && (
          <div className="alert" style={{ marginTop: 10 }}>
            {preview.name}: {preview.total} movimientos para importar en {cuenta}.{preview.errors.length ? ` ${preview.errors.length} filas se omiten.` : ''}{' '}
            <button type="button" className="shrink" disabled={busy || !preview.total} onClick={doImport}>Importar</button>{' '}
            <button type="button" className="ghost shrink" onClick={() => setPreview(null)}>Cancelar</button>
          </div>
        )}
      </section>

      {recon && (
        <section className="card">
          <h2>Conciliación</h2>
          <div className="row">
            <div className="field"><label htmlFor="ha">A la fecha</label><input id="ha" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
            <div className="field"><label htmlFor="sa">Saldo final según el extracto</label><input id="sa" inputMode="decimal" placeholder="Opcional" value={saldo} onChange={(e) => setSaldo(e.target.value)} /></div>
            <div className="field shrink"><button type="button" className="ghost" onClick={loadRecon}>Calcular</button></div>
          </div>
          <div className="kv"><span>Saldo en libros</span><strong>{money(recon.books)}</strong></div>
          <div className="kv"><span>+ Movimientos del extracto aún sin contabilizar ({recon.pending_n})</span><strong>{money(recon.pending)}</strong></div>
          <div className="kv"><span>− Movimientos en libros que el banco aún no muestra ({recon.notInStatement.length})</span><strong>{money(recon.transit)}</strong></div>
          <div className="kv"><span>Saldo esperado en el extracto</span><strong>{money(recon.expectedStatement)}</strong></div>
          {recon.difference != null && (
            <div className="kv"><span>Diferencia con el extracto</span><strong className={Math.abs(recon.difference) < 1 ? 'diff-ok' : 'diff-bad'}>{Math.abs(recon.difference) < 1 ? '✓ Conciliado' : money(recon.difference)}</strong></div>
          )}
          {recon.notInStatement.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary className="small">Ver movimientos en libros sin extracto</summary>
              <table className="acc-table" style={{ marginTop: 6 }}><tbody>
                {recon.notInStatement.map((x) => <tr key={x.id}><td>{x.entry_date}</td><td>{x.number}</td><td>{x.description}</td><td className="num">{money(x.amount)}</td></tr>)}
              </tbody></table>
            </details>
          )}
        </section>
      )}

      <div className="row" style={{ marginBottom: 10 }}>
        <div className="chips shrink">
          {['pendiente', 'conciliado', 'ignorado', 'todos'].map((s) => (
            <button key={s} type="button" className={`chip ${estado === s ? 'on' : ''}`} onClick={() => setEstado(s)}>{s[0].toUpperCase() + s.slice(1)}{s === 'pendiente' ? 's' : s === 'todos' ? '' : 's'}</button>
          ))}
        </div>
        <span />
        {estado === 'pendiente' && nSug > 0 && <button type="button" className="shrink" disabled={busy} onClick={applyAll}>Aplicar todas las sugerencias ({nSug})</button>}
      </div>
      <datalist id="acc-list">{postable.map((a) => <option key={a.code} value={a.code}>{a.name}</option>)}</datalist>
      <div className="table-wrap">
        <table className="acc-table">
          <thead><tr><th>Fecha</th><th>Descripción</th><th className="num">Valor</th><th>Sugerencia / comprobante</th><th /></tr></thead>
          <tbody>
            {data.rows.length === 0 && <tr><td colSpan={5} className="muted">{estado === 'pendiente' ? 'No hay movimientos pendientes. Sube un extracto para empezar.' : 'Sin movimientos.'}</td></tr>}
            {data.rows.map((l) => {
              const s = data.suggestions[l.id];
              const editing = edit?.id === l.id;
              return [
                <tr key={l.id}>
                  <td>{l.line_date}</td>
                  <td>{l.description}{l.reference && <span className="muted small"> · {l.reference}</span>}</td>
                  <td className="num"><span className={l.amount < 0 ? 'neg' : 'diff-ok'}>{money(l.amount)}</span></td>
                  <td className="small">
                    {l.status === 'pendiente' ? (s ? sugText(s) : <span className="muted">Sin sugerencia</span>) : l.status === 'ignorado' ? <span className="muted">Ignorado</span> : <span className="badge">{l.entry_number ?? 'Conciliado'}</span>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {l.status === 'pendiente' && s && <button type="button" className="shrink" onClick={() => accept(l, s)}>Aceptar</button>}{' '}
                    {l.status === 'pendiente' && (
                      <button type="button" className="ghost" onClick={() => setEdit({
                        id: l.id, account_code: s && (s.kind === 'rule' || s.kind === 'learned') ? s.account_code : '', third_id: s && (s.kind === 'rule' || s.kind === 'learned') && s.third_id ? String(s.third_id) : '', cost_center_id: '',
                        rule: !s, keyword: data.keywords[l.id] ?? '', auto: false,
                      })}>Contabilizar…</button>
                    )}{' '}
                    {l.status === 'pendiente' && <button type="button" className="danger" onClick={() => act(l.id, { accion: 'ignorar' })}>Ignorar</button>}
                    {l.status !== 'pendiente' && <button type="button" className="ghost" onClick={() => act(l.id, { accion: 'deshacer' })}>Deshacer</button>}
                  </td>
                </tr>,
                editing && edit && (
                  <tr key={`e${l.id}`}>
                    <td colSpan={5} style={{ background: 'var(--bg)' }}>
                      <div className="row">
                        <div className="field shrink" style={{ width: 130 }}><label htmlFor="ea">Cuenta</label><input id="ea" list="acc-list" value={edit.account_code} onChange={(e) => setEdit({ ...edit, account_code: e.target.value.replace(/\D/g, '') })} /></div>
                        <div className="field"><label>&nbsp;</label><div className="small">{names.get(edit.account_code) ?? 'Ej.: 513595 internet, 530505 gastos bancarios, 130505 cliente'}</div></div>
                        <div className="field">
                          <label htmlFor="et">Tercero</label>
                          <select id="et" value={edit.third_id} onChange={(e) => setEdit({ ...edit, third_id: e.target.value })}>
                            <option value="">—</option>{thirds.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                          </select>
                        </div>
                        {centers.length > 0 && (
                          <div className="field">
                            <label htmlFor="ec">Centro de costo</label>
                            <select id="ec" value={edit.cost_center_id} onChange={(e) => setEdit({ ...edit, cost_center_id: e.target.value })}>
                              <option value="">—</option>{centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                          </div>
                        )}
                      </div>
                      <div className="row">
                        <label className="consent shrink"><input type="checkbox" checked={edit.rule} onChange={(e) => setEdit({ ...edit, rule: e.target.checked })} /> Crear regla cuando diga</label>
                        <input className="shrink" style={{ width: 180 }} value={edit.keyword} disabled={!edit.rule} onChange={(e) => setEdit({ ...edit, keyword: e.target.value })} aria-label="Palabra de la regla" />
                        <label className="consent shrink"><input type="checkbox" checked={edit.auto} disabled={!edit.rule} onChange={(e) => setEdit({ ...edit, auto: e.target.checked })} /> y contabilizar sola al importar</label>
                        <span />
                        <button type="button" className="ghost shrink" onClick={() => setEdit(null)}>Cancelar</button>
                        <button type="button" className="shrink" disabled={!edit.account_code} onClick={() => act(l.id, {
                          accion: 'contabilizar', account_code: edit.account_code, third_id: edit.third_id || null, cost_center_id: edit.cost_center_id || null,
                          regla: edit.rule && edit.keyword.trim() ? { match_text: edit.keyword, auto: edit.auto } : null,
                        })}>Contabilizar</button>
                      </div>
                    </td>
                  </tr>
                ),
              ];
            })}
          </tbody>
        </table>
      </div>

      <div className="page-head" style={{ marginTop: 28 }}>
        <h2>Reglas automáticas</h2>
        <p className="muted">Si la descripción contiene alguna de las palabras (sepáralas con |), se sugiere o se contabiliza sola en la cuenta indicada.</p>
      </div>
      <CrudTable<Rule>
        resource="acc_rules"
        rows={rules}
        setRows={(u) => setRules(u)}
        blank={{ name: 'Nueva regla', match_text: 'palabra', direction: 'salida', account_code: '', auto: false, active: true }}
        addLabel="+ Agregar regla"
        csvName="reglas-bancos"
        cols={[
          { key: 'name', label: 'Nombre', width: 150 },
          { key: 'match_text', label: 'Si dice', width: 170 },
          { key: 'direction', label: 'Movimiento', type: 'select', options: [{ value: 'salida', label: 'Sale plata' }, { value: 'entrada', label: 'Entra plata' }, { value: 'ambas', label: 'Ambos' }] },
          { key: 'min_amount', label: 'Desde $', type: 'num' },
          { key: 'max_amount', label: 'Hasta $', type: 'num' },
          { key: 'account_code', label: 'Cuenta', width: 100 },
          { key: 'third_id', label: 'Tercero', type: 'select', options: thirds.map((t) => ({ value: t.id, label: t.name })) },
          { key: 'auto', label: 'Automática', type: 'bool' },
          { key: 'active', label: 'Activa', type: 'bool' },
        ]}
      />
      <div className="row" style={{ marginTop: 8 }}>
        <button type="button" className="ghost shrink" onClick={async () => {
          const r = await api<{ auto: number }>('/api/contabilidad/bancos', { method: 'POST', body: { accion: 'reglas' } }).catch((e) => { setError(e.message); return { auto: 0 }; });
          setMsg(`Reglas aplicadas: ${r.auto} movimiento(s) contabilizados.`); load(); loadRecon();
        }}>Aplicar reglas automáticas a los pendientes</button>
      </div>
    </>
  );
}
