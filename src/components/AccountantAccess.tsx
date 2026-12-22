'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { waLink } from '@/lib/collect';

type Share = { id: number; name: string; expires_at: string; revoked: boolean; last_used: string | null };

/** Crear y quitar enlaces de solo lectura para el contador. */
export default function AccountantAccess() {
  const [rows, setRows] = useState<Share[]>([]);
  const [name, setName] = useState('Mi contador');
  const [days, setDays] = useState('90');
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const load = () => api<{ rows: Share[] }>('/api/contabilidad/contador').then((d) => setRows(d.rows)).catch(() => {});
  useEffect(() => { load(); }, []);

  async function create() {
    setError('');
    try {
      const { token } = await api<{ token: string }>('/api/contabilidad/contador', { method: 'POST', body: { nombre: name, dias: Number(days) } });
      setLink(`${window.location.origin}/contador/${token}`);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function revoke(s: Share) {
    if (!window.confirm(`¿Quitar el acceso de ${s.name}? El enlace deja de funcionar de inmediato.`)) return;
    await api(`/api/contabilidad/contador?id=${s.id}`, { method: 'DELETE' }).catch(() => {});
    load();
  }
  const active = rows.filter((r) => !r.revoked && r.expires_at > new Date().toISOString());
  return (
    <section className="card">
      <h2>Acceso para tu contador</h2>
      <p className="muted small">Un enlace para que tu contador vea los informes, la revisión automática y descargue el paquete y la exógena, sin cuenta ni contraseña y sin poder cambiar nada. Lo quitas cuando quieras.</p>
      {error && <div className="alert bad">{error}</div>}
      <div className="row" style={{ alignItems: 'end' }}>
        <div className="field"><label htmlFor="cn">Para quién</label><input id="cn" value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field shrink"><label htmlFor="cd">Vence en</label>
          <select id="cd" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="30">30 días</option><option value="90">90 días</option><option value="180">6 meses</option><option value="366">1 año</option>
          </select>
        </div>
        <div className="field shrink"><label>&nbsp;</label><button type="button" onClick={create}>Crear enlace</button></div>
      </div>
      {link && (
        <div className="alert" style={{ wordBreak: 'break-all' }}>
          Copia este enlace ahora (por seguridad no se vuelve a mostrar): <strong>{link}</strong>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="shrink" onClick={() => navigator.clipboard?.writeText(link)}>Copiar</button>
            <a className="btn ghost shrink" target="_blank" rel="noopener noreferrer" href={waLink('', `Hola, te comparto el acceso de solo lectura a mi contabilidad: ${link}`)}>Enviar por WhatsApp</a>
          </div>
        </div>
      )}
      {active.map((s) => (
        <div key={s.id} className="check-row">
          <span className="grow"><strong>{s.name}</strong><br /><span className="muted small">Vence el {s.expires_at.slice(0, 10)}{s.last_used ? ` · último ingreso ${s.last_used.slice(0, 10)}` : ' · aún no entra'}</span></span>
          <button type="button" className="danger shrink" onClick={() => revoke(s)}>Quitar acceso</button>
        </div>
      ))}
    </section>
  );
}
