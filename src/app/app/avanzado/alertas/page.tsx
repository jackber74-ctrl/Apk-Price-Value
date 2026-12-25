'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useAdvanced } from '@/components/useAdvanced';
import { computeProducts, type ProductRow } from '@/lib/advanced';
import { api, update } from '@/lib/client';
import { money, pct } from '@/lib/format';
import { costChanges, underMarginProducts, type PriceChange } from '@/lib/margin-alerts';

const DAYS = 90;
const date = (s: string) => new Date(s).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' });

export default function AlertasMargen() {
  const { data, setList, loading, error } = useAdvanced();
  const [history, setHistory] = useState<PriceChange[]>([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    api<{ rows: PriceChange[] }>('/api/costos/historial').then((d) => setHistory(d.rows)).catch((e) => setMsg(e.message));
  }, []);

  const results = useMemo(() => computeProducts(data), [data]);
  const under = useMemo(() => underMarginProducts(results), [results]);
  const changes = useMemo(() => costChanges(data, history, DAYS), [data, history]);

  if (loading) return <p className="muted">Cargando…</p>;

  async function applyPrice(productId: number, price: number) {
    setBusy(productId);
    try {
      const row = await update<ProductRow>('products', productId, { current_price: price });
      setList('products')((prev) => prev.map((p) => (p.id === productId ? row : p)));
      setMsg(`Listo: «${row.name}» queda a ${money(price)}.`);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const ups = changes.filter((c) => c.change > 0);
  const downs = changes.filter((c) => c.change < 0);

  return (
    <>
      <div className="page-head">
        <h1>Alertas de margen</h1>
        <p className="muted">
          Cuando sube un insumo, tus productos ganan menos aunque el precio siga igual. Aquí ves cuáles quedaron por debajo del margen que quieres
          y cuánto subirles.
        </p>
      </div>
      {(error || msg) && <div className={`alert ${error ? 'bad' : ''}`}>{error || msg}</div>}

      <section className="card">
        <h2>Productos por debajo de tu margen</h2>
        {under.length === 0 ? (
          <p className="muted">
            ✓ Todos tus productos con precio propio dejan el margen que quieres. Los que usan el precio sugerido se ajustan solos.
          </p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Producto</th><th className="num">Cobras hoy</th><th className="num">Margen real</th><th className="num">Margen deseado</th>
                  <th className="num">Precio sugerido</th><th className="num">Subir</th><th />
                </tr>
              </thead>
              <tbody>
                {under.map((u) => (
                  <tr key={u.result.p.id}>
                    <td><strong>{u.result.p.name}</strong></td>
                    <td className="num">{money(u.current)}</td>
                    <td className="num" style={{ color: u.result.profit < 0 ? 'var(--bad)' : undefined }}>
                      {pct(u.result.realMargin)}{u.result.profit < 0 ? ' (pierdes)' : ''}
                    </td>
                    <td className="num">{pct(u.result.margin, 0)}</td>
                    <td className="num"><strong style={{ color: 'var(--accent)' }}>{money(u.suggested)}</strong></td>
                    <td className="num">+{money(u.raise)}</td>
                    <td>
                      <button type="button" className="ghost" style={{ padding: '4px 8px' }} disabled={busy === u.result.p.id}
                        onClick={() => applyPrice(u.result.p.id, u.suggested)}>
                        Usar {money(u.suggested)}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Insumos que subieron (últimos {DAYS} días)</h2>
        {history.length === 0 && (
          <p className="muted">
            Aún no hay cambios registrados. Desde ahora, cada vez que cambies el precio o la presentación de un insumo en{' '}
            <Link href="/app/avanzado/insumos">Insumos</Link>, aparece aquí con los productos que afecta.
          </p>
        )}
        {history.length > 0 && ups.length === 0 && <p className="muted">Ningún insumo subió en este periodo.</p>}
        {ups.map((c) => (
          <div key={c.supply.id} style={{ marginBottom: 18 }}>
            <h3 style={{ marginBottom: 4 }}>
              {c.supply.name} <span className="badge bad">+{pct(c.change)}</span>
            </h3>
            <p className="muted small" style={{ marginTop: 0 }}>
              Desde el {date(c.since)}: {money(c.unitBefore)} → {money(c.unitAfter)} por {c.supply.unit || 'und'}.
            </p>
            {c.products.length === 0 ? (
              <p className="small muted">Ningún producto lo usa en su receta.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Producto afectado</th><th className="num">Costo antes → ahora</th><th className="num">Margen antes → ahora</th><th className="num">Precio sugerido antes → ahora</th></tr>
                  </thead>
                  <tbody>
                    {c.products.map((p) => (
                      <tr key={p.productId}>
                        <td>{p.name}{!p.hasOwnPrice && <span className="muted small"> (usa el sugerido)</span>}</td>
                        <td className="num">{money(p.costBefore)} → {money(p.costAfter)}</td>
                        <td className="num" style={{ color: p.marginAfter < p.marginBefore - 0.005 ? 'var(--bad)' : undefined }}>
                          {pct(p.marginBefore)} → {pct(p.marginAfter)}
                        </td>
                        <td className="num">{money(p.suggestedBefore)} → <strong>{money(p.suggestedAfter)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))}
        {downs.length > 0 && (
          <>
            <h3>Insumos que bajaron</h3>
            <ul className="small">
              {downs.map((c) => (
                <li key={c.supply.id}>
                  {c.supply.name}: {money(c.unitBefore)} → {money(c.unitAfter)} ({pct(c.change)}), usado en {c.products.length} producto(s).
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="muted small" style={{ marginTop: 12 }}>
          Las alertas cubren los productos del modo avanzado, que usan tus insumos guardados. Los cálculos de la calculadora simple llevan valores
          escritos a mano y no cambian solos.
        </p>
      </section>
    </>
  );
}
