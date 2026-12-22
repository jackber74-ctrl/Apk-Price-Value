import { NextResponse } from 'next/server';
import { requireUser, jsonError } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { AssistantError, DAILY_LIMIT, aiEnabled, ask } from '@/lib/assistant';

export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  return NextResponse.json({ ai: aiEnabled(), limit: DAILY_LIMIT });
}

/** { pregunta, historial: [{ role, content }] } */
export async function POST(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const b = await req.json().catch(() => ({}));
  try {
    return NextResponse.json(await ask(uid, String(b.pregunta ?? ''), Array.isArray(b.historial) ? b.historial : []));
  } catch (e) {
    if (e instanceof AssistantError) return jsonError(e.message, e.status);
    console.error('asistente', e);
    return jsonError('El asistente no respondió. Intenta de nuevo en un momento.', 502);
  }
}
