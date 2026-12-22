'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import PlanGate from '@/components/PlanGate';
import { api } from '@/lib/client';
import { waLink } from '@/lib/collect';
import { ROLES, ROLE_INFO, type Role } from '@/lib/team-core';

type Member = { id: number; name: string; role: Role; member: string | null; email: string | null; accepted_at: string | null };

function Team() {
  const [team, setTeam] = useState<Member[]>([]);
  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('vendedor');
  const [link, setLink] = useState('');
  const [error, setError] = useState('');
  const [actingElsewhere, setActingElsewhere] = useState('');
  const load = () => api<{ team: Member[]; current: { owner_id: number; business: string }; own: { owner_id: number } }>('/api/equipo')
    .then((d) => { setTeam(d.team); setActingElsewhere(d.current.owner_id !== d.own.owner_id ? d.current.business : ''); })
    .catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function create() {
    setError('');
    try {
      const { token } = await api<{ token: string }>('/api/equipo', { method: 'POST', body: { accion: 'invitar', nombre: name, rol: role } });
      setLink(`${window.location.origin}/app/unirse/${token}`);
      setName('');
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function change(m: Member, r: Role) {
    await api('/api/equipo', { method: 'POST', body: { accion: 'rol', id: m.id, rol: r } }).catch((e) => setError(e.message));
    load();
  }
  async function remove(m: Member) {
    if (!window.confirm(`¿Quitar a ${m.member ?? m.name} del equipo? Deja de entrar a tu negocio de inmediato.`)) return;
    await api(`/api/equipo?id=${m.id}`, { method: 'DELETE' }).catch((e) => setError(e.message));
    load();
  }

  return (
    <>
      <div className="page-head">
        <h1>Mi equipo</h1>
        <p className="muted">Invita a tu contador, a un socio o a quien te ayuda a vender. Cada persona entra con su propia cuenta y solo ve lo que su rol permite. Todo lo que hacen queda en el <Link href="/app/actividad">historial de cambios</Link>.</p>
      </div>
      {actingElsewhere && <div className="alert">Ahora estás trabajando en el negocio de {actingElsewhere}. Este equipo es el de tu propio negocio.</div>}
      {error && <div className="alert bad">{error}</div>}

      <section className="card">
        <h2>Invitar a alguien</h2>
        <div className="row" style={{ alignItems: 'end' }}>
          <div className="field"><label htmlFor="tn">Nombre</label><input id="tn" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej.: Laura, mi contadora" /></div>
          <div className="field shrink"><label htmlFor="tr">Rol</label>
            <select id="tr" value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}</select>
          </div>
          <div className="field shrink"><label>&nbsp;</label><button type="button" onClick={create}>Crear invitación</button></div>
        </div>
        <p className="muted small">{ROLE_INFO[role].detail}</p>
        {link && (
          <div className="alert" style={{ wordBreak: 'break-all' }}>
            Envíale este enlace (sirve una sola vez): <strong>{link}</strong>
            <div className="row" style={{ marginTop: 8 }}>
              <button type="button" className="shrink" onClick={() => navigator.clipboard?.writeText(link)}>Copiar</button>
              <a className="btn ghost shrink" target="_blank" rel="noopener noreferrer" href={waLink('', `Te invito a trabajar en mi negocio en Apk Price Value. Entra con tu cuenta (o créala gratis) aquí: ${link}`)}>Enviar por WhatsApp</a>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Personas</h2>
        {!team.length && <p className="muted small">Aún no has invitado a nadie.</p>}
        {team.map((m) => (
          <div key={m.id} className="check-row">
            <span className="grow">
              <strong>{m.member ?? m.name}</strong>
              <br /><span className="muted small">{m.accepted_at ? `${m.email ?? ''} · entró el ${m.accepted_at.slice(0, 10)}` : 'Invitación sin aceptar'}</span>
            </span>
            <select className="shrink" aria-label="Rol" value={m.role} onChange={(e) => change(m, e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_INFO[r].label}</option>)}</select>
            <button type="button" className="danger shrink" onClick={() => remove(m)}>Quitar</button>
          </div>
        ))}
      </section>
    </>
  );
}

export default function Page() {
  return <PlanGate feature="save" title="Mi equipo"><Team /></PlanGate>;
}
