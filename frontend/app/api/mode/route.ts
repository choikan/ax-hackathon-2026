import { access } from '@/lib/access';
import { NextResponse } from 'next/server';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  return NextResponse.json({ mode: a.mode }, { headers: { 'Cache-Control':'no-store' } });
}
