import { access } from '@/lib/access';
import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase';
import { serverError } from '@/lib/http';
import type { Account } from '@/lib/types';

export const runtime = 'nodejs';

/** GET /api/accounts → 계정과목 > 세부계정 2단 목록 (seed로 채움) */
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    const { data, error } = await supabaseAdmin().from('accounts').select('code,name,parent_code').order('code');
    if (error) throw error;
    const tops: Account[] = (data ?? [])
      .filter((a) => !a.parent_code)
      .map((a) => ({ code: a.code, name: a.name, children: [] }));
    const byCode = new Map(tops.map((t) => [t.code, t]));
    for (const a of data ?? []) if (a.parent_code) byCode.get(a.parent_code)?.children.push({ code: a.code, name: a.name });
    return NextResponse.json(tops);
  } catch (e) {
    return serverError(e);
  }
}
