'use client';
import { useEffect, useRef, useState } from 'react';
import PlanGate from '@/components/PlanGate';
import { api } from '@/lib/client';

type Turn = { role: 'user' | 'assistant'; content: string };
const IDEAS = ['¿Cómo voy este mes?', '¿Qué clientes me deben y cómo les cobro?', '¿Cuánto debo vender para no perder plata?', '¿Qué impuestos se me vienen?', '¿Cómo registro una compra a alguien que no factura?'];

function Chat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ ai: boolean; limit: number } | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { api<{ ai: boolean; limit: number }>('/api/asistente').then(setInfo).catch(() => {}); }, []);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns]);

  async function send(text = q) {
    const t = text.trim();
    if (!t || busy) return;
    setQ('');
    const history = turns;
    setTurns([...history, { role: 'user', content: t }]);
    setBusy(true);
    try {
      const d = await api<{ answer: string; left: number | null }>('/api/asistente', { method: 'POST', body: { pregunta: t, historial: history } });
      setTurns((x) => [...x, { role: 'assistant', content: d.answer }]);
      setLeft(d.left);
    } catch (e) {
      setTurns((x) => [...x, { role: 'assistant', content: `⚠️ ${(e as Error).message}` }]);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-head">
        <h1>Asistente contable</h1>
        <p className="muted">Pregúntale en tus palabras sobre tus ventas, costos, cobros, impuestos o cómo hacer algo en la app. Responde con los números de tu negocio.{info && !info.ai ? ' (Por ahora responde con tus indicadores; la IA se activa cuando se configure.)' : ''}</p>
      </div>
      <section className="card chat">
        {!turns.length && (
          <div className="chips">{IDEAS.map((i) => <button key={i} type="button" className="chip" onClick={() => send(i)}>{i}</button>)}</div>
        )}
        {turns.map((t, i) => <div key={i} className={`bubble ${t.role}`}>{t.content}</div>)}
        {busy && <div className="bubble assistant muted">Pensando…</div>}
        <div ref={end} />
        <form className="row" style={{ marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input aria-label="Tu pregunta" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Escribe tu pregunta" maxLength={1500} />
          <button type="submit" className="shrink" disabled={busy || !q.trim()}>Preguntar</button>
        </form>
        {left != null && <p className="muted small">Te quedan {left} preguntas hoy.</p>}
        <p className="muted small">Es una ayuda: para decisiones tributarias o laborales, confírmalo con tu contador.</p>
      </section>
    </>
  );
}

export default function Page() {
  return <PlanGate feature="save" title="Asistente contable"><Chat /></PlanGate>;
}
