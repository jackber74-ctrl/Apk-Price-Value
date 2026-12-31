'use client';
import { useState } from 'react';
import Link from 'next/link';
import { MoneyField, NumField, Meter, parseNum, parsePesos } from '@/components/fin/Fields';
import { DEBT_LEVELS, debtCapacity } from '@/lib/finanzas';
import { useHerramienta } from '@/lib/pulso';
import { money, pct } from '@/lib/format';

export default function EndeudamientoPage() {
  const [income, setIncome] = useState('');
  const [expenses, setExpenses] = useState('');
  const [payments, setPayments] = useState('');
  const [totalDebt, setTotalDebt] = useState('');
  const [limit, setLimit] = useState('30');
  const [ea, setEa] = useState('25');
  const [months, setMonths] = useState('36');

  const inc = parsePesos(income);
  const d = debtCapacity({
    income: inc, expenses: parsePesos(expenses), payments: parsePesos(payments), totalDebt: parsePesos(totalDebt),
    limit: parseNum(limit) / 100, ea: parseNum(ea) / 100, months: Math.max(1, Math.round(parseNum(months))),
  });
  const lvl = DEBT_LEVELS[d.level];
  const tone = d.level === 'saludable' ? 'ok' : d.level === 'aceptable' ? 'warn' : 'bad';
  const badge = d.level === 'saludable' ? '' : d.level === 'aceptable' ? 'warn' : 'bad';

  useHerramienta('endeudamiento', inc > 0);

  return (
    <>
      <div className="page-head">
        <h1>Capacidad de endeudamiento</h1>
        <p className="muted">Sirve para ti o para tu negocio: mira qué parte de tus ingresos se va en cuotas y cuánto más podrías pedir prestado sin ahogarte.</p>
      </div>
      <div className="grid2">
        <section className="card">
          <h2>Tus números del mes</h2>
          <MoneyField label="Ingreso mensual neto" value={income} onChange={setIncome} hint="Lo que realmente recibes después de descuentos (o la utilidad mensual del negocio)." />
          <MoneyField label="Gastos fijos del mes (sin cuotas de deudas)" value={expenses} onChange={setExpenses} hint="Arriendo, servicios, comida, transporte, nómina…" />
          <MoneyField label="Cuotas que pagas hoy de todas tus deudas" value={payments} onChange={setPayments} hint="Tarjetas, créditos de consumo, vehículo, vivienda, libranzas." />
          <MoneyField label="Saldo total que debes (opcional)" value={totalDebt} onChange={setTotalDebt} />
          <h3 style={{ marginTop: 8 }}>Para estimar un crédito nuevo</h3>
          <div className="row">
            <NumField label="Tope de cuotas sobre el ingreso" suffix="%" value={limit} onChange={setLimit} />
            <NumField label="Tasa del crédito" suffix="% EA" value={ea} onChange={setEa} />
            <NumField label="Plazo" suffix="meses" value={months} onChange={setMonths} />
          </div>
          <p className="muted small" style={{ margin: 0 }}>Como referencia, se recomienda que las cuotas no pasen del 30 % al 40 % del ingreso.</p>
        </section>

        <aside className="sticky">
          <section className="card">
            {inc <= 0 ? (
              <p className="muted">Escribe tu ingreso mensual para ver el resultado.</p>
            ) : (
              <>
                <p className="muted small" style={{ margin: 0 }}>Relación deuda-ingreso</p>
                <div className="result-big">{pct(d.ratio)}</div>
                <Meter value={d.ratio / 0.6} tone={tone} />
                <p><span className={`badge ${badge}`}>{lvl.label}</span></p>
                <p className="small">{lvl.text}</p>
                <div className="kv"><span>Te queda libre al mes</span><strong style={{ color: d.free < 0 ? 'var(--bad)' : undefined }}>{money(d.free)}</strong></div>
                <div className="kv"><span>Cuota nueva máxima sugerida</span><strong>{money(d.maxNewPayment)}</strong></div>
                <div className="kv"><span>Monto aproximado que podrías pedir</span><strong>{money(d.maxLoan)}</strong></div>
                <div className="kv small muted"><span>· a {d.months} meses y {ea} % EA</span><span /></div>
                {d.debtToAnnualIncome > 0 && (
                  <div className="kv"><span>Deuda total vs. ingreso de un año</span><strong>{pct(d.debtToAnnualIncome)}</strong></div>
                )}
                <p className="muted small" style={{ marginTop: 10 }}>
                  La cuota sugerida no pasa del tope que elegiste ni de la mitad de lo que te sobra cada mes.
                </p>
                {d.maxNewPayment > 0 && (
                  <Link className="btn ghost" style={{ display: 'block', textAlign: 'center', marginTop: 8 }}
                    href={`/app/herramientas/credito?monto=${Math.round(d.maxLoan)}&tasa=${encodeURIComponent(ea)}&plazo=${d.months}`}>
                    Simular este crédito →
                  </Link>
                )}
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
