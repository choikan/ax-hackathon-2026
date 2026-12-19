import { access, approvedScan } from '@/lib/access';
import { sensitive } from '@/app/m/privacy';
import { NextResponse } from 'next/server';
import { AiError, aiInfo, visionJson } from '@/lib/ai';
import { fail, serverError } from '@/lib/http';
import { isReadable, normalizeAi } from '@/lib/parse-ai';
import { RECEIPT_PROMPT, RECEIPT_SCHEMA } from '@/lib/receipt-prompt';
import { regionOf } from '@/lib/region';
import { checkRules, expenseAmount } from '@/lib/rules';
import type { AiResult, AnalyzeResponse } from '@/lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

function failed(message: string, reason?: string): AnalyzeResponse {
  return { ok: false, message, reason, fields: {}, confidence: {}, expenseAmount: null, regionCity: null, checks: [], aiRaw: null };
}

function fullScanEnabled() {
  return approvedScan() && !!aiInfo().provider;
}
export async function GET(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  return NextResponse.json({fullScan:fullScanEnabled()}, {headers:{'Cache-Control':'no-store'}});
}

// 촬영 이미지는 저장 전 한 번만 분석한다. 기존 업로드 경로를 사용하는 요청도 지원한다.
export async function POST(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    // 기존 경로 분석은 사용자가 지정한 저장 경로에 접근할 수 있어 제거한다.
    if (a.mode !== 'private' || !fullScanEnabled()) return fail('승인된 사내 사진 분석만 허용합니다.', 403);
    if (!req.headers.get('content-type')?.startsWith('multipart/form-data')) return fail('기기 내 스캔 또는 직접 입력을 이용하세요.');
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File) || file.type !== 'image/jpeg' || file.size === 0 || file.size > 4 * 1024 * 1024)
      return fail('분석 사진을 확인해 주세요.');
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) return fail('JPEG 사진만 지원합니다.');
    const mimeType = 'image/jpeg';
    const imageBase64 = bytes.toString('base64');

    // 응답 형식이 깨지면 1회만 재시도. 배포 환경의 60초 제한 안에 두 번 다 끝나야 한다.
    const timeoutMs = 35_000;
    let regionCity: string | null = null;

    let reason = '영수증에서 금액과 상호를 찾지 못함';
    let result: AiResult | null = null;
    for (let i = 0; i < 1 && !result; i++) {
      try {
        const raw = await visionJson({ prompt: RECEIPT_PROMPT, schema: RECEIPT_SCHEMA, imageBase64, mimeType, timeoutMs });
        result = normalizeAi(raw);
        regionCity = regionOf(result.fields.address);
        {
          const f = result.fields;
          delete f.items;
          delete f.address;
          delete f.currency;
          if (f.vendor && sensitive(f.vendor)) delete f.vendor;
          if (f.approvalNo && (sensitive(f.approvalNo) || !/^[a-zA-Z0-9-]{1,11}$/.test(f.approvalNo))) delete f.approvalNo;
        }
      } catch (e) {
        reason = e instanceof AiError ? e.message : 'AI 응답 시간 초과 또는 형식 오류';

        if (e instanceof AiError && e.message.includes('키가')) break; // 설정 문제는 다시 해도 같다
      }
    }
    if (!result || !isReadable(result)) return NextResponse.json(failed('영수증을 읽지 못했어요. 직접 입력해 주세요.', reason));

    const res: AnalyzeResponse = {
      ok: true,
      ...result,
      expenseAmount: expenseAmount(result.fields),
      regionCity,
      checks: checkRules(result.fields),
      aiRaw: null,
    };
    return NextResponse.json(res);
  } catch (e) {
    return serverError(e);
  }
}
