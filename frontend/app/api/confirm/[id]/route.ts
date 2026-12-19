import { access } from '@/lib/access';
import { confirmIds } from '../confirm';

export const runtime = 'nodejs';

/** POST /api/confirm/:id  body: { actor?: string } → 한 건 검증 확인 (스펙 2절 경로) */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await access(req, true);
  if (a instanceof Response) return a;
  const { id } = await params;
  return confirmIds([id], a.actor);
}
