'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { pointCalc } from '@/lib/domestic';
import type { FieldCheck, ReceiptRow, VerifyResult } from '@/lib/types';
import { analyzeReceipt, confirmReceipts, fetchNames, fetchReceipt, fetchReceipts, fetchVerify, markSampled, recordSeconds, type Names } from '../../_lib/data';
import { bizNoText, bucketOf, maskName, ruleChecks, won, type Bucket } from '../../_lib/format';
import { Badge, ImageModal, LoadError } from '../../_ui/parts';

const MONEY = new Set(['total', 'taxableSupply', 'taxFree', 'vat', 'expenseAmount', 'deposit', 'pointsUsed', 'cardPaid', 'couponDiscount']);
function show(field: string, v: string | number | undefined | null) {
  if (v === undefined || v === null || v === '') return '-';
  if (MONEY.has(field)) return typeof v === 'number' ? won(v) : won(Number(String(v).replace(/[^0-9.-]/g, '')));
  if (field === 'bizNo') return bizNoText(String(v));
  return String(v);
}

/** C의 검증 결과가 아직 없을 때: 사원 입력 값만으로 표를 채운다 (AI·전표 칸은 비움) */
function fallbackChecks(r: ReceiptRow): FieldCheck[] {
  const f = r.fields;
  const rows: [FieldCheck['field'], string, string | number | undefined][] = [
    ['bizNo', '사업자번호', f.bizNo], ['paidAt', '결제일자', f.paidAt], ['total', '총 결제금액', f.total],
    ['taxableSupply', '과세 공급가액', f.taxableSupply], ['vat', '부가세', f.vat], ['taxFree', '면세 금액', f.taxFree],
  ];
  return rows.map(([field, label, receipt]) => ({ field, label, receipt, status: 'ok' }));
}

function Detail() {
  const { id } = useParams<{ id: string }>();
  const sp = useSearchParams();
  const router = useRouter();
  const tab = (sp.get('tab') as Bucket) || undefined;
  const [r, setR] = useState<ReceiptRow | null>(null);
  const [v, setV] = useState<VerifyResult | null | undefined>(undefined);
  const [names, setNames] = useState<Names>({ account: {}, project: {} });
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const opened = useRef(Date.now());
  const act = useRef<() => void>(() => {});
  const hasImg = useRef(false);
  const [reading, setReading] = useState(false);
  const [readMsg, setReadMsg] = useState('');

  async function readWithAi() {
    if (!r) return;
    setReading(true);
    setReadMsg('');
    try {
      const res = await analyzeReceipt(r.id);
      if (!res.ok) setReadMsg((res.message ?? '영수증을 읽지 못했어요.') + (res.reason ? ` (${res.reason})` : ''));
      else load();
    } catch (e) {
      setReadMsg((e as Error).message || 'AI를 부르지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    } finally {
      setReading(false);
    }
  }

  const load = useCallback(() => {
    setError('');
    setR(null);
    setV(undefined);
    fetchReceipt(id)
      .then((row) => {
        setR(row);
        opened.current = Date.now();
        if (row.verifyStatus === 'match') markSampled(row.id); // 정상 건을 사람이 직접 열어 봄 → 일괄 확인 전 표본으로 인정
        return fetchVerify(row).then(setV);
      })
      .catch((e) => setError(e.message));
    fetchNames().then(setNames);
  }, [id]);
  useEffect(load, [load]);

  async function confirmAndNext() {
    if (!r) return;
    setBusy(true);
    try {
      await confirmReceipts([r.id], sp.get('sample') ? 'admin · 표본 확인' : 'admin');
      recordSeconds((Date.now() - opened.current) / 1000);
      // 다음 건: 같은 탭에서 아직 안 본 것 → 없으면 불일치·확인 필요 → 없으면 검토함
      const list = await fetchReceipts();
      const open = list.filter((x) => x.id !== r.id && x.verifyStatus !== 'confirmed');
      const same = open.filter((x) => bucketOf(x.verifyStatus) === (tab ?? bucketOf(r.verifyStatus)));
      const next = same[0] ?? open.find((x) => x.verifyStatus === 'mismatch') ?? open.find((x) => bucketOf(x.verifyStatus) === 'warn');
      router.push(next ? `/w/admin/${next.id}?tab=${bucketOf(next.verifyStatus)}` : `/w/admin?tab=${tab ?? 'mismatch'}`);
    } catch (e) {
      alert((e as Error).message);
      setBusy(false);
    }
  }

  hasImg.current = !!r?.imageUrl;
  act.current = () => { if (r && r.verifyStatus !== 'confirmed' && !busy) void confirmAndNext(); };
  // 키보드 처리: Enter 검증 확인 후 다음 건, Z 사진 확대, Esc 검토함으로 (입력칸에 있을 땐 무시)
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || (t && /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(t.tagName))) return;
      if (zoom) return; // 확대 창이 열려 있으면 Esc는 창이 처리
      if (e.key === 'Enter') { e.preventDefault(); act.current(); }
      else if ((e.key === 'z' || e.key === 'Z') && hasImg.current) setZoom(true);
      else if (e.key === 'Escape') router.push(`/w/admin?tab=${tab ?? 'mismatch'}`);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [zoom, router, tab]);

  if (error) return <div className="ax-stack"><Link href="/w/admin" className="ax-btn ax-btn-secondary" style={{ alignSelf: 'flex-start' }}>검토함으로</Link><LoadError message={error} onRetry={load} /></div>;
  if (!r) return <div className="ax-empty">불러오는 중</div>;

  const checks = v?.checks?.length ? v.checks : fallbackChecks(r);
  const noVoucher = !!v && v.checks.every((c) => c.voucher === undefined || c.voucher === null || c.voucher === '');
  const rules = ruleChecks(r.fields);
  const bad = checks.filter((c) => c.status !== 'ok').length;
  // 다른 항목만 먼저 보여 주고 일치 항목은 접는다 (모두 일치면 전부 보여 줌)
  const visible = showAll || bad === 0 ? checks : checks.filter((c) => c.status !== 'ok');
  const f = r.fields;

  return (
    <div className="ax-stack">
      <div className="ax-page-head">
        <Link href={`/w/admin?tab=${tab ?? bucketOf(r.verifyStatus)}`} className="ax-btn ax-btn-secondary">검토함으로</Link>
        <h1 className="ax-h1">{f.vendor ?? '거래처 없음'}</h1>
        <Badge status={r.verifyStatus} />
        <span className="ax-grow" />
        {r.verifyStatus === 'confirmed' ? (
          <span className="ax-muted">검증 확인된 영수증이에요</span>
        ) : (
          <>
            <span className="ax-muted ax-hint ax-kbd-hint"><kbd>Enter</kbd> 확인 {r.imageUrl && <><kbd>Z</kbd> 확대 </>}<kbd>Esc</kbd> 목록</span>
            <button className="ax-btn ax-btn-primary" onClick={confirmAndNext} disabled={busy}>{busy ? '처리 중' : '검증 확인 후 다음 건'}</button>
          </>
        )}
      </div>

      <div className="ax-detail">
        <section className="ax-panel">
          <div className="ax-section-head"><h2 className="ax-h2">제출 영수증</h2></div>
          {r.imageUrl ? (
            <button className="ax-zoom" aria-label="영수증 원본 확대" onClick={() => setZoom(true)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.imageUrl} alt="영수증 사진" className="ax-thumb" />
            </button>
          ) : (
            <div className="ax-thumb ax-thumb-empty">{r.imagePath?.startsWith("private-receipts/") ? "원본 영수증은 비공개 보관 중입니다" : "사진 없음"}</div>
          )}
          <dl className="ax-kv">
            <dt>제출자</dt><dd>{maskName(r.employeeId)}</dd>
            <dt>지역</dt><dd>{r.regionCity ?? '-'}</dd>
            <dt>계정과목</dt><dd>{[r.accountCode && (names.account[r.accountCode] ?? r.accountCode), r.subAccountCode && (names.account[r.subAccountCode] ?? r.subAccountCode)].filter(Boolean).join(' > ') || '-'}</dd>
            <dt>프로젝트</dt><dd>{r.projectId ? names.project[r.projectId] ?? r.projectId : '-'}</dd>
            <dt>동반 인원</dt><dd>{r.companionCount ? `${r.companionCount}명 (${r.companions.map((c) => ('externalName' in c ? maskName(c.externalName) : maskName(c.employeeName))).join(', ')})` : '없음'}</dd>
            {!!r.fields.pointsUsed && (() => {
              const c = pointCalc(r.fields);
              return <><dt>포인트 처리</dt><dd className="ax-num">{c ? `차감 전 ${won(c.gross)}원 − 포인트 ${won(c.points)}원 = ${won(c.paid)}원` : `포인트 ${won(r.fields.pointsUsed)}원 · 차감 여부 확인 필요`}</dd></>;
            })()}
            <dt>비용처리 금액</dt><dd className="ax-num ax-strong">{r.expenseAmount == null ? '확인 필요' : `${won(r.expenseAmount)}원`}</dd>
          </dl>
        </section>

        <div className="ax-stack">
          <section className="ax-panel">
            <div className="ax-section-head">
              <h2 className="ax-h2 ax-grow">ERP 전표 비교</h2>
              {!!v?.checks?.length && <span className="ax-muted">{bad ? `다른 항목 ${bad}개` : '모든 항목 일치'}</span>}
              <button className="ax-btn ax-btn-secondary" onClick={readWithAi} disabled={reading || !r.imagePath}>
                {reading ? 'AI가 읽는 중' : r.aiSource === 'web' ? 'AI로 다시 읽기' : 'AI로 사진 읽기'}
              </button>
            </div>
            {r.aiSource !== undefined && <p className="ax-muted" style={{ margin: '0 0 12px' }}>
              AI 판독 출처 · {r.aiSource === 'web' ? '서버에서 사진 판독' : r.aiSource === 'mobile' ? '모바일 자동 입력 · 사원 확인' : '없음'}
            </p>}
            {readMsg && <div className="ax-alert ax-alert-warning" style={{ marginBottom: 16 }}>{readMsg}</div>}
            {noVoucher && <div className="ax-alert ax-alert-warning" style={{ marginBottom: 16 }}><strong>전표 없음</strong><span>일치하는 ERP 전표가 없습니다</span></div>}
            {v === null && <div className="ax-alert ax-alert-info" style={{ marginBottom: 16 }}>전표 비교 결과 없음</div>}
            <div className="ax-table-wrap" style={{ maxHeight: 'none' }}>
              <table className="ax-table ax-compare is-small">
                <thead><tr><th>항목</th><th>사원 입력</th><th>AI 판독</th><th>ERP 전표</th><th>판정</th></tr></thead>
                <tbody>
                  {visible.flatMap((c, i) => {
                    const tone = c.status === 'mismatch' ? 'is-danger' : c.status === 'warn' ? 'is-warning' : '';
                    const out = [
                      <tr key={i} className={tone}>
                        <td>{c.label}</td>
                        <td data-label="사원 입력" className={MONEY.has(c.field) ? 'r' : 'ax-num'}>{show(c.field, c.receipt)}</td>
                        <td data-label="AI 판독" className={MONEY.has(c.field) ? 'r' : 'ax-num'}>{show(c.field, c.ai)}</td>
                        <td data-label="ERP 전표" className={MONEY.has(c.field) ? 'r' : 'ax-num'}>{show(c.field, c.voucher)}</td>
                        <td>
                          {!v?.checks?.length ? (
                            <span className="ax-badge ax-badge-neutral">비교 전</span>
                          ) : (
                            <span className={`ax-badge ${c.status === 'ok' ? 'ax-badge-success' : c.status === 'warn' ? 'ax-badge-warning' : 'ax-badge-danger'}`}>
                              {c.status === 'ok' ? '일치' : c.status === 'warn' ? '확인 필요' : '불일치'}
                            </span>
                          )}
                        </td>
                      </tr>,
                    ];
                    if (c.message && c.status !== 'ok')
                      out.push(<tr key={`${i}m`} className={`ax-cause${c.status === 'warn' ? ' is-warning' : ''}`}><td colSpan={5}>{c.message}</td></tr>);
                    return out;
                  })}
                </tbody>
              </table>
            </div>
            {bad > 0 && checks.length > bad && (
              <button className="ax-btn ax-btn-secondary" style={{ marginTop: 12 }} onClick={() => setShowAll(!showAll)}>
                {showAll ? '일치 항목 접기' : `일치 항목 ${checks.length - bad}개 보기`}
              </button>
            )}
          </section>

          <section className="ax-panel">
            <div className="ax-section-head"><h2 className="ax-h2">영수증 규칙 검산</h2></div>
            <div className="ax-table-wrap" style={{ maxHeight: 'none' }}>
              <table className="ax-table is-small">
                <tbody>
                  {rules.map((x) => (
                    <tr key={x.label} className={x.ok === false ? 'is-warning' : ''}>
                      <td style={{ width: 140 }}>{x.label}</td>
                      <td className="wrap">{x.detail}</td>
                      <td style={{ width: 120 }}>
                        <span className={`ax-badge ${x.ok === true ? 'ax-badge-success' : x.ok === false ? 'ax-badge-warning' : 'ax-badge-neutral'}`}>{x.ok === true ? '통과' : x.ok === false ? '확인 필요' : '계산 불가'}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {f.isForeign && f.items?.length ? (
            <section className="ax-panel">
              <div className="ax-section-head"><h2 className="ax-h2 ax-grow">품목 번역</h2><span className="ax-badge ax-badge-neutral">해외 · 부가세 0</span></div>
              <div className="ax-table-wrap"><table className="ax-table is-small">
                <thead><tr><th>원문</th><th>한국어</th><th className="r">금액 ({f.currency ?? ''})</th></tr></thead>
                <tbody>{f.items.map((it, i) => <tr key={i}><td>{it.name}</td><td>{it.nameKo ?? '-'}</td><td className="r">{it.amount.toLocaleString()}</td></tr>)}</tbody>
              </table></div>
            </section>
          ) : null}
        </div>
      </div>
      {zoom && r.imageUrl && <ImageModal src={r.imageUrl} onClose={() => setZoom(false)} />}
    </div>
  );
}

export default function DetailPage() {
  return (
    <Suspense>
      <Detail />
    </Suspense>
  );
}
