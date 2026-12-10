'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { money } from '@/lib/format';

type Reminder = { kind: string; title: string; date: string; amount: number | null; href: string; overdue: boolean };
type Resumen = {
  created: boolean;
  reminders: Reminder[];
  recurring: { posted: number; errors: string[] };
  sync: { facturas: number; pagos: number; anuladas: number; errores: string[] };
  counts: { entries: number; last: string | null };
  kpi: Record<'disponible' | 'cartera' | 'inventario' | 'proveedores' | 'impuestos' | 'pasivo' | 'ingresosMes' | 'gastosMes' | 'utilidadMes' | 'ingresosAno' | 'utilidadAno', number>;
};

const KPIS: { key: keyof Resumen['kpi']; label: string; href: string }[] = [
  { key: 'disponible', label: 'Plata disponible (caja y bancos)', href: '/app/contabilidad/informes?tipo=auxiliar&cuenta=11' },
  { key: 'cartera', label: 'Te deben (cartera)', href: '/app/contabilidad/informes?tipo=terceros&cuenta=1305' },
  { key: 'proveedores', label: 'Debes a proveedores', href: '/app/contabilidad/informes?tipo=terceros&cuenta=2205' },
  { key: 'impuestos', label: 'Impuestos por pagar', href: '/app/contabilidad/informes?tipo=auxiliar&cuenta=24' },
  { key: 'ingresosMes', label: 'Ingresos del mes', href: '/app/contabilidad/informes?tipo=resultados' },
  { key: 'gastosMes', label: 'Costos y gastos del mes', href: '/app/contabilidad/informes?tipo=resultados' },
  { key: 'utilidadMes', label: 'Utilidad del mes', href: '/app/contabilidad/informes?tipo=resultados' },
  { key: 'utilidadAno', label: 'Utilidad del año', href: '/app/contabilidad/informes?tipo=resultados' },
];

export default function ContabilidadResumen() {
  const [data, setData] = useState<Resumen | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<Resumen>('/api/contabilidad/resumen').then(setData).catch((e) => setError(e.message));
  }, []);
  if (error) return <div className="alert bad">{error}</div>;
  if (!data) return <p className="muted">Preparando tu contabilidad…</p>;
  const s = data.sync;
  return (
    <>
      <div className="page-head">
        <h1>Contabilidad</h1>
        <p className="muted">Partida doble con el PUC colombiano. Tus facturas de venta y sus pagos se contabilizan solos.</p>
      </div>
      {data.created && <div className="alert">Creamos tu plan de cuentas con el PUC base. Puedes ajustarlo en <Link href="/app/contabilidad/cuentas">Plan de cuentas</Link> o importar el tuyo.</div>}
      {(s.facturas > 0 || s.pagos > 0 || s.anuladas > 0) && (
        <div className="alert">Se contabilizaron {s.facturas} factura(s), {s.pagos} pago(s) y {s.anuladas} anulación(es) nuevas.</div>
      )}
      {s.errores.length > 0 && (
        <div className="alert bad">
          No se pudieron contabilizar algunas facturas: {s.errores.slice(0, 3).join(' · ')}. Revisa las cuentas en <Link href="/app/contabilidad/automatizacion">Automatización</Link>.
        </div>
      )}
      <div className="kpis">
        {KPIS.map((k) => (
          <Link key={k.key} href={k.href} className="kpi" style={{ textDecoration: 'none', color: 'inherit' }}>
            <div className="label">{k.label}</div>
            <div className={`value ${data.kpi[k.key] < 0 ? 'neg' : ''}`}>{money(data.kpi[k.key])}</div>
          </Link>
        ))}
      </div>
      {data.reminders.length > 0 && (
        <section className="card">
          <h2>Próximos vencimientos</h2>
          {data.reminders.slice(0, 8).map((r, i) => (
            <div key={i} className="check-row">
              {r.overdue && <span className="badge bad">Vencido</span>}
              <span className="grow"><Link href={r.href}>{r.title}</Link></span>
              <span className="muted small">{r.date}</span>
              <strong style={{ minWidth: 110, textAlign: 'right' }}>{r.amount != null ? money(r.amount) : ''}</strong>
            </div>
          ))}
          <p className="small" style={{ marginTop: 8 }}><Link href="/app/contabilidad/calendario">Ver calendario completo</Link></p>
        </section>
      )}
      {data.recurring.posted > 0 && <div className="alert">Se registraron {data.recurring.posted} comprobante(s) recurrente(s).</div>}
      <div className="grid2">
        <section className="card">
          <h2>Acciones rápidas</h2>
          <div className="row">
            <Link className="btn shrink" href="/app/contabilidad/compras">Registrar compra o gasto</Link>
            <Link className="btn ghost shrink" href="/app/contabilidad/bancos">Subir extracto</Link>
            <Link className="btn ghost shrink" href="/app/contabilidad/comprobantes?nuevo=CI">Registrar un ingreso</Link>
            <Link className="btn ghost shrink" href="/app/contabilidad/comprobantes?nuevo=AP">Saldos iniciales</Link>
            <Link className="btn ghost shrink" href="/app/contabilidad/informes?tipo=general">Balance general</Link>
            <Link className="btn ghost shrink" href="/app/contabilidad/importar">Importar desde Excel</Link>
          </div>
          <p className="muted small" style={{ marginTop: 12 }}>
            {data.counts.entries} comprobante(s) contabilizado(s){data.counts.last ? `, el último del ${data.counts.last}` : ''}.
          </p>
        </section>
        <section className="card">
          <h2>Cómo empezar</h2>
          <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
            <li>Registra lo que tienes hoy (caja, bancos, inventario, deudas) con un comprobante de <strong>saldos iniciales</strong>.</li>
            <li>Tus facturas de venta ya entran solas. Registra tus compras y gastos como <strong>egresos</strong>.</li>
            <li>Mira el <strong>balance general</strong> y el <strong>estado de resultados</strong> cuando quieras y descárgalos en Excel o PDF.</li>
          </ol>
        </section>
      </div>
    </>
  );
}
