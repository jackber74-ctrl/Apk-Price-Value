import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUserId } from '@/lib/auth';
import { PRICES, cop } from '@/lib/plans';

export default async function Home() {
  if (await currentUserId()) redirect('/app/calculadora');
  return (
    <main className="hero">
      <p className="badge">Para emprendimientos y pequeños negocios en Colombia</p>
      <h1>Sabe cuánto cobrar y si de verdad estás ganando</h1>
      <p className="muted">
        Suma tus costos reales, elige cuánto quieres ganar y obtén el precio justo para cada canal donde vendes. Cuando sube un insumo, la app
        te dice qué productos perdieron margen y a cuánto subirlos.
      </p>
      <div className="actions">
        <Link className="btn" href="/registro">Calcular mi primer precio gratis</Link>
        <Link className="btn ghost" href="/login">Ya tengo cuenta</Link>
        <Link className="btn ghost" href="/planes">Ver planes</Link>
        <Link className="btn ghost" href="/descargar">Descargar la app</Link>
      </div>
      <div className="features">
        <div className="card"><h3>Precio con tus costos reales</h3><p className="muted small">Materiales, empaque, tu tiempo y los gastos fijos del mes. Eliges el % de ganancia y ves el precio, la ganancia y el punto de equilibrio.</p></div>
        <div className="card"><h3>Un precio para cada canal</h3><p className="muted small">Efectivo, datáfono, link de pago, Mercado Libre o domicilios: cada uno cobra distinto. Ve el precio de cada canal y dónde pierdes plata.</p></div>
        <div className="card"><h3>Alertas cuando sube un costo</h3><p className="muted small">Cambias el precio de un insumo y la app te muestra qué productos quedaron por debajo de tu margen y el precio nuevo sugerido.</p></div>
        <div className="card"><h3>Cotiza y factura</h3><p className="muted small">Pasa el precio a una cotización con tu logo, conviértela en factura y expórtala para el Facturador Gratuito DIAN.</p></div>
        <div className="card"><h3>Proveedores y contabilidad</h3><p className="muted small">Busca y compara proveedores en línea, y lleva compras, bancos, inventario e impuestos sin salir de la app.</p></div>
        <Link href="/planes" className="card plan-card">
          <h3>⭐ Gratis, Emprendedor y Negocio</h3>
          <p className="muted small">Empieza gratis. Emprendedor desde {cop(PRICES.pro.monthly)} y Negocio desde {cop(PRICES.max.monthly)} al mes, con descuento semestral y anual.</p>
          <span className="small">Ver planes y precios →</span>
        </Link>
      </div>
      <p className="muted small" style={{ marginTop: 18 }}>
        En tu celular y en tu computador: Android, iPhone, Windows o Linux. <Link href="/descargar">Descargar la app</Link>
      </p>
    </main>
  );
}
