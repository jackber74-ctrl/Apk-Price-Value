'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import PlanGate from '@/components/PlanGate';

const TABS = [
  { href: '/app/contabilidad', label: 'Resumen' },
  { href: '/app/contabilidad/comprobantes', label: 'Comprobantes' },
  { href: '/app/contabilidad/compras', label: 'Compras y gastos' },
  { href: '/app/contabilidad/soporte', label: 'Documento soporte' },
  { href: '/app/contabilidad/bancos', label: 'Bancos' },
  { href: '/app/contabilidad/inventario', label: 'Inventario' },
  { href: '/app/contabilidad/informes', label: 'Informes' },
  { href: '/app/contabilidad/revision', label: 'Revisión y cierre' },
  { href: '/app/contabilidad/cuentas', label: 'Plan de cuentas' },
  { href: '/app/contabilidad/terceros', label: 'Terceros y centros de costo' },
  { href: '/app/contabilidad/importar', label: 'Importar' },
  { href: '/app/contabilidad/exportar', label: 'Exportar y copias' },
  { href: '/app/contabilidad/impuestos', label: 'Impuestos' },
  { href: '/app/contabilidad/calendario', label: 'Calendario' },
  { href: '/app/contabilidad/automatizacion', label: 'Automatización' },
];

export default function ContabilidadLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  // En el celular las pestañas se deslizan de lado: deja visible la pestaña actual.
  useEffect(() => {
    document.querySelector('.subnav a.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [path]);
  return (
    <>
      <nav className="subnav no-print" style={{ marginTop: 12 }}>
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} className={path === t.href ? 'active' : ''}>{t.label}</Link>
        ))}
      </nav>
      <PlanGate feature="advanced" title="Contabilidad">{children}</PlanGate>
    </>
  );
}
