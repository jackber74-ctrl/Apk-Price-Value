import { NextResponse } from 'next/server';
import { accUser } from '@/lib/acc/api';
import { ensureSetup } from '@/lib/acc/server';
import { linkInventory } from '@/lib/links';

/** Trae al inventario los productos e insumos de la calculadora (sin duplicar). */
export async function POST() {
  const uid = await accUser();
  if (uid instanceof NextResponse) return uid;
  await ensureSetup(uid);
  return NextResponse.json(await linkInventory(uid));
}
