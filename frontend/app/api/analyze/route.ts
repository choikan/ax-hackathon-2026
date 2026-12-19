import { NextResponse } from 'next/server';
import { analyzeStored, PhotoError } from '@/lib/analyze';
import { fail, serverError } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/analyze  { path } 또는 { imagePath }   (path = POST /api/upload 응답의 path)
 * → AnalyzeResponse. AI가 못 읽어도 200 + ok=false 라서 화면은 빈 폼으로 계속 진행하면 된다.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const path = body?.path ?? body?.imagePath; // 모바일(app/m)은 imagePath로 보낸다
    return NextResponse.json(await analyzeStored(path));
  } catch (e) {
    if (e instanceof PhotoError) return fail(e.message, e.status);
    return serverError(e);
  }
}
