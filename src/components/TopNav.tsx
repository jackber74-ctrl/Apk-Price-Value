'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { usePlan } from '@/lib/use-plan';
import { isNativeApp } from '@/lib/native';
import type { Feature } from '@/lib/plans';
import { FIN_TOOLS } from '@/lib/finanzas-tools';

type Item = { href: string; label: string };
export type Group = { id: string; icon: string; label: string; feature?: Feature; items: Item[] };

/** Todas las opciones de la plataforma, agrupadas. */
export const GROUPS: Group[] = [
  {
    id: 'precios', icon: '🧮', label: 'Precios',
    items: [
      { href: '/app/calculadora', label: 'Calculadora' },
      { href: '/app/buscador', label: 'Buscar proveedores' },
      { href: '/app/canales', label: 'Canales de venta' },
    ],
  },
  {
    id: 'ventas', icon: '🧾', label: 'Ventas', feature: 'save',
    items: [
      { href: '/app/cotizador', label: 'Cotizador' },
      { href: '/app/facturacion', label: 'Facturación' },
    ],
  },
  {
    id: 'avanzado', icon: '⚙️', label: 'Modo avanzado', feature: 'advanced',
    items: [
      { href: '/app/avanzado', label: 'Productos y precios' },
      { href: '/app/avanzado/alertas', label: 'Alertas de margen' },
      { href: '/app/avanzado/insumos', label: 'Insumos y comparador' },
      { href: '/app/avanzado/proveedores', label: 'Proveedores' },
      { href: '/app/avanzado/gastos', label: 'Gastos fijos' },
      { href: '/app/avanzado/personal', label: 'Mano de obra' },
      { href: '/app/avanzado/equipos', label: 'Equipos' },
      { href: '/app/avanzado/configuracion', label: 'Configuración' },
    ],
  },
  {
    id: 'contabilidad', icon: '📒', label: 'Contabilidad', feature: 'advanced',
    items: [
      { href: '/app/contabilidad', label: 'Resumen' },
      { href: '/app/contabilidad/comprobantes', label: 'Comprobantes' },
      { href: '/app/contabilidad/compras', label: 'Compras y gastos' },
      { href: '/app/contabilidad/bancos', label: 'Bancos' },
      { href: '/app/contabilidad/inventario', label: 'Inventario' },
      { href: '/app/contabilidad/informes', label: 'Informes' },
      { href: '/app/contabilidad/cuentas', label: 'Plan de cuentas' },
      { href: '/app/contabilidad/terceros', label: 'Terceros y centros de costo' },
      { href: '/app/contabilidad/importar', label: 'Importar' },
      { href: '/app/contabilidad/impuestos', label: 'Impuestos' },
      { href: '/app/contabilidad/calendario', label: 'Calendario' },
      { href: '/app/contabilidad/automatizacion', label: 'Automatización' },
    ],
  },
  {
    id: 'finanzas', icon: '💰', label: 'Herramientas financieras',
    items: [{ href: '/app/herramientas', label: 'Todas las herramientas' }, ...FIN_TOOLS.map(({ href, label }) => ({ href, label }))],
  },
  {
    id: 'cuenta', icon: '👤', label: 'Mi cuenta',
    items: [
      { href: '/app/cuenta', label: 'Datos y logo' },
      { href: '/planes', label: 'Planes' },
      { href: '/descargar', label: 'Descargar app' },
    ],
  },
];

/** Atajos que se ven siempre: arriba en computador, abajo en el celular. */
const QUICK: (Item & { icon: string })[] = [
  { href: '/app/calculadora', label: 'Calcular', icon: '🧮' },
  { href: '/app/cotizador', label: 'Cotizar', icon: '📝' },
  { href: '/app/facturacion', label: 'Facturar', icon: '🧾' },
  { href: '/app/contabilidad', label: 'Contab.', icon: '📒' },
];

function isActive(path: string, href: string) {
  // «Resumen», «Productos y precios» y «Todas las herramientas» son la raíz de su sección: solo activos en su ruta exacta.
  if (href === '/app/contabilidad' || href === '/app/avanzado' || href === '/app/herramientas') return path === href;
  return path === href || path.startsWith(href + '/');
}

function groupOf(path: string) {
  return GROUPS.find((g) => g.items.some((i) => path === i.href || path.startsWith(i.href + '/')))?.id;
}

export default function TopNav() {
  const path = usePathname();
  const plan = usePlan();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [native, setNative] = useState(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const current = groupOf(path);
  const title = GROUPS.flatMap((g) => g.items).find((i) => isActive(path, i.href))?.label ?? 'Apk Price Value';

  useEffect(() => setNative(isNativeApp()), []);
  // Al cambiar de pantalla se cierra el menú y se despliega el grupo de la pantalla actual.
  useEffect(() => {
    setOpen(false);
    if (current) setExpanded((e) => ({ ...e, [current]: true }));
  }, [path, current]);
  useEffect(() => {
    document.body.classList.toggle('menu-open', open);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Deslizar desde el borde izquierdo abre el menú; deslizar a la izquierda lo cierra.
  useEffect(() => {
    function start(e: TouchEvent) {
      const t = e.touches[0];
      touch.current = { x: t.clientX, y: t.clientY };
    }
    function end(e: TouchEvent) {
      const s = touch.current;
      touch.current = null;
      if (!s) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s.x;
      const dy = Math.abs(t.clientY - s.y);
      if (dy > 60) return;
      if (!open && s.x < 28 && dx > 60) setOpen(true);
      if (open && dx < -60) setOpen(false);
    }
    window.addEventListener('touchstart', start, { passive: true });
    window.addEventListener('touchend', end, { passive: true });
    return () => {
      window.removeEventListener('touchstart', start);
      window.removeEventListener('touchend', end);
    };
  }, [open]);

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login';
  }
  const locked = (f?: Feature) => !!f && plan.loaded && !plan.can(f);

  return (
    <>
      <header className="topbar no-print">
        <div className="shell">
          <button type="button" className="menu-btn" aria-label="Abrir menú" aria-expanded={open} onClick={() => setOpen(true)}>
            <span /><span /><span />
          </button>
          <span className="topbar-title">{title}</span>
          <nav className="nav quick-top">
            {QUICK.map((q) => (
              <Link key={q.href} href={q.href} className={path.startsWith(q.href) ? 'active' : ''}>{q.label}</Link>
            ))}
          </nav>
          {!native && <Link href="/descargar" className="btn ghost hide-sm">Descargar app</Link>}
          <Link href="/app/calculadora" className="brand brand-right" aria-label="Apk Price Value, ir al inicio">
            <img src="/icons/icon-192.png" alt="" width={32} height={32} />
            <span className="brand-name">Apk <span>Price Value</span></span>
          </Link>
        </div>
      </header>

      <div className={`drawer-backdrop ${open ? 'show' : ''}`} onClick={() => setOpen(false)} aria-hidden="true" />
      <aside className={`drawer ${open ? 'open' : ''}`} aria-hidden={!open} aria-label="Menú principal">
        <div className="drawer-head">
          <span className="brand">Apk <span>Price Value</span></span>
          <button type="button" className="ghost drawer-close" aria-label="Cerrar menú" onClick={() => setOpen(false)}>✕</button>
        </div>
        <p className="muted small drawer-hint">¿Qué quieres hacer?</p>
        <nav className="drawer-groups">
          {GROUPS.map((g) => {
            const isOpen = !!expanded[g.id];
            return (
              <section key={g.id} className={`dgroup ${g.id === current ? 'current' : ''}`}>
                <button type="button" className="dgroup-head" aria-expanded={isOpen} onClick={() => setExpanded((e) => ({ ...e, [g.id]: !isOpen }))}>
                  <span className="dgroup-icon" aria-hidden="true">{g.icon}</span>
                  <span className="dgroup-label">{g.label}</span>
                  {locked(g.feature) && <span className="lock" aria-label="Requiere un plan superior">🔒</span>}
                  <span className={`chev ${isOpen ? 'up' : ''}`} aria-hidden="true">▾</span>
                </button>
                {isOpen && (
                  <div className="dgroup-items">
                    {g.items.filter((i) => !(native && i.href === '/descargar')).map((i) => (
                      <Link key={i.href} href={i.href} className={isActive(path, i.href) ? 'active' : ''}>{i.label}</Link>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </nav>
        <button type="button" className="ghost drawer-logout" onClick={logout}>Cerrar sesión</button>
      </aside>

      <nav className="bottom-bar no-print" aria-label="Accesos rápidos">
        {QUICK.map((q) => (
          <Link key={q.href} href={q.href} className={path.startsWith(q.href) ? 'active' : ''}>
            <span aria-hidden="true">{q.icon}</span>{q.label}
          </Link>
        ))}
        <button type="button" onClick={() => setOpen(true)} className={open ? 'active' : ''}>
          <span aria-hidden="true">☰</span>Menú
        </button>
      </nav>
    </>
  );
}
