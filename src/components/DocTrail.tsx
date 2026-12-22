'use client';
// Cadena de documentos vinculados: Cotización A12 → Factura A30 → FV5 → RC3 → Banco.
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { money } from '@/lib/format';

type Node = { kind: string; label: string; number: string; date: string; total: number | null; status: string; href: string };

export default function DocTrail({ tipo, id, current }: { tipo: 'cotizacion' | 'factura' | 'comprobante' | 'compra'; id: number; current?: string }) {
  const [nodes, setNodes] = useState<Node[] | null>(null);
  useEffect(() => {
    let alive = true;
    api<{ nodes: Node[] }>(`/api/vinculos?tipo=${tipo}&id=${id}`).then((d) => alive && setNodes(d.nodes)).catch(() => alive && setNodes([]));
    return () => { alive = false; };
  }, [tipo, id]);
  if (!nodes || nodes.length < 2) return null;
  return (
    <section className="card no-print doc-trail" aria-label="Documentos vinculados">
      <h2 style={{ marginBottom: 6 }}>Documentos vinculados</h2>
      <ol className="trail">
        {nodes.map((n, i) => {
          const here = n.kind === tipo && (current ? n.number === current : false);
          const body = (
            <>
              <span className="trail-label">{n.label}</span>
              <strong>{n.number}</strong>
              <span className="muted small">{[n.date, n.total != null ? money(n.total) : '', n.status].filter(Boolean).join(' · ')}</span>
            </>
          );
          return (
            <li key={`${n.kind}-${n.number}-${i}`} className={here ? 'here' : ''}>
              {here ? <div>{body}</div> : <Link href={n.href}>{body}</Link>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
