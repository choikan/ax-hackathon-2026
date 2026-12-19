import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// 서버 전용. service role(secret) 키는 브라우저로 절대 보내지 않는다.
let client: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error('서버 설정 오류: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 환경변수를 확인해 주세요.');
  }
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

export const BUCKET = 'receipts';

export async function signedUrl(path: string | null, seconds = 600): Promise<string | null> {
  if (!path) return null;
  const { data } = await supabaseAdmin().storage.from(BUCKET).createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}
