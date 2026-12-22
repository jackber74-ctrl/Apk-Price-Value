// Asistente contable con IA (Claude). Sin ANTHROPIC_API_KEY responde con las reglas de «¿Cómo voy?» y la revisión, sin costo.
import Anthropic from '@anthropic-ai/sdk';
import { query } from './db';
import { buildPanel } from './panel';
import { requireFeature } from './plan-server';
import { money } from './format';

export const DAILY_LIMIT = Number(process.env.ASSISTANT_DAILY_LIMIT) || 30;
export const aiEnabled = () => !!process.env.ANTHROPIC_API_KEY;
const MODEL = process.env.ASSISTANT_MODEL || 'claude-opus-5-6';

const SYSTEM = `Eres el asistente contable de Apk Price Value, una app colombiana para pequeños negocios (precios, cotizaciones, facturas, contabilidad PUC, nómina).
Respondes en español de Colombia, sencillo y corto (máximo 8 líneas o una lista breve), como un contador experto que le explica a un dueño de negocio sin formación contable.
Usa los datos del negocio que vienen en el mensaje; no inventes cifras que no estén ahí. Si falta un dato, dilo y explica dónde registrarlo en la app.
Cuando el tema sea tributario o laboral (IVA, retenciones, renta, exógena, nómina), da la regla general vigente en Colombia, aclara si depende del caso y sugiere confirmarlo con su contador. No des asesoría legal definitiva.
Si te preguntan algo que no tiene que ver con el negocio, sus finanzas o la app, responde en una línea que solo ayudas con eso.`;

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

/** Resumen de los números del negocio para darle contexto al asistente (sin datos de clientes ni documentos). */
async function businessContext(uid: number) {
  const p = await buildPanel(uid);
  const lines = [
    `Fecha: ${new Date().toISOString().slice(0, 10)}`,
    `Ventas del mes: ${money(p.ventasMes)}; del año: ${money(p.ventasAno)}`,
    `Ventas por mes: ${p.months.map((m) => `${m.month} ${money(m.ventas)}`).join(', ')}`,
    `Utilidad del mes: ${p.utilidadMes == null ? 'sin datos contables' : money(p.utilidadMes)}; del año: ${p.utilidadAno == null ? 'sin datos' : money(p.utilidadAno)}`,
    `Caja y bancos: ${p.caja == null ? 'sin datos' : money(p.caja)}`,
    `Por cobrar: ${money(p.cartera.total)} (vencido ${money(p.cartera.vencido)}); por pagar: ${p.porPagar ? money(p.porPagar.total) : 'sin datos'}`,
    `Gastos fijos al mes: ${money(p.equilibrio.fijosMes)}; punto de equilibrio: ${p.equilibrio.ventas == null ? 'sin margen' : money(p.equilibrio.ventas)}`,
    `Cotizaciones abiertas: ${p.cotizaciones.abiertas} por ${money(p.cotizaciones.valor)}`,
    `Márgenes: ${p.margenes.slice(0, 8).map((m) => JSON.stringify(m)).join('; ') || 'sin productos'}`,
    `Cómo voy: ${p.comoVoy.map((i) => i.text).join(' ')}`,
    `Alertas: ${p.alertas.map((a) => a.title).join('; ') || 'ninguna'}`,
    `Próximos vencimientos: ${p.vencimientos.slice(0, 5).map((v) => JSON.stringify(v)).join('; ') || 'ninguno'}`,
  ];
  if (!(await requireFeature(uid, 'advanced'))) {
    const { reviewBooks } = await import('./acc/review');
    const f = await reviewBooks(uid).catch(() => []);
    lines.push(`Revisión contable: ${f.map((x) => `${x.title} (${x.n})`).join('; ') || 'sin errores'}`);
  }
  return lines.join('\n');
}

async function usageToday(uid: number) {
  const [r] = await query<{ n: number }>('SELECT n FROM ai_usage WHERE user_id = $1 AND day = CURRENT_DATE', [uid]);
  return r?.n ?? 0;
}

export class AssistantError extends Error {
  constructor(msg: string, public status = 400) { super(msg); }
}

/** Respuesta sin IA: frases de «¿Cómo voy?», alertas y revisión. */
async function ruleAnswer(uid: number) {
  const p = await buildPanel(uid);
  return [
    'El asistente con IA aún no está activado, pero esto es lo que veo en tus números:',
    ...p.comoVoy.map((x) => `• ${x.text}`),
    ...p.alertas.slice(0, 4).map((a) => `• ${a.title}`),
  ].join('\n');
}

export async function ask(uid: number, question: string, history: ChatTurn[]) {
  const q = question.trim().slice(0, 1500);
  if (!q) throw new AssistantError('Escribe tu pregunta.');
  if (!aiEnabled()) return { answer: await ruleAnswer(uid), ai: false, left: null as number | null };
  const used = await usageToday(uid);
  if (used >= DAILY_LIMIT) throw new AssistantError(`Llegaste a las ${DAILY_LIMIT} preguntas de hoy. Mañana puedes seguir.`, 429);

  const client = new Anthropic();
  const past = history.slice(-8).filter((t) => (t.role === 'user' || t.role === 'assistant') && t.content).map((t) => ({ role: t.role, content: String(t.content).slice(0, 2000) }));
  if (past[0]?.role === 'assistant') past.shift();
  const ctx = await businessContext(uid);
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    system: SYSTEM,
    messages: [...past, { role: 'user', content: `Datos actuales de mi negocio:\n${ctx}\n\nPregunta: ${q}` }],
  });
  await query(
    `INSERT INTO ai_usage (user_id, day, n, input_tokens, output_tokens) VALUES ($1, CURRENT_DATE, 1, $2, $3)
     ON CONFLICT (user_id, day) DO UPDATE SET n = ai_usage.n + 1, input_tokens = ai_usage.input_tokens + $2, output_tokens = ai_usage.output_tokens + $3`,
    [uid, res.usage.input_tokens, res.usage.output_tokens]);
  if (res.stop_reason === 'refusal') return { answer: 'No puedo ayudarte con esa pregunta. Pregúntame sobre tus ventas, costos, impuestos o la app.', ai: true, left: DAILY_LIMIT - used - 1 };
  const answer = res.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
  return { answer: answer || 'No tengo una respuesta para eso. Intenta preguntarlo de otra forma.', ai: true, left: DAILY_LIMIT - used - 1 };
}
