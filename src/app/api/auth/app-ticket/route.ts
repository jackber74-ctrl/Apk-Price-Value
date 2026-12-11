import { NextResponse } from 'next/server';
import { baseUrl, verifyAppTicket } from '@/lib/oauth';
import { COOKIE, cookieOptions, signSession } from '@/lib/session';

// La app Android abre esta dirección con el ticket que recibió al terminar el acceso con
// Google/Facebook/TikTok en la ventana de Chrome. Aquí se crea la sesión dentro de la app.
export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get('t');
  const ticket = await verifyAppTicket(t);
  if (!ticket) return NextResponse.redirect(new URL('/login?error=state', baseUrl(req)));
  const res = NextResponse.redirect(new URL(ticket.next, baseUrl(req)));
  res.cookies.set(COOKIE, await signSession(ticket.uid), cookieOptions);
  res.headers.set('cache-control', 'no-store');
  return res;
}
