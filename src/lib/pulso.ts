'use client';
import { useEffect, useRef } from 'react';

export type Herramienta =
  | 'calculadora' | 'cotizador' | 'facturacion' | 'factura-electronica' | 'buscador'
  | 'perfil-riesgo' | 'endeudamiento' | 'credito' | 'fondo-emergencia' | 'ahorro' | 'interes-compuesto';
type Accion = 'abrir' | 'completar' | 'error';

declare global {
  interface Window {
    pulso?: Record<Accion, (h: string) => void>;
    pulsoCola?: [Accion, string][];
  }
}

/** Si el medidor aún no ha cargado, la acción espera en una cola que él lee al llegar. */
export function medir(accion: Accion, h: Herramienta) {
  if (window.pulso) window.pulso[accion](h);
  else (window.pulsoCola ??= []).push([accion, h]);
}

/**
 * Cuenta la herramienta como abierta al mostrarla. En las que calculan solas, `listo` indica que ya hay
 * un resultado: se cuenta como terminada una vez por visita, si el resultado se mantiene 3 segundos.
 */
export function useHerramienta(h: Herramienta, listo = false) {
  const abierta = useRef(false);
  const terminada = useRef(false);
  useEffect(() => {
    if (abierta.current) return;
    abierta.current = true;
    medir('abrir', h);
  }, [h]);
  useEffect(() => {
    if (!listo || terminada.current) return;
    const t = setTimeout(() => { terminada.current = true; medir('completar', h); }, 3000);
    return () => clearTimeout(t);
  }, [h, listo]);
}
