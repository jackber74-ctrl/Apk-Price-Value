'use client';
import { useId } from 'react';

const fmt = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });

/** Lee lo que la persona escribe ("1.500.000", "$ 2'000.000") como número entero de pesos. */
export const parsePesos = (s: string) => {
  const d = s.replace(/\D/g, '');
  return d ? Number(d) : 0;
};
/** Lee porcentajes o cantidades con coma o punto decimal. */
export const parseNum = (s: string) => {
  const x = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(x) ? x : 0;
};

export function MoneyField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} inputMode="numeric" placeholder="$ 0" value={value}
        onChange={(e) => { const n = parsePesos(e.target.value); onChange(n ? `$ ${fmt.format(n)}` : ''); }} />
      {hint && <p className="muted small" style={{ margin: '4px 0 0' }}>{hint}</p>}
    </div>
  );
}

export function NumField({ label, value, onChange, suffix, hint }: { label: string; value: string; onChange: (v: string) => void; suffix?: string; hint?: string }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}{suffix ? ` (${suffix})` : ''}</label>
      <input id={id} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />
      {hint && <p className="muted small" style={{ margin: '4px 0 0' }}>{hint}</p>}
    </div>
  );
}

/** Barra horizontal sencilla de 0 a 100 %. */
export function Meter({ value, tone = 'ok' }: { value: number; tone?: 'ok' | 'warn' | 'bad' }) {
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className="fin-meter" role="presentation">
      <span className={tone} style={{ width: `${v * 100}%` }} />
    </div>
  );
}
