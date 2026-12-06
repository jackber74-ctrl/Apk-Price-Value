'use client';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/client';
import { LEVELS, levelOf, type Account } from '@/lib/acc/core';
import { downloadXlsx } from '@/lib/acc/download';

type Row = Account & { id: number; used: boolean };
const blank = { code: '', name: '', nature: '' as '' | 'D' | 'C', needs_third: false };

export default function PlanDeCuentas() {
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [maxLevel, setMaxLevel] = useState(5);
  const [form, setForm] = useState(blank);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const load = () => api<{ rows: Row[] }>('/api/contabilidad/cuentas').then((d) => setRows(d.rows)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return rows.filter((r) => levelOf(r.code) <= maxLevel && (!t || r.code.startsWith(t) || r.name.toLowerCase().includes(t)));
  }, [rows, q, maxLevel]);

  async function add() {
    setError('');
    try {
      await api('/api/contabilidad/cuentas', { method: 'POST', body: { ...form, nature: form.nature || undefined } });
      setMsg(`Cuenta ${form.code} creada.`);
      setForm(blank);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function patch(r: Row, p: Partial<Row>) {
    setError('');
    try {
      await api(`/api/contabilidad/cuentas/${r.id}`, { method: 'PUT', body: { ...r, ...p } });
      setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...p } : x)));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function del(r: Row) {
    if (!window.confirm(`¿Borrar la cuenta ${r.code} ${r.name}?`)) return;
    try {
      await api(`/api/contabilidad/cuentas/${r.id}`, { method: 'DELETE' });
      setRows((prev) => prev.filter((x) => x.id !== r.id));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const parent = form.code.length > 1 ? [...rows].reverse().find((r) => form.code.startsWith(r.code) && r.code !== form.code) : null;

  return (
    <>
      <div className="page-head">
        <h1>Plan de cuentas</h1>
        <p className="muted">PUC colombiano. Solo las cuentas auxiliares (6 dígitos o más) reciben movimientos; las demás suman automáticamente.</p>
      </div>
      {error && <div className="alert bad">{error}</div>}
      {msg && <div className="alert">{msg}</div>}
      <section className="card">
        <h2>Nueva cuenta</h2>
        <div className="row">
          <div className="field shrink" style={{ width: 140 }}><label htmlFor="c">Código</label><input id="c" inputMode="numeric" value={form.code} placeholder="51359501" onChange={(e) => setForm({ ...form, code: e.target.value.replace(/\D/g, '') })} /></div>
          <div className="field"><label htmlFor="n">Nombre</label><input id="n" value={form.name} placeholder="Ej.: Hosting y dominio" onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div className="field shrink">
            <label htmlFor="na">Naturaleza</label>
            <select id="na" value={form.nature} onChange={(e) => setForm({ ...form, nature: e.target.value as '' | 'D' | 'C' })}>
              <option value="">Según la clase</option><option value="D">Débito</option><option value="C">Crédito</option>
            </select>
          </div>
          <label className="shrink consent" style={{ marginBottom: 12 }}><input type="checkbox" checked={form.needs_third} onChange={(e) => setForm({ ...form, needs_third: e.target.checked })} /> Pide tercero</label>
          <div className="field shrink"><button type="button" onClick={add} disabled={!form.code || !form.name}>Crear</button></div>
        </div>
        {parent && <p className="muted small">Queda dentro de {parent.code} {parent.name}.</p>}
      </section>
      <div className="row" style={{ marginBottom: 10 }}>
        <div className="field"><label htmlFor="q">Buscar</label><input id="q" value={q} placeholder="Código o nombre" onChange={(e) => setQ(e.target.value)} /></div>
        <div className="field shrink">
          <label htmlFor="lv">Mostrar hasta</label>
          <select id="lv" value={maxLevel} onChange={(e) => setMaxLevel(Number(e.target.value))}>
            {LEVELS.map((l) => <option key={l.level} value={l.level}>{l.label}</option>)}
          </select>
        </div>
        <div className="field shrink">
          <button type="button" className="ghost" onClick={() => downloadXlsx('Plan de cuentas', [{
            name: 'Plan de cuentas', headers: ['Código', 'Nombre', 'Naturaleza', 'Auxiliar', 'Pide tercero', 'Activa'],
            rows: rows.map((r) => [r.code, r.name, r.nature === 'D' ? 'Débito' : 'Crédito', r.postable ? 'Sí' : 'No', r.needs_third ? 'Sí' : 'No', r.active ? 'Sí' : 'No']),
          }])}>Exportar a Excel</button>
        </div>
      </div>
      <div className="table-wrap">
        <table className="acc-tree">
          <thead><tr><th>Código</th><th>Nombre</th><th>Naturaleza</th><th>Auxiliar</th><th>Pide tercero</th><th>Activa</th><th /></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className={`lvl${levelOf(r.code)} ${r.active ? '' : 'off'}`}>
                <td style={{ paddingLeft: 8 + (levelOf(r.code) - 1) * 12 }}>{r.code}</td>
                <td><input aria-label="Nombre" defaultValue={r.name} style={{ minWidth: 260 }} onBlur={(e) => e.target.value !== r.name && patch(r, { name: e.target.value })} /></td>
                <td>
                  <select aria-label="Naturaleza" value={r.nature} onChange={(e) => patch(r, { nature: e.target.value as 'D' | 'C' })}>
                    <option value="D">Débito</option><option value="C">Crédito</option>
                  </select>
                </td>
                <td><input type="checkbox" aria-label="Auxiliar" checked={r.postable} onChange={(e) => patch(r, { postable: e.target.checked })} /></td>
                <td><input type="checkbox" aria-label="Pide tercero" checked={r.needs_third} onChange={(e) => patch(r, { needs_third: e.target.checked })} /></td>
                <td><input type="checkbox" aria-label="Activa" checked={r.active} onChange={(e) => patch(r, { active: e.target.checked })} /></td>
                <td>{!r.used && <button type="button" className="danger" aria-label="Borrar" onClick={() => del(r)}>✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
