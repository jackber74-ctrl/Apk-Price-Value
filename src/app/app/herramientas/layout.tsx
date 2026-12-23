'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { FIN_TOOLS } from '@/lib/finanzas-tools';

const TOOLS = [{ href: '/app/herramientas', label: 'Todas' }, ...FIN_TOOLS];

export default function ToolsLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  useEffect(() => {
    document.querySelector('.subnav a.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [path]);
  return (
    <>
      <nav className="subnav" style={{ marginTop: 12 }}>
        {TOOLS.map((t) => (
          <Link key={t.href} href={t.href} className={path === t.href ? 'active' : ''}>{t.label}</Link>
        ))}
      </nav>
      {children}
      <p className="muted small fin-disclaimer">
        Estas herramientas son orientativas y educativas. Los resultados son estimaciones con los datos que tú ingresas y no
        constituyen asesoría financiera, de inversión ni de crédito. Antes de tomar una decisión, consulta con un asesor
        y revisa las condiciones reales de cada entidad (tasas, seguros, comisiones e impuestos).
      </p>
    </>
  );
}
