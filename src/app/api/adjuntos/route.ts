import { NextResponse } from 'next/server';
import { currentUserId, jsonError, requireUser } from '@/lib/auth';
import { requireFeature } from '@/lib/plan-server';
import { AttachmentError, addAttachment, deleteAttachment, getAttachment, listAttachments } from '@/lib/attachments';

/** ?tipo=compra&id=5 lista los soportes; ?ver=ID descarga uno. */
export async function GET(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const sp = new URL(req.url).searchParams;
  const ver = Number(sp.get('ver'));
  if (ver) {
    const a = await getAttachment(uid, ver);
    if (!a) return jsonError('No existe ese soporte.', 404);
    const inline = /^(image\/|application\/pdf)/.test(a.mime);
    return new NextResponse(new Uint8Array(a.data), {
      headers: {
        'content-type': a.mime,
        'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
        'cache-control': 'private, max-age=3600',
      },
    });
  }
  return NextResponse.json({ rows: await listAttachments(uid, String(sp.get('tipo')), Number(sp.get('id'))) });
}

/** multipart: archivo, tipo, id. */
export async function POST(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const denied = await requireFeature(uid, 'save');
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  const file = form?.get('archivo');
  if (!form || !(file instanceof File)) return jsonError('Elige un archivo.');
  try {
    const id = await addAttachment(uid, (await currentUserId()) ?? uid, String(form.get('tipo')), Number(form.get('id')), file.name, file.type, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) {
    if (e instanceof AttachmentError) return jsonError(e.message);
    throw e;
  }
}

export async function DELETE(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  await deleteAttachment(uid, Number(new URL(req.url).searchParams.get('id')));
  return NextResponse.json({ ok: true });
}
