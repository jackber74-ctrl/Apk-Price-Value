'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { usePlan } from '@/lib/use-plan';
import type { Feature } from '@/lib/plans';

type Hit = { kind: string; label: string; detail: string; href: string };
type Action = { label: string; href: string; words: string; feature?: Feature };

/** Lo que más se hace, a un toque desde cualquier pantalla. */
const ACTIONS: Action[] = [
  { label: '➕ Nueva factura', href: '/app/facturacion?nueva=1', words: 'factura vender venta cobrar', feature: 'save' },
  { label: '💬 Preguntarle al asistente contable', href: '/app/asistente', words: 'asistente ayuda pregunta ia inteligencia contador', feature: 'save' },
  { label: '👥 Nómina', href: '/app/nomina', words: 'nomina empleados sueldos pila prima cesantias', feature: 'save' },
  { label: '🛒 Punto de venta (vender rápido)', href: '/app/pos', words: 'pos caja vender venta rapida mostrador cuadre', feature: 'save' },
  { label: '➕ Nueva cotización', href: '/app/cotizador?nueva=1', words: 'cotizacion presupuesto propuesta', feature: 'save' },
  { label: '➕ Nuevo cliente', href: '/app/clientes?nuevo=1', words: 'cliente contacto', feature: 'save' },
  { label: '🧮 Calcular un precio', href: '/app/calculadora', words: 'precio calcular costo margen' },
  { label: '➕ Registrar compra o gasto', href: '/app/contabilidad/compras?nueva=1', words: 'compra gasto proveedor pagar', feature: 'advanced' },
  { label: '🏦 Subir extracto del banco', href: '/app/contabilidad/bancos', words: 'banco extracto nequi bancolombia daviplata conciliar', feature: 'advanced' },
  { label: '📦 Inventario', href: '/app/contabilidad/inventario', words: 'inventario stock existencias', feature: 'advanced' },
  { label: '📈 Estado de resultados', href: '/app/contabilidad/informes?tipo=resultados', words: 'ganancias utilidad perdidas resultados', feature: 'advanced' },
  { label: '📊 Balance general', href: '/app/contabilidad/informes?tipo=general', words: 'balance activos pasivos patrimonio', feature: 'advanced' },
  { label: '⏰ Cartera por edades', href: '/app/contabilidad/informes?tipo=cartera_edades', words: 'cartera deben cobrar vencidas', feature: 'advanced' },
  { label: '🗓️ Calendario de impuestos', href: '/app/contabilidad/calendario', words: 'impuestos dian iva retencion renta calendario', feature: 'advanced' },
  { label: '📤 Paquete para el contador', href: '/app/contabilidad/exportar', words: 'contador exportar siigo alegra world office copia', feature: 'advanced' },
  { label: '📊 Panel financiero', href: '/app/panel', words: 'inicio panel resumen como voy' },
];

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export default function QuickFind() {
  const router = useRouter();
  const plan = usePlan();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); }
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) { setQ(''); setHits([]); setSel(0); setTimeout(() => input.current?.focus(), 30); }
  }, [open]);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api<{ hits: Hit[] }>(`/api/buscar?q=${encodeURIComponent(q.trim())}`).then((d) => setHits(d.hits)).catch(() => setHits([])), 200);
    return () => clearTimeout(t);
  }, [q]);

  const f = fold(q.trim());
  const actions = ACTIONS.filter((a) => (!a.feature || !plan.loaded || plan.can(a.feature)) && (!f || f.split(/\s+/).every((t) => fold(`${a.label} ${a.words}`).split(/[^a-z0-9ñ]+/).some((w) => w.startsWith(t))))).slice(0, f ? 4 : 8);
  const items: { label: string; detail: string; href: string; kind: string }[] = [
    ...actions.map((a) => ({ label: a.label, detail: '', href: a.href, kind: 'Acción' })),
    ...hits,
  ];
  // En la misma pantalla las páginas leen la dirección solo al abrir: se recarga para que tome «nueva», «id»…
  const go = (href: string) => { setOpen(false); if (href.split('?')[0] === window.location.pathname) window.location.assign(href); else router.push(href); };

  return (
    <>
      <button type="button" className="ghost find-btn" aria-label="Buscar o crear (Ctrl+K)" title="Buscar o crear (Ctrl+K)" onClick={() => setOpen(true)}>
        <span aria-hidden="true">🔍</span><span className="hide-sm"> Buscar</span>
      </button>
      {open && (
        <div className="find-backdrop" onClick={() => setOpen(false)}>
          <div className="find-box" role="dialog" aria-label="Buscar o crear" onClick={(e) => e.stopPropagation()}>
            <input
              ref={input} value={q} placeholder="Busca un cliente, factura, producto… o escribe qué quieres hacer"
              onChange={(e) => { setQ(e.target.value); setSel(0); }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
                if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
                if (e.key === 'Enter' && items[sel]) go(items[sel].href);
              }}
            />
            <div className="find-list" role="listbox">
              {items.map((it, i) => (
                <button key={`${it.href}-${i}`} type="button" role="option" aria-selected={i === sel} className={`find-item ${i === sel ? 'sel' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => go(it.href)}>
                  <span className="find-kind">{it.kind}</span>
                  <span className="grow"><strong>{it.label}</strong>{it.detail && <span className="muted small"> · {it.detail}</span>}</span>
                </button>
              ))}
              {f.length >= 2 && !hits.length && <p className="muted small" style={{ padding: '8px 12px' }}>No encontré datos con «{q.trim()}».</p>}
            </div>
            <p className="muted small" style={{ margin: '6px 12px 10px' }}>Atajo: Ctrl+K desde cualquier pantalla.</p>
          </div>
        </div>
      )}
    </>
  );
}
