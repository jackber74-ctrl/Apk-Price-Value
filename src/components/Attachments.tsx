'use client';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';

type Row = { id: number; name: string; mime: string; size: number; created_at: string; by: string | null };

/** Achica las fotos grandes antes de subirlas (las fotos del celular pesan 3–8 MB). */
async function shrink(file: File): Promise<File> {
  if (!/^image\/(jpe?g|png|webp)$/.test(file.type) || file.size < 900_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.82));
    return blob ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

/** Soportes de un documento: foto o PDF de la factura del proveedor, recibos, extractos. */
export default function Attachments({ tipo, id, title = 'Soportes' }: { tipo: string; id: number; title?: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const load = () => api<{ rows: Row[] }>(`/api/adjuntos?tipo=${tipo}&id=${id}`).then((d) => setRows(d.rows)).catch(() => {});
  useEffect(() => { load(); }, [tipo, id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setError('');
    try {
      for (const f of Array.from(files)) {
        const fd = new FormData();
        fd.set('archivo', await shrink(f));
        fd.set('tipo', tipo);
        fd.set('id', String(id));
        const res = await fetch('/api/adjuntos', { method: 'POST', body: fd });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Error ${res.status}`);
      }
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  async function del(r: Row) {
    if (!window.confirm(`¿Borrar «${r.name}»?`)) return;
    await api(`/api/adjuntos?id=${r.id}`, { method: 'DELETE' }).catch((e) => setError(e.message));
    load();
  }
  const kb = (n: number) => (n > 1_000_000 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);
  return (
    <div className="attachments no-print">
      <div className="row" style={{ alignItems: 'center' }}>
        <strong className="grow">📎 {title}{rows.length ? ` (${rows.length})` : ''}</strong>
        <label className="btn ghost shrink" style={{ cursor: 'pointer' }}>
          {busy ? 'Subiendo…' : 'Adjuntar foto o PDF'}
          <input ref={input} type="file" multiple hidden accept="image/*,application/pdf,.xml,.xlsx,.docx,.csv,.zip" onChange={(e) => upload(e.target.files)} disabled={busy} />
        </label>
      </div>
      {error && <div className="alert bad">{error}</div>}
      {rows.map((r) => (
        <div key={r.id} className="check-row">
          <a className="grow" href={`/api/adjuntos?ver=${r.id}`} target="_blank" rel="noopener noreferrer">{r.name}</a>
          <span className="muted small shrink">{kb(r.size)}{r.by ? ` · ${r.by}` : ''}</span>
          <button type="button" className="ghost shrink" aria-label={`Borrar ${r.name}`} onClick={() => del(r)}>✕</button>
        </div>
      ))}
      {!rows.length && <p className="muted small" style={{ margin: '4px 0 0' }}>Guarda aquí la foto de la factura del proveedor, el recibo o el comprobante de pago. Tu contador lo verá junto al documento.</p>}
    </div>
  );
}
