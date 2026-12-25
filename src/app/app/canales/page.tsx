'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import CrudTable from '@/components/CrudTable';
import PlanGate from '@/components/PlanGate';
import { api, create, list } from '@/lib/client';
import { CHANNEL_PRESETS, priceByChannel, type Channel } from '@/lib/channels';
import { money, pct } from '@/lib/format';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/pricing';

const EXAMPLE_COST = 10000;

function Canales() {
  const [rows, setRows] = useState<Channel[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    Promise.all([list<Channel>('sales_channels'), api<{ settings: Settings }>('/api/settings')])
      .then(([c, s]) => { setRows(c); setSettings(s.settings); })
      .catch((e) => setMsg(e.message))
      .finally(() => setLoading(false));
  }, []);

  async function loadPresets() {
    try {
      const made: Channel[] = [];
      for (const p of CHANNEL_PRESETS) made.push(await create<Channel>('sales_channels', p));
      setRows((prev) => [...prev, ...made]);
      setMsg('Quedaron cargados los canales de ejemplo. Revisa las comisiones y cámbialas por las de tu contrato.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  }

  if (loading) return <p className="muted">Cargando…</p>;

  const example = priceByChannel(
    {
      unitCost: EXAMPLE_COST,
      margin: settings.margin,
      ivaRate: settings.iva_responsable ? settings.iva_rate : 0,
      roundTo: settings.round_to,
      ivaResponsable: settings.iva_responsable,
    },
    rows.map((r) => ({ ...r, commission: Number(r.commission), fixed_fee: Number(r.fixed_fee), extra_cost: Number(r.extra_cost) })),
  );

  return (
    <>
      <div className="page-head">
        <h1>Canales de venta</h1>
        <p className="muted">
          Vender en Mercado Libre, por domicilios o con datáfono cuesta distinto que vender en efectivo. Aquí pones lo que cobra cada canal y la
          calculadora y el modo avanzado te dan un precio para cada uno.
        </p>
      </div>
      {msg && <div className="alert">{msg}</div>}

      <section className="card">
        <h2>Tus canales</h2>
        <p className="muted small">
          Comisión = % que se queda la plataforma del precio sin IVA. Cobro fijo = lo que cobra por cada venta. Costo extra = lo que tú pones por
          unidad en ese canal (envío que asumes, empaque especial). Si no eres responsable de IVA, el IVA de la comisión se suma como costo.
        </p>
        {rows.length === 0 && (
          <p>
            <button type="button" onClick={loadPresets}>Cargar canales de ejemplo</button>{' '}
            <span className="muted small">Efectivo, datáfono, link de pago, Mercado Libre y domicilios, con valores de referencia que puedes cambiar.</span>
          </p>
        )}
        <CrudTable<Channel>
          resource="sales_channels"
          rows={rows}
          setRows={setRows}
          blank={{ name: 'Nuevo canal', commission: 0, fixed_fee: 0, extra_cost: 0, fee_iva: true, active: true }}
          addLabel="+ Agregar canal"
          csvName="canales-de-venta"
          cols={[
            { key: 'name', label: 'Canal', width: 300 },
            { key: 'commission', label: '% comisión', type: 'pct', width: 90 },
            { key: 'fixed_fee', label: 'Cobro fijo por venta ($)', type: 'num' },
            { key: 'extra_cost', label: 'Costo extra por unidad ($)', type: 'num' },
            { key: 'fee_iva', label: 'Cobra IVA sobre la comisión', type: 'bool' },
            { key: 'active', label: 'Usar', type: 'bool' },
          ]}
        />
        <p className="muted small" style={{ marginTop: 10 }}>
          Los valores de ejemplo son aproximados. Mercado Libre cobra distinto según la categoría y el tipo de publicación, y puede sumar un cargo
          fijo y parte del envío: revisa su simulador en tu cuenta de vendedor.
        </p>
      </section>

      {example.length > 0 && (
        <section className="card">
          <h2>Ejemplo: un producto que te cuesta {money(EXAMPLE_COST)}</h2>
          <p className="muted small">Con tu margen de Configuración ({pct(settings.margin, 0)}) y redondeo a {money(settings.round_to)}.</p>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Canal</th><th className="num">Precio sugerido</th><th className="num">Costo del canal por venta</th><th className="num">Ganancia</th></tr></thead>
              <tbody>
                {example.map((c) => (
                  <tr key={c.channel.id}>
                    <td>{c.channel.name}</td>
                    <td className="num"><strong>{c.ok ? money(c.finalPrice) : '—'}</strong></td>
                    <td className="num">{c.ok ? money((c.finalPrice / (1 + (settings.iva_responsable ? settings.iva_rate : 0))) * c.commission + c.perSale) : c.message}</td>
                    <td className="num">{c.ok ? money(c.profit) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small" style={{ marginTop: 8 }}>
            Mira el precio de cada canal en la <Link href="/app/calculadora">calculadora</Link> o, por producto, en el <Link href="/app/avanzado">modo avanzado</Link>.
          </p>
        </section>
      )}
    </>
  );
}

export default function Page() {
  return (
    <PlanGate feature="save" title="Canales de venta">
      <Canales />
    </PlanGate>
  );
}
