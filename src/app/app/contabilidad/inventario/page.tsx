'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
import { money } from '@/lib/format';
import { parseAmount } from '@/lib/acc/io';
import { downloadXlsx } from '@/lib/acc/download';
import ReportView from '@/components/acc/ReportView';
import type { Item } from '@/lib/acc/inventory';
import type { Report } from '@/lib/acc/reports';

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const qtyFmt = (n: number) => n.toLocaleString('es-CO', { maximumFractionDigits: 4 });
const blankItem = () => ({ id: 0, code: '', name: '', unit: 'und', min_stock: '', inv_account: '143505', cost_account: '613595', initial_qty: '', initial_cost: '', initial_date: today(), counter: '310505' });
const blankMove = () => ({ item_id: '', mode: 'entrada', qty: '', unit_cost: '', date: today(), counter: '', description: '' });
const COUNTER_HINT: Record<string, string> = { entrada: '310505 capital (saldo inicial), 110505 caja, 220505 proveedores', salida: '529595 pérdida / merma, 613595 costo, 530505 donación' };

export default function Inventario() {
  const [items, setItems] = useState<Item[]>([]);
  const [form, setForm] = useState<ReturnType<typeof blankItem> | null>(null);
  const [move, setMove] = useState<ReturnType<typeof blankMove> | null>(null);
  const [kx, setKx] = useState<{ id: number; desde: string; hasta: string } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = () => api<{ rows: Item[]; errores: string[] }>('/api/contabilidad/inventario').then((d) => {
    setItems(d.rows);
    if (d.errores.length) setError(d.errores.join(' · '));
  }).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!kx) { setReport(null); return; }
    api<{ report: Report }>(`/api/contabilidad/inventario/kardex?producto=${kx.id}&desde=${kx.desde}&hasta=${kx.hasta}`).then((d) => setReport(d.report)).catch((e) => setError(e.message));
  }, [kx, items]);

  const active = items.filter((i) => i.active);
  const total = items.reduce((a, i) => a + i.value, 0);
  const low = active.filter((i) => i.min_stock > 0 && i.stock <= i.min_stock);

  async function linkCalc() {
    setError(''); setMsg('');
    try {
      const r = await api<{ creados: number; enlazados: number }>('/api/contabilidad/inventario/vincular', { method: 'POST' });
      setMsg(r.creados || r.enlazados
        ? `Listo: ${r.creados} producto(s) nuevo(s) y ${r.enlazados} enlazado(s). Las facturas con esos nombres descuentan unidades y registran el costo real.`
        : 'Todos los productos e insumos de la calculadora ya están en el inventario.');
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function saveItem() {
    if (!form) return;
    setError(''); setMsg('');
    const body = { ...form, min_stock: parseAmount(form.min_stock), initial_qty: parseAmount(form.initial_qty), initial_cost: Math.abs(parseAmount(form.initial_cost)) };
    try {
      if (form.id) await api(`/api/contabilidad/inventario/${form.id}`, { method: 'PUT', body });
      else await api('/api/contabilidad/inventario', { method: 'POST', body });
      setMsg(form.id ? 'Producto actualizado.' : `Producto creado.${body.initial_qty > 0 ? ' Se registró el saldo inicial con su comprobante.' : ''}`);
      setForm(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function saveMove() {
    if (!move) return;
    setError(''); setMsg('');
    const q = Math.abs(parseAmount(move.qty));
    try {
      const r = await api<{ total: number }>('/api/contabilidad/inventario/movimientos', {
        method: 'POST',
        body: { item_id: move.item_id, qty: move.mode === 'salida' ? -q : q, unit_cost: Math.abs(parseAmount(move.unit_cost)), date: move.date, counter: move.counter, description: move.description },
      });
      setMsg(`Movimiento registrado por ${money(Math.abs(r.total))}.`);
      setMove(null);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function removeItem(i: Item) {
    if (!window.confirm(`¿Quitar ${i.name}? Si ya tiene movimientos queda archivado.`)) return;
    try {
      const r = await api<{ archived: boolean }>(`/api/contabilidad/inventario/${i.id}`, { method: 'DELETE' });
      setMsg(r.archived ? 'Producto archivado (conserva su historia).' : 'Producto borrado.');
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function deleteMove(id: number) {
    if (!window.confirm('¿Borrar este ajuste? Su comprobante queda anulado.')) return;
    try {
      await api(`/api/contabilidad/inventario/movimientos?id=${id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function exportList() {
    downloadXlsx('inventario', [{
      name: 'Inventario',
      headers: ['Código', 'Producto', 'Unidad', 'Cantidad', 'Costo promedio', 'Valor', 'Stock mínimo'],
      rows: [...items.map((i) => [i.code, i.name, i.unit, i.stock, i.avg_cost, i.value, i.min_stock])],
    }]);
  }

  return (
    <>
      <div className="page-head">
        <h1>Inventario</h1>
        <p className="muted">Kárdex con costo promedio. Las compras con producto suman unidades y cada factura de venta descuenta las suyas y registra el costo de ventas sola, si el producto se llama igual en la factura.</p>
      </div>
      {msg && <div className="alert">{msg}</div>}
      {error && <div className="alert bad">{error}</div>}

      <div className="kpis">
        <div className="kpi"><div className="label">Valor del inventario</div><div className="value">{money(total)}</div></div>
        <div className="kpi"><div className="label">Productos</div><div className="value">{active.length}</div></div>
        <div className="kpi"><div className="label">Por reponer</div><div className={`value ${low.length ? 'neg' : ''}`}>{low.length}</div></div>
      </div>

      <section className="card">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" onClick={() => { setForm(blankItem()); setMove(null); }}>+ Nuevo producto</button>
          <button type="button" className="ghost" title="Crea en el inventario los productos e insumos de la calculadora que falten, sin duplicar" onClick={linkCalc}>Traer productos e insumos de la calculadora</button>
          <button type="button" className="ghost" disabled={!active.length} onClick={() => { setMove({ ...blankMove(), item_id: String(active[0]?.id ?? '') }); setForm(null); }}>Entrada o ajuste</button>
          <button type="button" className="ghost" disabled={!items.length} onClick={exportList}>Exportar a Excel</button>
        </div>

        {form && (
          <div className="card tight" style={{ marginTop: 10 }}>
            <div className="row">
              <div className="field"><label htmlFor="in">Nombre (igual que en tus facturas)</label><input id="in" value={form.name} placeholder="Vela aromática 200 g" onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="field shrink" style={{ width: 120 }}><label htmlFor="ic">Código</label><input id="ic" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></div>
              <div className="field shrink" style={{ width: 90 }}><label htmlFor="iu">Unidad</label><input id="iu" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} /></div>
              <div className="field shrink" style={{ width: 120 }}><label htmlFor="im">Stock mínimo</label><input id="im" inputMode="decimal" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} /></div>
              <div className="field shrink" style={{ width: 120 }}><label htmlFor="ia">Cuenta inventario</label><input id="ia" value={form.inv_account} onChange={(e) => setForm({ ...form, inv_account: e.target.value.replace(/\D/g, '') })} /></div>
              <div className="field shrink" style={{ width: 120 }}><label htmlFor="ico">Cuenta costo</label><input id="ico" value={form.cost_account} onChange={(e) => setForm({ ...form, cost_account: e.target.value.replace(/\D/g, '') })} /></div>
            </div>
            {!form.id && (
              <div className="row">
                <div className="field shrink" style={{ width: 140 }}><label htmlFor="iq">Saldo inicial (cant.)</label><input id="iq" inputMode="decimal" value={form.initial_qty} onChange={(e) => setForm({ ...form, initial_qty: e.target.value })} /></div>
                <div className="field shrink" style={{ width: 150 }}><label htmlFor="iuc">Costo unitario</label><input id="iuc" inputMode="decimal" value={form.initial_cost} onChange={(e) => setForm({ ...form, initial_cost: e.target.value })} /></div>
                <div className="field shrink"><label htmlFor="idt">Fecha</label><input id="idt" type="date" value={form.initial_date} onChange={(e) => setForm({ ...form, initial_date: e.target.value })} /></div>
                <div className="field shrink" style={{ width: 160 }}><label htmlFor="ict">Contra la cuenta</label><input id="ict" value={form.counter} onChange={(e) => setForm({ ...form, counter: e.target.value.replace(/\D/g, '') })} /></div>
              </div>
            )}
            <div className="row" style={{ gap: 8 }}>
              <button type="button" onClick={saveItem}>Guardar</button>
              <button type="button" className="ghost" onClick={() => setForm(null)}>Cancelar</button>
            </div>
          </div>
        )}

        {move && (
          <div className="card tight" style={{ marginTop: 10 }}>
            <div className="row">
              <div className="field">
                <label htmlFor="mi">Producto</label>
                <select id="mi" value={move.item_id} onChange={(e) => setMove({ ...move, item_id: e.target.value })}>{active.map((i) => <option key={i.id} value={i.id}>{i.name} ({qtyFmt(i.stock)} {i.unit})</option>)}</select>
              </div>
              <div className="field shrink">
                <label htmlFor="mm">Tipo</label>
                <select id="mm" value={move.mode} onChange={(e) => setMove({ ...move, mode: e.target.value })}><option value="entrada">Entrada</option><option value="salida">Salida / merma</option></select>
              </div>
              <div className="field shrink" style={{ width: 110 }}><label htmlFor="mq">Cantidad</label><input id="mq" inputMode="decimal" value={move.qty} onChange={(e) => setMove({ ...move, qty: e.target.value })} /></div>
              {move.mode === 'entrada' && <div className="field shrink" style={{ width: 140 }}><label htmlFor="mc">Costo unitario</label><input id="mc" inputMode="decimal" placeholder="promedio" value={move.unit_cost} onChange={(e) => setMove({ ...move, unit_cost: e.target.value })} /></div>}
              <div className="field shrink"><label htmlFor="md">Fecha</label><input id="md" type="date" value={move.date} onChange={(e) => setMove({ ...move, date: e.target.value })} /></div>
              <div className="field shrink" style={{ width: 130 }}><label htmlFor="mk">Contra la cuenta</label><input id="mk" placeholder={move.mode === 'entrada' ? '310505' : '529595'} value={move.counter} onChange={(e) => setMove({ ...move, counter: e.target.value.replace(/\D/g, '') })} /></div>
              <div className="field"><label htmlFor="mde">Detalle</label><input id="mde" value={move.description} onChange={(e) => setMove({ ...move, description: e.target.value })} /></div>
            </div>
            <p className="muted small">Ej.: {COUNTER_HINT[move.mode]}. Las compras a proveedores regístralas en <Link href="/app/contabilidad/compras">Compras y gastos</Link> eligiendo el producto.</p>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" onClick={saveMove}>Registrar</button>
              <button type="button" className="ghost" onClick={() => setMove(null)}>Cancelar</button>
            </div>
          </div>
        )}

        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="acc-table">
            <thead><tr><th>Código</th><th>Producto</th><th className="num">Cantidad</th><th className="num">Costo promedio</th><th className="num">Valor</th><th /></tr></thead>
            <tbody>
              {items.length === 0 && <tr><td colSpan={6} className="muted">Crea tus productos con el mismo nombre que usas al facturar.</td></tr>}
              {items.map((i) => (
                <tr key={i.id} style={i.active ? undefined : { opacity: 0.5 }}>
                  <td>{i.code}</td>
                  <td>
                    {i.name}
                    {i.min_stock > 0 && i.stock <= i.min_stock && <span className="badge bad" style={{ marginLeft: 6 }}>Reponer</span>}
                    {!i.active && <span className="badge" style={{ marginLeft: 6 }}>Archivado</span>}
                  </td>
                  <td className={`num ${i.stock < 0 ? 'neg' : ''}`}>{qtyFmt(i.stock)} {i.unit}</td>
                  <td className="num">{money(i.avg_cost)}</td>
                  <td className="num">{money(i.value)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" className="ghost" onClick={() => setKx({ id: i.id, desde: `${today().slice(0, 4)}-01-01`, hasta: today() })}>Kárdex</button>{' '}
                    <button type="button" className="ghost" onClick={() => setForm({ ...blankItem(), id: i.id, code: i.code, name: i.name, unit: i.unit, min_stock: i.min_stock ? String(i.min_stock) : '', inv_account: i.inv_account, cost_account: i.cost_account })}>Editar</button>{' '}
                    <button type="button" className="danger" aria-label="Quitar" onClick={() => removeItem(i)}>✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {kx && (
        <section className="card">
          <div className="row">
            <div className="field shrink"><label htmlFor="kd">Desde</label><input id="kd" type="date" value={kx.desde} onChange={(e) => setKx({ ...kx, desde: e.target.value })} /></div>
            <div className="field shrink"><label htmlFor="kh">Hasta</label><input id="kh" type="date" value={kx.hasta} onChange={(e) => setKx({ ...kx, hasta: e.target.value })} /></div>
            <div className="field shrink" style={{ alignSelf: 'flex-end' }}><button type="button" className="ghost" onClick={() => setKx(null)}>Cerrar kárdex</button></div>
          </div>
          {report && <ReportView report={report} />}
          {report && report.rows.some((r) => r.cells.source === 'manual') && (
            <p className="muted small">
              Ajustes manuales:{' '}
              {report.rows.filter((r) => r.cells.source === 'manual').map((r) => (
                <button key={String(r.cells.id)} type="button" className="ghost" style={{ marginRight: 6 }} onClick={() => deleteMove(Number(r.cells.id))}>Borrar {String(r.cells.date)} · {String(r.cells.detail)}</button>
              ))}
            </p>
          )}
        </section>
      )}
    </>
  );
}
