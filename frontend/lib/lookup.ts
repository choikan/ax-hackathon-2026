import 'server-only';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * 제공 API 프록시 공통 처리.
 * - 환경변수 URL이 있으면 그 API를 부르고(?q=검색어), 응답 배열을 우리 형식으로 바꾼다.
 * - URL이 없거나 실패하면 데모용 임시 목록을 주되 mock=true 로 표시한다(화면에 "임시 데이터" 표시 권장).
 * 상세 명세가 오면 pick() 부분만 고치면 된다.
 */
export async function proxyList<T>(opts: {
  url: string | undefined;
  q: string;
  pick: (x: any) => T | null;
  mock: T[];
  match: (x: T, q: string) => boolean;
}): Promise<{ items: T[]; mock: boolean; error?: string }> {
  const { url, q, pick, mock, match } = opts;
  const local = () => mock.filter((x) => !q || match(x, q)).slice(0, 30);
  if (!url) return { items: local(), mock: true };
  try {
    const u = new URL(url);
    if (q) u.searchParams.set('q', q);
    const res = await fetch(u, { headers: { accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const arr: any[] = Array.isArray(json) ? json : (json.items ?? json.data ?? json.results ?? json.list ?? []);
    const items = arr.map(pick).filter(Boolean) as T[];
    return { items: q ? items.filter((x) => match(x, q)).slice(0, 30) : items.slice(0, 30), mock: false };
  } catch (e) {
    console.error('lookup failed', url, e);
    return { items: local(), mock: true, error: '제공 API에 연결하지 못해 임시 목록을 보여 줘요.' };
  }
}
