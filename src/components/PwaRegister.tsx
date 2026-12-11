'use client';
import { useEffect } from 'react';
import { startInstallCapture } from '@/lib/install-store';
import { installNativeBridges, isNativeApp } from '@/lib/native';

/** Registra el service worker (solo en producción) para que la app se pueda instalar. */
export default function PwaRegister() {
  useEffect(() => {
    installNativeBridges();
    // Dentro de la app Android no hace falta el service worker de la versión web.
    if (isNativeApp()) return;
    startInstallCapture();
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);
  return null;
}
