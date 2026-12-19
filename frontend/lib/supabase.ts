import 'server-only';
import { databaseConfig, dataMode } from './access';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// 서버 전용. service role(secret) 키는 브라우저로 절대 보내지 않는다.
let client: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient {
  if (client) return client;
  const { url, key } = databaseConfig();
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

export const BUCKET = 'receipts';

export async function signedUrl(path: string | null, seconds = 600): Promise<string | null> {
  // 공개 데모는 사진 URL을 절대 발급하지 않는다.
  if (dataMode() !== 'private' || !path) return null;
  const { data } = await supabaseAdmin().storage.from(BUCKET).createSignedUrl(path, seconds);
  return data?.signedUrl ?? null;
}
