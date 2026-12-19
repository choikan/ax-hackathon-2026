import { denyUnlessAdmin } from '@/lib/guard';
import { confirmIds } from '../confirm';

export const runtime = 'nodejs';

/** POST /api/confirm/:id  body: { actor?: string } → 한 건 검증 확인 (스펙 2절 경로) */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = denyUnlessAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  const body = (await req.json().catch(() => null)) as { actor?: string } | null;
  return confirmIds([id], body?.actor);
}
