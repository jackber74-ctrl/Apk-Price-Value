'use client';
import { use, useEffect, useState } from 'react';
import { api } from '@/lib/client';

export default function Join({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [inv, setInv] = useState<{ business: string; roleLabel: string; roleDetail: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<{ business: string; roleLabel: string; roleDetail: string }>(`/api/equipo?invitacion=${encodeURIComponent(token)}`).then(setInv).catch((e) => setError(e.message));
  }, [token]);
  async function accept() {
    setBusy(true);
    try {
      await api('/api/equipo', { method: 'POST', body: { accion: 'aceptar', token } });
      window.location.href = '/app/panel';
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="card" style={{ maxWidth: 520, margin: '24px auto' }}>
      <h1>Invitación a un equipo</h1>
      {error && <div className="alert bad">{error}</div>}
      {inv && (
        <>
          <p>Te invitan a trabajar en <strong>{inv.business || 'un negocio'}</strong> como <strong>{inv.roleLabel}</strong>.</p>
          <p className="muted small">{inv.roleDetail} Tu propia cuenta y tus datos siguen aparte: cambias de negocio desde el menú.</p>
          <button type="button" disabled={busy} onClick={accept}>{busy ? 'Entrando…' : 'Aceptar y entrar'}</button>
        </>
      )}
    </section>
  );
}
