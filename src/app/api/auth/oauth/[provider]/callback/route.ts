import { NextResponse } from 'next/server';
import { ProviderError, OAUTH_COOKIE, OAUTH_COOKIE_PATH, PROVIDERS, backToAppPage, baseUrl, callbackUrl, isProvider, signAppTicket, verifyState } from '@/lib/oauth';
import { resolveUser } from '@/lib/oauth-users';
import { COOKIE, cookieOptions, signSession } from '@/lib/session';

function cookieValue(req: Request, name: string) {
  const header = req.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export async function GET(req: Request, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const url = new URL(req.url);
  let toApp = false;
  const back = (code: string, why?: string) => {
    if (toApp) {
      const res = backToAppPage({ error: code, ...(why ? { why } : {}) });
      res.headers.append('set-cookie', `${OAUTH_COOKIE}=; Path=${OAUTH_COOKIE_PATH}; Max-Age=0`);
      return res;
    }
    const res = NextResponse.redirect(new URL(`/login?error=${code}${why ? `&why=${encodeURIComponent(why)}` : ''}`, baseUrl(req)));
    res.cookies.set(OAUTH_COOKIE, '', { path: OAUTH_COOKIE_PATH, maxAge: 0 });
    return res;
  };

  const saved = await verifyState(cookieValue(req, OAUTH_COOKIE));
  toApp = !!saved?.app;
  if (!isProvider(provider)) return back('provider');
  if (url.searchParams.get('error')) return back('cancelled');

  const code = url.searchParams.get('code');
  if (!saved || saved.provider !== provider || saved.state !== url.searchParams.get('state') || !code) return back('state');

  const creds = PROVIDERS[provider].creds();
  if (!creds) return back('provider');

  try {
    const profile = await PROVIDERS[provider].fetchProfile({ code, redirectUri: callbackUrl(req, provider), creds });
    const userId = await resolveUser(provider, profile);
    if (saved.app) {
      // La sesión se crea dentro de la app: se le entrega un ticket corto que ella cambia por la cookie.
      const res = backToAppPage({ ticket: await signAppTicket(userId, saved.next) });
      res.headers.append('set-cookie', `${OAUTH_COOKIE}=; Path=${OAUTH_COOKIE_PATH}; Max-Age=0`);
      return res;
    }
    const res = NextResponse.redirect(new URL(saved.next, baseUrl(req)));
    res.cookies.set(COOKIE, await signSession(userId), cookieOptions);
    res.cookies.set(OAUTH_COOKIE, '', { path: OAUTH_COOKIE_PATH, maxAge: 0 });
    return res;
  } catch (e) {
    console.error('[oauth]', provider, (e as Error).message);
    return back('failed', e instanceof ProviderError ? e.code : 'servidor');
  }
}
