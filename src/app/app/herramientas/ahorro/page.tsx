'use client';
import { useState } from 'react';
import { MoneyField, NumField, Meter, parseNum, parsePesos } from '@/components/fin/Fields';
import { compoundGrowth, monthsToGoal, savingsForGoal } from '@/lib/finanzas';
import { useHerramienta } from '@/lib/pulso';
import { money } from '@/lib/format';

function plural(m: number) {
  if (!Number.isFinite(m)) return 'No se alcanza';
  const y = Math.floor(m / 12), r = m % 12;
  const parts = [];
  if (y) parts.push(`${y} ${y === 1 ? 'año' : 'años'}`);
  if (r) parts.push(`${r} ${r === 1 ? 'mes' : 'meses'}`);
  return parts.join(' y ') || 'Ya la tienes';
}

export default function AhorroPage() {
  const [goalName, setGoalName] = useState('');
  const [goal, setGoal] = useState('');
  const [initial, setInitial] = useState('');
  const [months, setMonths] = useState('24');
  const [ea, setEa] = useState('9');
  const [canSave, setCanSave] = useState('');

  const G = parsePesos(goal);
  const I = parsePesos(initial);
  const n = Math.max(1, Math.round(parseNum(months)));
  const r = parseNum(ea) / 100;
  const needed = savingsForGoal(G, I, r, n);
  const g = compoundGrowth(I, needed, r, n / 12);
  const C = parsePesos(canSave);
  const withC = C > 0 ? monthsToGoal(G, I, C, r) : null;

  useHerramienta('ahorro', G > 0);

  return (
    <>
      <div className="page-head">
        <h1>Meta de ahorro</h1>
        <p className="muted">Ponle número y fecha a tu meta (viaje, moto, cuota inicial, mercancía para la temporada) y mira cuánto apartar cada mes.</p>
      </div>
      <div className="grid2">
        <section className="card">
          <div className="field">
            <label htmlFor="meta">¿Para qué ahorras? (opcional)</label>
            <input id="meta" value={goalName} onChange={(e) => setGoalName(e.target.value)} placeholder="Ej.: cuota inicial del local" />
          </div>
          <MoneyField label="¿Cuánto necesitas?" value={goal} onChange={setGoal} />
          <MoneyField label="¿Cuánto tienes ya?" value={initial} onChange={setInitial} />
          <div className="row">
            <NumField label="¿En cuántos meses?" value={months} onChange={setMonths} />
            <NumField label="Rendimiento del ahorro" suffix="% EA" value={ea} onChange={setEa} hint="0 si lo guardas sin rendimientos." />
          </div>
          <MoneyField label="¿Cuánto puedes ahorrar al mes? (opcional)" value={canSave} onChange={setCanSave} hint="Te decimos en cuánto tiempo llegarías con ese valor." />
        </section>
        <aside className="sticky">
          <section className="card">
            {G <= 0 ? <p className="muted">Escribe cuánto necesitas para ver el plan.</p> : (
              <>
                <p className="muted small" style={{ margin: 0 }}>Ahorra cada mes{goalName ? ` para «${goalName}»` : ''}</p>
                <div className="result-big">{money(needed)}</div>
                <Meter value={G > 0 ? I / G : 0} />
                <div className="kv"><span>Tú aportas en total</span><strong>{money(g.contributed)}</strong></div>
                <div className="kv"><span>Rendimientos ganados</span><strong style={{ color: 'var(--good)' }}>{money(Math.max(0, g.interest))}</strong></div>
                <div className="kv"><span>Ahorro semanal equivalente</span><strong>{money(needed * 12 / 52)}</strong></div>
                {withC != null && (
                  <div className="kv"><span>Ahorrando {money(C)} al mes llegas en</span><strong>{plural(withC)}</strong></div>
                )}
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
