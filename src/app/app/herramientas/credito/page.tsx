'use client';
import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MoneyField, NumField, parseNum, parsePesos } from '@/components/fin/Fields';
import { useHerramienta } from '@/lib/pulso';
import { loanSummary } from '@/lib/finanzas';
import { money, pct } from '@/lib/format';

const fmt = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

function Credito() {
  const q = useSearchParams();
  const startAmount = Number(q.get('monto')) || 0;
  const [amount, setAmount] = useState(startAmount ? `$ ${fmt.format(startAmount)}` : '');
  const [ea, setEa] = useState(q.get('tasa') || '25');
  const [months, setMonths] = useState(q.get('plazo') || '36');
  const [extra, setExtra] = useState('');
  const [costs, setCosts] = useState('');
  const [all, setAll] = useState(false);

  const P = parsePesos(amount);
  const n = Math.max(1, Math.round(parseNum(months)));
  const rate = parseNum(ea) / 100;
  const s = loanSummary(P, rate, n);
  const x = parsePesos(extra) > 0 ? loanSummary(P, rate, n, parsePesos(extra)) : null;
  const monthlyCosts = parsePesos(costs);
  const rows = all ? s.rows : s.rows.slice(0, 12);

  useHerramienta('credito', P > 0);

  return (
    <>
      <div className="page-head">
        <h1>Simulador de crédito</h1>
        <p className="muted">Calcula la cuota fija mensual, cuánto pagas en intereses y cómo baja la deuda mes a mes.</p>
      </div>
      <div className="grid2">
        <section className="card">
          <MoneyField label="Monto del préstamo" value={amount} onChange={setAmount} />
          <div className="row">
            <NumField label="Tasa de interés" suffix="% EA" value={ea} onChange={setEa} hint={`Equivale a ${pct(s.monthlyRate, 2)} mes vencido.`} />
            <NumField label="Plazo" suffix="meses" value={months} onChange={setMonths} />
          </div>
          <div className="row">
            <MoneyField label="Seguros y cobros fijos por mes (opcional)" value={costs} onChange={setCosts} />
            <MoneyField label="Abono extra a capital cada mes (opcional)" value={extra} onChange={setExtra} />
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            Pide siempre la tasa en efectiva anual (EA) para comparar entidades. En Colombia ninguna puede cobrar por encima de la tasa de usura que publica la Superintendencia Financiera cada mes.
          </p>
        </section>

        <aside className="sticky">
          <section className="card">
            {P <= 0 ? <p className="muted">Escribe el monto para ver la cuota.</p> : (
              <>
                <p className="muted small" style={{ margin: 0 }}>Cuota mensual</p>
                <div className="result-big">{money(s.payment + monthlyCosts)}</div>
                {monthlyCosts > 0 && <p className="muted small">{money(s.payment)} de cuota + {money(monthlyCosts)} de seguros y cobros</p>}
                <div className="kv"><span>Total de intereses</span><strong>{money(s.totalInterest)}</strong></div>
                <div className="kv"><span>Total pagado</span><strong>{money(s.totalPaid + monthlyCosts * s.monthsUsed)}</strong></div>
                <div className="kv"><span>Por cada $1 prestado pagas</span><strong>{money(((s.totalPaid + monthlyCosts * s.monthsUsed) / P))}</strong></div>
                {x && (
                  <>
                    <h3 style={{ marginTop: 14 }}>Con el abono extra</h3>
                    <div className="kv"><span>Terminas de pagar en</span><strong>{x.monthsUsed} meses</strong></div>
                    <div className="kv"><span>Te ahorras en intereses</span><strong style={{ color: 'var(--good)' }}>{money(s.totalInterest - x.totalInterest)}</strong></div>
                  </>
                )}
              </>
            )}
          </section>
        </aside>
      </div>

      {P > 0 && (
        <section className="card" style={{ marginTop: 16 }}>
          <h2>Tabla de pagos</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Mes</th><th className="num">Cuota</th><th className="num">Intereses</th><th className="num">Abono a capital</th><th className="num">Saldo</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.month}>
                    <td>{r.month}</td><td className="num">{money(r.payment)}</td><td className="num">{money(r.interest)}</td>
                    <td className="num">{money(r.capital)}</td><td className="num">{money(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {s.rows.length > 12 && (
            <button type="button" className="ghost" style={{ marginTop: 10 }} onClick={() => setAll(!all)}>
              {all ? 'Ver solo el primer año' : `Ver los ${s.rows.length} meses`}
            </button>
          )}
        </section>
      )}
    </>
  );
}

export default function Page() {
  return <Suspense fallback={<p className="muted">Cargando…</p>}><Credito /></Suspense>;
}
