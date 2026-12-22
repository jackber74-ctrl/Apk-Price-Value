'use client';
import { saveBlob } from './native';

/** Descarga un archivo de la API (funciona también dentro de la app Android). Lanza el error del servidor si falla. */
export async function downloadFrom(url: string, fallbackName: string) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error ?? `Error ${res.status}`);
  }
  const cd = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="([^"]+)"/.exec(cd)?.[1] ?? fallbackName;
  await saveBlob(name, await res.blob());
}
