// Soportes adjuntos a documentos (compras, facturas, comprobantes, nómina, documento soporte).
import { query } from './db';

export const DOC_TYPES = ['factura', 'compra', 'comprobante', 'cotizacion', 'nomina', 'soporte', 'banco'] as const;
export type DocType = (typeof DOC_TYPES)[number];
export const MAX_BYTES = 4 * 1024 * 1024;
export const MAX_PER_USER = 500 * 1024 * 1024;
const MIMES = /^(image\/(png|jpe?g|webp|heic|heif)|application\/pdf|text\/(xml|csv|plain)|application\/xml|application\/zip|application\/vnd\.openxmlformats-officedocument\.(spreadsheetml\.sheet|wordprocessingml\.document))$/;

export class AttachmentError extends Error {}

export function checkUpload(mime: string, size: number, type: string) {
  if (!DOC_TYPES.includes(type as DocType)) return 'Tipo de documento no válido.';
  if (!size) return 'El archivo está vacío.';
  if (size > MAX_BYTES) return 'El archivo pesa más de 4 MB. Toma la foto con menos resolución o comprime el PDF.';
  if (!MIMES.test(mime)) return 'Solo se aceptan fotos (JPG, PNG, WebP, HEIC), PDF, XML, Excel, Word, CSV o ZIP.';
  return null;
}

export async function listAttachments(uid: number, type: string, docId: number) {
  return query<{ id: number; name: string; mime: string; size: number; created_at: string; by: string | null }>(
    `SELECT a.id, a.name, a.mime, a.size, a.created_at, u.name AS by FROM attachments a LEFT JOIN users u ON u.id = a.uploaded_by
     WHERE a.user_id = $1 AND a.doc_type = $2 AND a.doc_id = $3 ORDER BY a.id`, [uid, type, docId]);
}

export async function addAttachment(uid: number, by: number, type: string, docId: number, name: string, mime: string, data: Buffer) {
  const problem = checkUpload(mime, data.length, type);
  if (problem) throw new AttachmentError(problem);
  if (!(docId > 0)) throw new AttachmentError('Falta el documento.');
  const [{ used }] = await query<{ used: number }>('SELECT COALESCE(SUM(size), 0)::float AS used FROM attachments WHERE user_id = $1', [uid]);
  if (used + data.length > MAX_PER_USER) throw new AttachmentError('Llegaste al límite de 500 MB de soportes. Descarga y borra los de años cerrados.');
  const [row] = await query<{ id: number }>(
    'INSERT INTO attachments (user_id, doc_type, doc_id, name, mime, size, data, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id',
    [uid, type, docId, name.replace(/[\\/]/g, '_').slice(0, 160) || 'soporte', mime, data.length, data, by]);
  return row.id;
}

export async function getAttachment(uid: number, id: number) {
  const [row] = await query<{ name: string; mime: string; data: Buffer }>('SELECT name, mime, data FROM attachments WHERE id = $1 AND user_id = $2', [id, uid]);
  return row ?? null;
}

export async function deleteAttachment(uid: number, id: number) {
  await query('DELETE FROM attachments WHERE id = $1 AND user_id = $2', [id, uid]);
}

/** Cuántos soportes tiene cada documento de un tipo (para mostrar 📎 en las listas). */
export async function attachmentCounts(uid: number, type: string) {
  const rows = await query<{ doc_id: number; n: number }>('SELECT doc_id, COUNT(*)::int AS n FROM attachments WHERE user_id = $1 AND doc_type = $2 GROUP BY 1', [uid, type]);
  return Object.fromEntries(rows.map((r) => [r.doc_id, r.n])) as Record<number, number>;
}
