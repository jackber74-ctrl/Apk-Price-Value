'use client';
import { useEffect, useState } from 'react';
import { useHerramienta } from '@/lib/pulso';
import { RISK_QUESTIONS, riskProfile } from '@/lib/finanzas';

const KEY = 'apv_perfil_riesgo';

export default function PerfilRiesgoPage() {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [show, setShow] = useState(false);

  // Guarda las respuestas en este dispositivo para que no se pierdan al salir.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      if (saved && typeof saved === 'object') setAnswers(saved);
    } catch { /* nada guardado */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(answers)); } catch { /* sin almacenamiento */ }
  }, [answers]);

  const r = riskProfile(answers);
  const done = r.answered === RISK_QUESTIONS.length;

  function pick(id: string, points: number) {
    setAnswers((a) => ({ ...a, [id]: points }));
  }
  function reset() {
    setAnswers({});
    setShow(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useHerramienta('perfil-riesgo', show && done);

  return (
    <>
      <div className="page-head">
        <h1>Perfil de riesgo del inversionista</h1>
        <p className="muted">Ocho preguntas para saber qué tanto riesgo aceptas al invertir. Sé honesto: no hay respuestas buenas ni malas.</p>
      </div>
      <div className="grid2">
        <section className="card">
          {RISK_QUESTIONS.map((q, i) => (
            <fieldset key={q.id} className="fin-q">
              <legend>{i + 1}. {q.text}</legend>
              <div className="fin-opts">
                {q.options.map((o) => (
                  <label key={o.text} className="fin-opt">
                    <input type="radio" name={q.id} checked={answers[q.id] === o.points} onChange={() => pick(q.id, o.points)} />
                    {o.text}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="row">
            <button type="button" disabled={!done} onClick={() => { setShow(true); document.getElementById('resultado')?.scrollIntoView({ behavior: 'smooth' }); }}>
              Ver mi perfil
            </button>
            <button type="button" className="ghost shrink" onClick={reset}>Empezar de nuevo</button>
          </div>
        </section>

        <aside className="sticky" id="resultado">
          <section className="card">
            <p className="muted small" style={{ margin: 0 }}>Preguntas respondidas: {r.answered} de {RISK_QUESTIONS.length}</p>
            {!(show && done) ? (
              <p className="muted" style={{ marginTop: 12 }}>Responde todas las preguntas y pulsa «Ver mi perfil».</p>
            ) : (
              <>
                <p className="muted small" style={{ margin: '12px 0 0' }}>Tu perfil es</p>
                <div className="result-big">{r.label}</div>
                <p style={{ marginTop: 8 }}>{r.text}</p>
                {r.capped && (
                  <div className="alert">Tus respuestas apuntaban a un perfil más arriesgado, pero como aún no tienes un fondo de emergencia o necesitas el dinero muy pronto, lo prudente es ir con un perfil moderado.</div>
                )}
                <h3 style={{ marginTop: 14 }}>Distribución de referencia</h3>
                <div className="fin-mix" aria-label="Distribución sugerida">
                  <span className="liq" style={{ width: `${r.mix.liquidez}%` }}>{r.mix.liquidez}%</span>
                  <span className="fija" style={{ width: `${r.mix.rentaFija}%` }}>{r.mix.rentaFija}%</span>
                  <span className="var" style={{ width: `${r.mix.rentaVariable}%` }}>{r.mix.rentaVariable}%</span>
                </div>
                <div className="fin-legend">
                  <span><i style={{ background: '#64748b' }} />Liquidez</span>
                  <span><i style={{ background: '#0f766e' }} />Renta fija</span>
                  <span><i style={{ background: '#b45309' }} />Renta variable</span>
                </div>
                <p className="small" style={{ marginTop: 12 }}><strong>Instrumentos que suelen encajar:</strong> {r.examples}</p>
                <div className="kv"><span>Puntaje</span><strong>{Math.round(r.score * 100)} / 100</strong></div>
              </>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
