'use client';
import { useState } from 'react';
import { MoneyField, NumField, parseNum, parsePesos } from '@/components/fin/Fields';
import { compoundGrowth } from '@/lib/finanzas';
import { useHerramienta } from '@/lib/pulso';
import { money } from '@/lib/format';

export default function InteresCompuestoPage() {
  const [initial, setInitial] = useState('$ 1.000.000');
  const [monthly, setMonthly] = useState('$ 200.000');
  const [ea, setEa] = useState('10');
  const [years, setYears] = useState('10');
  const [inflation, setInflation] = useState('5');

  const y = Math.min(60, Math.max(1, Math.round(parseNum(years))));
  const g = compoundGrowth(parsePesos(initial), parsePesos(monthly), parseNum(ea) / 100, y);
  const real = g.final / Math.pow(1 + parseNum(inflation) / 100, y);
  const max = g.rows.at(-1)?.balance || 1;

  useHerramienta('interes-compuesto', [initial, monthly, ea, years].join() !== '$ 1.000.000,$ 200.000,10,10');

  return (
    <>
      <div className="page-head">
        <h1>Interés compuesto</h1>
        <p className="muted">Cuando los rendimientos también generan rendimientos, el dinero crece cada vez más rápido. Mira el efecto con tus propios números.</p>
      </div>
      <div className="grid2">
        <section className="card">
          <MoneyField label="Inversión inicial" value={initial} onChange={setInitial} />
          <MoneyField label="Aporte mensual" value={monthly} onChange={setMonthly} />
          <div className="row">
            <NumField label="Rendimiento esperado" suffix="% EA" value={ea} onChange={setEa} />
            <NumField label="Tiempo" suffix="años" value={years} onChange={setYears} />
            <NumField label="Inflación esperada" suffix="% anual" value={inflation} onChange={setInflation} />
          </div>
          <p className="muted small" style={{ margin: 0 }}>Los rendimientos pasados no garantizan los futuros. Usa una tasa realista para el tipo de inversión que vas a hacer.</p>
        </section>
        <aside className="sticky">
          <section className="card">
            <p className="muted small" style={{ margin: 0 }}>Tendrías al cabo de {y} {y === 1 ? 'año' : 'años'}</p>
            <div className="result-big">{money(g.final)}</div>
            <div className="kv"><span>Tú aportaste</span><strong>{money(g.contributed)}</strong></div>
            <div className="kv"><span>Ganado por intereses</span><strong style={{ color: 'var(--good)' }}>{money(g.interest)}</strong></div>
            <div className="kv"><span>En pesos de hoy (descontando inflación)</span><strong>{money(real)}</strong></div>
          </section>
        </aside>
      </div>
      <section className="card" style={{ marginTop: 16 }}>
        <h2>Así crece año a año</h2>
        <div className="fin-bars" aria-hidden="true">
          {g.rows.map((r) => (
            <div key={r.year} title={`Año ${r.year}: ${money(r.balance)}`}>
              <span className="c" style={{ height: `${(r.contributed / max) * 100}%` }} />
              <span className="i" style={{ height: `${(Math.max(0, r.interest) / max) * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="fin-legend" style={{ marginBottom: 12 }}>
          <span><i style={{ background: 'var(--accent)' }} />Lo que aportaste</span>
          <span><i style={{ background: 'var(--warn)' }} />Intereses ganados</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Año</th><th className="num">Aportado</th><th className="num">Intereses</th><th className="num">Saldo</th></tr></thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.year}><td>{r.year}</td><td className="num">{money(r.contributed)}</td><td className="num">{money(r.interest)}</td><td className="num">{money(r.balance)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
