'use client';
import { useState } from 'react';
import { MoneyField, NumField, Meter, parseNum, parsePesos } from '@/components/fin/Fields';
import { STABILITY_MONTHS, emergencyFund, type Stability } from '@/lib/finanzas';
import { useHerramienta } from '@/lib/pulso';
import { money } from '@/lib/format';

const OPTS: { id: Stability; label: string }[] = [
  { id: 'estable', label: 'Empleo estable' },
  { id: 'variable', label: 'Ingresos variables' },
  { id: 'independiente', label: 'Independiente o negocio propio' },
];

export default function FondoEmergenciaPage() {
  const [essentials, setEssentials] = useState('');
  const [stability, setStability] = useState<Stability>('independiente');
  const [dependents, setDependents] = useState('0');
  const [saved, setSaved] = useState('');
  const [build, setBuild] = useState('12');

  const e = parsePesos(essentials);
  const f = emergencyFund(e, stability, Math.max(0, Math.round(parseNum(dependents))), parsePesos(saved), Math.max(1, Math.round(parseNum(build))));

  useHerramienta('fondo-emergencia', e > 0);

  return (
    <>
      <div className="page-head">
        <h1>Fondo de emergencia</h1>
        <p className="muted">Un colchón de dinero para cubrir gastos esenciales si se cae un ingreso, te enfermas o surge un imprevisto, sin tener que endeudarte.</p>
      </div>
      <div className="grid2">
        <section className="card">
          <MoneyField label="Gastos esenciales de un mes" value={essentials} onChange={setEssentials} hint="Solo lo indispensable: vivienda, servicios, comida, transporte, salud, cuotas mínimas." />
          <div className="field">
            <label>¿Cómo son tus ingresos?</label>
            <div className="chips">
              {OPTS.map((o) => (
                <button key={o.id} type="button" className={`chip ${stability === o.id ? 'on' : ''}`} onClick={() => setStability(o.id)}>
                  {o.label} · {STABILITY_MONTHS[o.id]} meses
                </button>
              ))}
            </div>
          </div>
          <div className="row">
            <NumField label="Personas que dependen de ti" value={dependents} onChange={setDependents} hint="Suma un mes por persona, hasta 3." />
            <NumField label="¿En cuántos meses quieres completarlo?" value={build} onChange={setBuild} />
          </div>
          <MoneyField label="Lo que ya tienes ahorrado para emergencias" value={saved} onChange={setSaved} />
          <p className="muted small" style={{ margin: 0 }}>Guárdalo en un lugar seguro y que puedas sacar rápido, como una cuenta de ahorros de alto rendimiento o un fondo a la vista, separado de tu plata del día a día.</p>
        </section>
        <aside className="sticky">
          <section className="card">
            {e <= 0 ? <p className="muted">Escribe tus gastos esenciales para ver tu meta.</p> : (
              <>
                <p className="muted small" style={{ margin: 0 }}>Tu fondo ideal ({f.months} meses)</p>
                <div className="result-big">{money(f.target)}</div>
                <Meter value={f.progress} tone={f.progress >= 1 ? 'ok' : f.progress >= 0.5 ? 'warn' : 'bad'} />
                <div className="kv"><span>Hoy te alcanza para</span><strong>{f.coverage.toFixed(1).replace('.', ',')} meses</strong></div>
                <div className="kv"><span>Te falta</span><strong>{money(f.gap)}</strong></div>
                <div className="kv"><span>Ahorro mensual para completarlo</span><strong>{money(f.monthly)}</strong></div>
                {f.gap === 0 && <div className="alert ok" style={{ marginTop: 10 }}>¡Tu fondo está completo! Lo que ahorres de más puedes invertirlo según tu perfil de riesgo.</div>}
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
