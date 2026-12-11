'use client';
// Puente con la app Android (Capacitor). En el navegador todo esto queda inactivo.

type PluginFn = (opts?: unknown, cb?: (data: never) => void) => Promise<unknown>;
type Plugins = Record<string, Record<string, PluginFn>>;
type Cap = { isNativePlatform?: () => boolean; Plugins?: Plugins };

function cap(): Cap | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: Cap }).Capacitor;
}

/** true dentro de la app Android instalada. */
export function isNativeApp() {
  if (typeof navigator !== 'undefined' && navigator.userAgent.includes('ApkPriceValueApp')) return true;
  return !!cap()?.isNativePlatform?.();
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Guarda un archivo: en el navegador lo descarga; en la app lo guarda y abre «Compartir». */
export async function saveBlob(name: string, blob: Blob) {
  const p = cap()?.Plugins;
  if (isNativeApp() && p?.Filesystem && p?.Share) {
    try {
      const data = await toBase64(blob);
      const res = (await p.Filesystem.writeFile({ path: name, data, directory: 'CACHE' })) as { uri: string };
      await p.Share.share({ title: name, files: [res.uri], dialogTitle: 'Guardar o enviar' });
      return;
    } catch (e) {
      // El usuario cerró el diálogo de compartir: no es un error.
      if (String(e).toLowerCase().includes('cancel')) return;
      console.error(e);
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** En la app, window.print() usa la impresión de Android (permite «Guardar como PDF»). */
let bridged = false;
export function installNativeBridges() {
  const p = cap()?.Plugins;
  if (!isNativeApp() || bridged) return;
  bridged = true;
  document.documentElement.classList.add('native-app');
  if (p?.Printer) {
    window.print = () => {
      p.Printer.print({ name: document.title }).catch((e) => console.error(e));
    };
  }
  // Regreso del acceso con Google/Facebook/TikTok: com.apkpricevalue.app://auth?ticket=… o ?error=…
  p?.App?.addListener?.('appUrlOpen', ((ev: { url: string }) => {
    let u: URL;
    try { u = new URL(ev.url); } catch { return; }
    if (!u.href.startsWith('com.apkpricevalue.app://auth')) return;
    p.Browser?.close?.().catch(() => {});
    const ticket = u.searchParams.get('ticket');
    const error = u.searchParams.get('error');
    if (ticket) window.location.href = `/api/auth/app-ticket?t=${encodeURIComponent(ticket)}`;
    else if (error) window.location.href = `/login?error=${encodeURIComponent(error)}${u.searchParams.get('why') ? `&why=${encodeURIComponent(u.searchParams.get('why')!)}` : ''}`;
  }) as never);
}

/** true si la app puede abrir una ventana de Chrome dentro de la app (Custom Tab). */
export function canOpenInAppBrowser() {
  return isNativeApp() && !!cap()?.Plugins?.Browser;
}

/** Abre una dirección en una ventana de Chrome dentro de la app (sirve para el acceso con Google). */
export async function openInAppBrowser(url: string) {
  const p = cap()?.Plugins;
  await p!.Browser.open({ url, presentationStyle: 'popover', toolbarColor: '#0f766e' });
}
