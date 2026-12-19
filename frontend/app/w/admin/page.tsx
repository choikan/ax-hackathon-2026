'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReceiptRow } from '@/lib/types';
import { confirmReceipts, fetchReceipts, sampledIds, timeStats } from '../_lib/data';
import { bucketOf, maskName, ruleChecks, won, type Bucket } from '../_lib/format';
import { Badge, LoadError } from '../_ui/parts';
import { StatusBar, type Part } from '../_ui/StatusBar';

// "예외만 보는 영수증": 불일치 탭이 먼저 열리고, 정상 건은 사람이 한 번에 검증 확인한다 (자동 승인 아님)
const TABS: { key: Bucket; label: string }[] = [
  { key: 'mismatch', label: '불일치' },
  { key: 'warn', label: '확인 필요' },
  { key: 'match', label: '정상' },
  { key: 'confirmed', label: '검증 완료' },
];

const TONE: Record<Bucket, Part<Bucket>['tone']> = { mismatch: 'danger', warn: 'warning', match: 'success', confirmed: 'neutral' };

/** 목록에서 바로 보는 판정 근거: 규칙 검산 통과 수 (+ 정상이면 전표와 금액·날짜 일치) */
function basisOf(r: ReceiptRow) {
  const rules = ruleChecks(r.fields);
  const pass = rules.filter((x) => x.ok === true).length;
  const head = r.verifyStatus === 'match' || r.verifyStatus === 'confirmed' ? '전표 일치 · ' : '';
  return { text: `${head}검산 ${pass}/${rules.length}`, ok: pass === rules.length };
}

const AI_TEXT: Record<ReceiptRow['aiStatus'], string> = { done: '판독 완료', pending: '판독 중', failed: '판독 실패, 직접 입력' };

function AdminInbox() {
  const router = useRouter();
  const sp = useSearchParams();
  const [rows, setRows] = useState<ReceiptRow[] | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Bucket>((sp.get('tab') as Bucket) || 'mismatch');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [sampled, setSampled] = useState<string[]>([]);
  const [stats, setStats] = useState({ count: 0, avg: 0 });

  const load = useCallback(() => {
    setError('');
    fetchReceipts()
      .then((list) => {
        setRows(list);
        setPicked(new Set(list.filter((r) => r.verifyStatus === 'match').map((r) => r.id)));
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  useEffect(() => { setSampled(sampledIds()); setStats(timeStats()); }, []);

  const count = useMemo(() => {
    const c: Record<Bucket, number> = { mismatch: 0, warn: 0, match: 0, confirmed: 0 };
    for (const r of rows ?? []) c[bucketOf(r.verifyStatus)]++;
    return c;
  }, [rows]);
  const shown = (rows ?? []).filter((r) => bucketOf(r.verifyStatus) === tab);

  function selectTab(k: Bucket) {
    setTab(k);
    setNotice('');
    router.replace(`/w/admin?tab=${k}`, { scroll: false });
  }

  async function bulkConfirm() {
    const ids = shown.filter((r) => picked.has(r.id)).map((r) => r.id);
    if (!ids.length) return;
    setBusy(true);
    try {
      // 감사 기록에 표본을 몇 건 열어 본 뒤 일괄 확인했는지 남긴다
      await confirmReceipts(ids, `admin · 표본 ${sampled.length}건 확인 후 일괄`);
      setNotice(`${ids.length}건을 검증 확인했어요.`);
      load();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const allPicked = shown.length > 0 && shown.every((r) => picked.has(r.id));
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(shown.map((r) => r.id)));
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickedCount = shown.filter((r) => picked.has(r.id)).length;
  const needSample = tab === 'match' && sampled.length === 0;
  const remaining = rows ? count.mismatch + count.warn + count.match : 0;
  function openSample() {
    const pool = shown.length ? shown : [];
    if (!pool.length) return;
    const r = pool[Math.floor(Math.random() * pool.length)];
    router.push(`/w/admin/${r.id}?tab=match&sample=1`);
  }

  return (
    <div className="ax-stack">
      <div className="ax-page-head">
        <h1 className="ax-h1 ax-grow">관리자 검토함</h1>
        {rows && (
          <span className="ax-muted ax-num">
            검토 대기 <strong className="ax-strong">{remaining}건</strong>{stats.count ? ` · 이번 검토 ${stats.count}건 처리, 건당 평균 ${stats.avg}초` : ''}
          </span>
        )}
      </div>
      {error && <LoadError message={error} onRetry={load} />}
      <section className="ax-panel">
        <StatusBar
          title="전체"
          total={rows ? rows.length : null}
          active={tab}
          onPick={selectTab}
          parts={TABS.map((t) => ({ ...t, count: count[t.key], tone: TONE[t.key] }))}
        />
        <div className="ax-section-head ax-inbox-tools">
          <h2 className="ax-h2 ax-grow">{TABS.find((t) => t.key === tab)?.label} 내역</h2>
          {notice && <span role="status" className="ax-muted">{notice}</span>}
          {tab === 'match' && shown.length > 0 && (
            <>
              <button className="ax-btn ax-btn-secondary" onClick={openSample}>{sampled.length ? `표본 더 보기 (${sampled.length}건 봄)` : '무작위 표본 1건 열기'}</button>
              <button className="ax-btn ax-btn-primary" onClick={bulkConfirm} disabled={busy || !pickedCount || needSample} title={needSample ? '정상 건 하나를 직접 열어 본 뒤 일괄 확인할 수 있어요' : undefined}>
                {busy ? '처리 중' : `검증 확인 ${pickedCount}건`}
              </button>
            </>
          )}
        </div>
        {tab === 'match' && shown.length > 0 && (
          <div className={`ax-alert ${needSample ? 'ax-alert-warning' : 'ax-alert-info'}`} style={{ marginBottom: 12 }}>
            {needSample ? '표본 1건을 열어 본 뒤 일괄 확인할 수 있어요' : `표본 ${sampled.length}건 확인함`}
          </div>
        )}
        <div className="ax-table-wrap">
          <table className="ax-table ax-entries" aria-label="검토 내역">
            <thead>
              <tr>
                {tab === 'match' && <th className="ax-select-all"><label><input type="checkbox" className="ax-check" checked={allPicked} onChange={toggleAll} aria-label="전체 선택" /><span>전체 선택</span></label></th>}
                <th>거래처</th><th>상태</th><th>결제일</th><th className="r">총 결제금액</th><th className="r">비용처리 금액</th><th>검산 근거</th><th>AI 판독</th><th>제출자</th><th>지역</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className={`is-link${picked.has(r.id) && tab === 'match' ? ' is-selected' : ''}`} onClick={() => router.push(`/w/admin/${r.id}?tab=${tab}`)}>
                  {tab === 'match' && (
                    <td className="ax-select-one" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="ax-check" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`${r.fields.vendor ?? "영수증"} 선택`} />
                    </td>
                  )}
                  <td className="ax-vendor">
                    <Link className="ax-row-link" prefetch={false} href={`/w/admin/${r.id}?tab=${tab}`} onClick={(e) => e.stopPropagation()}>
                      {r.fields.vendor ?? '거래처 없음'}
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
                    </Link>
                  </td>
                  <td className="ax-state"><Badge status={r.verifyStatus} /></td>
                  <td data-label="결제일" className="ax-num">{r.fields.paidAt ?? '-'}</td>
                  <td data-label="총 결제금액" className="r">{won(r.fields.total)}</td>
                  <td data-label="비용처리 금액" className="r ax-strong">{won(r.expenseAmount)}</td>
                  <td data-label="검산 근거" className={basisOf(r).ok ? undefined : 'ax-text-warning'}>{basisOf(r).text}</td>
                  <td data-label="AI 판독">{AI_TEXT[r.aiStatus] ?? '-'}</td>
                  <td data-label="제출자">{maskName(r.employeeId)}</td>
                  <td data-label="지역">{r.regionCity ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && !shown.length && <div className="ax-empty">{tab === 'mismatch' ? '불일치 영수증이 없습니다' : '해당 영수증이 없습니다'}</div>}
          {!rows && !error && <div className="ax-empty">불러오는 중</div>}
        </div>
      </section>
    </div>
  );
}

export default function AdminPage() {
  return (
    <Suspense>
      <AdminInbox />
    </Suspense>
  );
}
