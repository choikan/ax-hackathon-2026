import { denyUnlessAdmin } from '@/lib/guard';
import { confirmIds } from './confirm';

export const runtime = 'nodejs';

/** POST /api/confirm  body: { ids: string[], actor?: string } → 여러 건 한 번에 검증 확인 (정상 건 일괄 확인) */
export async function POST(req: Request) {
  const denied = denyUnlessAdmin(req);
  if (denied) return denied;
  const body = (await req.json().catch(() => null)) as { ids?: unknown; actor?: string } | null;
  return confirmIds(body?.ids, body?.actor);
}
