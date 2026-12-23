import Link from 'next/link';
import { FIN_TOOLS } from '@/lib/finanzas-tools';

export default function HerramientasPage() {
  return (
    <>
      <div className="page-head">
        <h1>Herramientas financieras</h1>
        <p className="muted">Calculadoras sencillas para tomar mejores decisiones con tu dinero y el de tu negocio. Todo en pesos colombianos.</p>
      </div>
      <div className="fin-hub">
        {FIN_TOOLS.map((t) => (
          <Link key={t.href} href={t.href} className="card">
            <span className="fin-icon" aria-hidden="true">{t.icon}</span>
            <strong>{t.label}</strong>
            <span className="muted small">{t.text}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
