import { beforeAll, describe, expect, it } from 'vitest';

beforeAll(() => {
  process.env.AUTH_SECRET ||= 'test-secret-test-secret-test-secret-1234';
});

describe('ingreso social desde la app Android', () => {
  it('el ticket lleva el usuario y una ruta segura', async () => {
    const { signAppTicket, verifyAppTicket } = await import('../src/lib/oauth');
    const t = await signAppTicket(42, '/app/cotizador');
    const v = await verifyAppTicket(t);
    expect(v?.uid).toBe(42);
    expect(v?.next).toBe('/app/cotizador');
    const evil = await verifyAppTicket(await signAppTicket(7, 'https://evil.example'));
    expect(evil?.next).toBe('/app/calculadora');
  });

  it('rechaza tokens que no son tickets (p. ej. una sesión)', async () => {
    const { verifyAppTicket } = await import('../src/lib/oauth');
    const { signSession } = await import('../src/lib/session');
    expect(await verifyAppTicket(await signSession(1))).toBeNull();
    expect(await verifyAppTicket('basura')).toBeNull();
  });

  it('la página de regreso abre la app con un intent', async () => {
    const { backToAppPage } = await import('../src/lib/oauth');
    const html = await backToAppPage({ ticket: 'abc' }).text();
    expect(html).toContain('intent://auth?ticket=abc#Intent;scheme=com.apkpricevalue.app;package=com.apkpricevalue.app;end');
  });
});
