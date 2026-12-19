import { access, employeeScope } from '@/lib/access';
import { hashOf, isImage, proofPath } from '@/lib/proof';
import { NextResponse } from 'next/server';
import { BUCKET, supabaseAdmin } from '@/lib/supabase';
import { fail, serverError } from '@/lib/http';

export const runtime = 'nodejs';

const MAX_BYTES = 10 * 1024 * 1024;
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

/**
 * POST /api/upload  (multipart/form-data, 필드명 file)
 * → { path, hash, url, duplicate, existingReceiptId }
 * 같은 사진(SHA-256 동일)이 이미 등록돼 있으면 duplicate=true 와 기존 영수증 id를 준다.
 */
export async function POST(req: Request) {
  const a = await access(req);
  if (a instanceof Response) return a;
  try {
    // 공개 환경에는 원본 바이트 자체가 전송되지 않아야 한다.
    if (a.mode === 'demo') {
      if (!req.headers.get('content-type')?.startsWith('application/json')) return fail('공개 체험에서는 사진을 전송하지 않아요.', 403);
      const input = await req.json().catch(() => null);
      const hash = input?.hash;
      if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) return fail('사진 확인값이 올바르지 않아요.');
      const db = supabaseAdmin();
      const {data, error} = await db.from('receipts').select('id').eq('image_hash', hash).maybeSingle();
      if (error) throw error;
      return NextResponse.json({path: proofPath(a, hash, 'jpg'), hash, url: null, duplicate: Boolean(data), existingReceiptId: data?.id ?? null});
    }
    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return fail('영수증 사진을 선택해 주세요.');
    if (file.size === 0) return fail('빈 파일이에요. 다시 촬영해 주세요.');
    if (file.size > MAX_BYTES) return fail('사진이 너무 커요(10MB 초과). 다시 촬영해 주세요.');
    const ext = EXT[file.type];
    if (!ext) return fail('사진 파일(JPG, PNG, WEBP, HEIC)만 올릴 수 있어요.');

    const buf = Buffer.from(await file.arrayBuffer());
    if (!isImage(buf, ext)) return fail('사진 파일 형식이 올바르지 않아요.');
    const hash = hashOf(buf);
    const db = supabaseAdmin();

    const { data: existing, error: dupErr } = await db
      .from('receipts')
      .select('id,employee_id')
      .eq('image_hash', hash)
      .maybeSingle();
    if (dupErr) throw dupErr;

    if (existing && employeeScope(a) && existing.employee_id !== employeeScope(a)) return fail('이미 처리된 영수증이에요.', 409);
    const path = proofPath(a, hash, ext);
    // 공개 체험에서는 해시만 계산하고 사진 바이트는 저장하지 않는다.
    if (!existing) {
      const { error } = await db.storage.from(BUCKET).upload(path, buf, { contentType: file.type, upsert: false });
      if (error && !String(error.message).includes('already exists')) throw error;
    }
    return NextResponse.json({
      path,
      hash,
      url: null,
      duplicate: Boolean(existing),
      existingReceiptId: existing?.id ?? null,
    });
  } catch (e) {
    return serverError(e);
  }
}
