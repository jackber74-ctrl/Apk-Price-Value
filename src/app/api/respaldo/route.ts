import { NextResponse } from 'next/server';
import { jsonError, requireUser } from '@/lib/auth';
import { BackupError, backupSummary, createBackup, readBackup, restoreBackup } from '@/lib/backup';

/** Descarga la copia de seguridad completa de la cuenta (.apvbak = JSON comprimido y firmado). */
export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  try {
    const { bytes } = await createBackup(uid);
    const date = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
    return new NextResponse(bytes as BodyInit, {
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="respaldo-apk-price-value-${date}.apvbak"`, 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    if (e instanceof BackupError) return jsonError(e.message, 500);
    throw e;
  }
}

/**
 * Restaura una copia. El cuerpo es el archivo tal cual.
 * Sin ?confirmar=RESTAURAR solo revisa la copia y responde qué trae; con él reemplaza todos los datos de la cuenta.
 */
export async function POST(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) return jsonError('Elige el archivo de la copia.');
  try {
    const b = readBackup(uid, bytes);
    if (new URL(req.url).searchParams.get('confirmar') !== 'RESTAURAR') return NextResponse.json({ ok: true, ...backupSummary(b) });
    return NextResponse.json({ ok: true, restored: await restoreBackup(uid, b), ...backupSummary(b) });
  } catch (e) {
    if (e instanceof BackupError) return jsonError(e.message);
    throw e;
  }
}
