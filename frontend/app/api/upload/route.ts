import { createHash } from 'crypto';
import { NextResponse } from 'next/server';
import { rateLimit } from '@/lib/guard';
import { BUCKET, signedUrl, supabaseAdmin } from '@/lib/supabase';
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
  const limited = rateLimit(req, 'upload', 30);
  if (limited) return limited;
  try {
    const form = await req.formData().catch(() => null);
    const file = form?.get('file');
    if (!(file instanceof File)) return fail('영수증 사진을 선택해 주세요.');
    if (file.size === 0) return fail('빈 파일이에요. 다시 촬영해 주세요.');
    if (file.size > MAX_BYTES) return fail('사진이 너무 커요(10MB 초과). 다시 촬영해 주세요.');
    const ext = EXT[file.type];
    if (!ext) return fail('사진 파일(JPG, PNG, WEBP, HEIC)만 올릴 수 있어요.');

    const buf = Buffer.from(await file.arrayBuffer());
    const hash = createHash('sha256').update(buf).digest('hex');
    const db = supabaseAdmin();

    const { data: existing, error: dupErr } = await db
      .from('receipts')
      .select('id')
      .eq('image_hash', hash)
      .maybeSingle();
    if (dupErr) throw dupErr;

    const full = form?.get('fullReceipt') === '1';
    const path = `${full ? 'private-receipts/' : ''}${new Date().toISOString().slice(0, 7)}/${hash}.${ext}`;
    if (!existing) {
      const { error } = await db.storage.from(BUCKET).upload(path, buf, { contentType: file.type, upsert: true });
      if (error) throw error;
    }
    return NextResponse.json({
      path,
      hash,
      url: existing || full ? null : await signedUrl(path),
      duplicate: Boolean(existing),
      existingReceiptId: existing?.id ?? null,
    });
  } catch (e) {
    return serverError(e);
  }
}
