import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { DEFAULT_SETTINGS, type Settings } from '@/lib/pricing';
import { normalizeSettings } from '@/lib/settings-server';

const KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[];
const normalize = normalizeSettings;

export async function GET() {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const [row] = await query('SELECT * FROM settings WHERE user_id = $1', [uid]);
  return NextResponse.json({ settings: normalize(row) });
}

export async function PUT(req: Request) {
  const uid = await requireUser();
  if (uid instanceof NextResponse) return uid;
  const s = normalize(await req.json().catch(() => ({})));
  if (s.fixed_method !== 'unidad' && s.fixed_method !== 'minuto') s.fixed_method = 'unidad';
  const cols = KEYS.join(', ');
  const vals = KEYS.map((_, i) => `$${i + 2}`).join(', ');
  const updates = KEYS.map((k) => `${k} = EXCLUDED.${k}`).join(', ');
  await query(
    `INSERT INTO settings (user_id, ${cols}) VALUES ($1, ${vals}) ON CONFLICT (user_id) DO UPDATE SET ${updates}`,
    [uid, ...KEYS.map((k) => s[k])],
  );
  return NextResponse.json({ settings: s });
}
