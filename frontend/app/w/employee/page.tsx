'use client';
import Link from 'next/link';
import { assessPayment, pointCalc } from '@/lib/domestic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReceiptRow } from '@/lib/types';
import { deleteReceipt, downloadExcel, fetchDepts, fetchNames, fetchReceipts, personOf, updateReceipt, type Names, type ReceiptPatch } from '../_lib/data';
import { ruleChecks, won } from '../_lib/format';
import { Badge, ConfirmModal, LoadError } from '../_ui/parts';

// 사용 내역 + 월말 취합. 로그인 없는 데모라 전체 내역을 불러와 월·부서·사원으로 골라 본다.
// 사원 ID는 ERP 조직도 기준 '부서번호:이름' (조직도 API에 사번이 없음).

/** 구분 코드(-8자리)는 떼고 보여 준다. 이름을 가릴지는 서버가 정한다 */
const showName = (n: string) => n.replace(/-[0-9a-f]{8}$/, '');

/** 정산 대상 월: 1~5일은 지난달(월말 마감 중), 그 뒤는 이번 달. 그 달에 내역이 없으면 가장 최근 내역의 달 */
function settleMonth(rows: ReceiptRow[]): string {
  const now = new Date(Date.now() + 9 * 3600 * 1000); // KST
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (now.getUTCDate() <= 5 ? 1 : 0), 1));
  const target = d.toISOString().slice(0, 7);
  const months = rows.map((r) => (r.fields.paidAt ?? '').slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (!months.length || months.includes(target)) return months.length ? target : '';
  return months[months.length - 1];
}

/** 제출 전 점검: 재무팀에서 걸릴 만한 건을 사원이 먼저 고치게 한다 */
function issuesOf(list: ReceiptRow[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (id: string, why: string) => out.set(id, [...(out.get(id) ?? []), why]);
  const seen = new Map<string, string[]>();
  for (const r of list) {
    if (r.verifyStatus === 'confirmed') continue;
    const bad = ruleChecks(r.fields).filter((x) => x.ok === false).map((x) => x.label);
    if (bad.length) add(r.id, `${bad.join('·')} 확인`);
    const key = [r.fields.paidAt, r.fields.total, (r.fields.vendor ?? '').replace(/\s/g, '')].join('|');
    seen.set(key, [...(seen.get(key) ?? []), r.id]);
  }
  for (const ids of seen.values()) if (ids.length > 1) ids.forEach((id) => add(id, '같은 날·같은 금액 중복 의심'));
  return out;
}

/** 회사가 실제 부담한 결제금액 (포인트 제외). 포인트 구분이 불확실하면 영수증 총액 */
const paidOf = (r: ReceiptRow) => pointCalc(r.fields)?.paid ?? r.fields.total;
type Group = { key: string; label: string; dept: string; count: number; total: number; expense: number };

const EDIT_KEYS: { k: keyof ReceiptPatch; label: string; money?: boolean }[] = [
  { k: 'paidAt', label: '결제일' },
  { k: 'vendor', label: '거래처' },
  { k: 'approvalNo', label: '승인번호' },
  { k: 'total', label: '총 결제금액', money: true },
  { k: 'taxableSupply', label: '과세 공급가액', money: true },
  { k: 'taxFree', label: '면세', money: true },
  { k: 'vat', label: '부가세', money: true },
];

function EditModal({ row, onClose, onSaved }: { row: ReceiptRow; onClose: () => void; onSaved: (r: ReceiptRow) => void }) {
  const [form, setForm] = useState<Record<string, string>>(() =>
    Object.fromEntries(EDIT_KEYS.map(({ k }) => [k, row.fields[k] === undefined || row.fields[k] === null ? '' : String(row.fields[k])])),
  );
  const [err, setErr] = useState('');
  const [badKey, setBadKey] = useState('');
  const [busy, setBusy] = useState(false);
  const fail = (msg: string, key = '') => { setErr(msg); setBadKey(key); };
  async function save() {
    const patch: ReceiptPatch = {};
    for (const { k, money } of EDIT_KEYS) {
      const v = form[k].trim();
      if (money) {
        if (!/^\d{1,10}$/.test(v.replace(/,/g, ''))) return fail('금액은 숫자로 입력해 주세요.', k);
        (patch as Record<string, unknown>)[k] = Number(v.replace(/,/g, ''));
      } else (patch as Record<string, unknown>)[k] = v;
    }
    if (!patch.paidAt || !/^\d{4}-\d{2}-\d{2}$/.test(patch.paidAt)) return fail('결제일을 확인해 주세요.', 'paidAt');
    const payment = assessPayment({ ...row.fields, ...patch });
    if (payment.error) return fail(payment.error);
    setBusy(true);
    fail('');
    try {
      const saved = await updateReceipt(row.id, patch);
      onSaved(saved ?? { ...row, fields: { ...row.fields, ...patch }, expenseAmount: payment.review ? null : pointCalc({ ...row.fields, ...patch })?.expense ?? null, verifyStatus: payment.review ? 'warn' : 'unverified' });
    } catch (e) {
      fail((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="ax-backdrop" onClick={onClose}>
      <div className="ax-modal" style={{ minWidth: 360 }} onClick={(e) => e.stopPropagation()}>
        <div className="ax-modal-head">
          <h2 className="ax-h2">내역 수정</h2>
          <button className="ax-btn ax-btn-secondary" onClick={onClose}>닫기</button>
          <button className="ax-btn ax-btn-primary" onClick={save} disabled={busy}>{busy ? '저장 중' : '저장'}</button>
        </div>
        <div className="ax-stack" style={{ gap: 12 }}>
          {err && <div className="ax-alert ax-alert-danger" role="alert">{err}</div>}
          {EDIT_KEYS.map(({ k, label, money }) => (
            <label key={k}>
              <span className="ax-label">{label}</span>
              <input
                className="ax-input"
                style={{ width: '100%' }}
                aria-invalid={badKey === k}
                type={k === 'paidAt' ? 'date' : 'text'}
                inputMode={money ? 'numeric' : undefined}
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function EmployeePage() {
  const [rows, setRows] = useState<ReceiptRow[] | null>(null);
  const [names, setNames] = useState<Names>({ account: {}, project: {} });
  const [depts, setDepts] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [month, setMonth] = useState('');
  const [dept, setDept] = useState('');
  const [person, setPerson] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ReceiptRow | null>(null);
  const [deleting, setDeleting] = useState<ReceiptRow | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const monthSet = useRef(false);

  const load = useCallback(() => {
    setError('');
    setRows(null);
    fetchReceipts()
      .then((items) => {
        setRows(items);
        // 모바일 등록 직후 개인별 행을 선택한다. 선택 해제하면 팀 월말 전체 목록으로 돌아간다.
        let last: ReceiptRow | undefined;
        try {
          const id = sessionStorage.getItem('ax-last-receipt');
          last = items.find((item) => item.id === id);
          if (last) setPerson(last.employeeId);
          sessionStorage.removeItem('ax-last-receipt');
        } catch { /* 저장소 미지원 시 기본 전체 보기 */ }
        // 월 기본값: 방금 등록한 건이 있으면 그 달, 없으면 정산 대상 월
        if (!monthSet.current) {
          monthSet.current = true;
          const lastMonth = (last?.fields.paidAt ?? '').slice(0, 7);
          setMonth(/^\d{4}-\d{2}$/.test(lastMonth) ? lastMonth : settleMonth(items));
        }
      })
      .catch((e) => setError(e.message));
    fetchNames().then(setNames);
    fetchDepts().then(setDepts);
  }, []);
  useEffect(load, [load]);

  const who = useCallback((r: ReceiptRow) => personOf(r.employeeId, depts), [depts]);
  const inMonth = useMemo(() => (rows ?? []).filter((r) => !month || (r.fields.paidAt ?? '').startsWith(month)), [rows, month]);
  const issues = useMemo(() => issuesOf(inMonth), [inMonth]);
  const shown = useMemo(
    () => inMonth.filter((r) => (!dept || who(r).dept === dept) && (!person || r.employeeId === person) && (!onlyIssues || issues.has(r.id))),
    [inMonth, dept, person, who, onlyIssues, issues],
  );
  const issueCount = inMonth.filter((r) => (!dept || who(r).dept === dept) && (!person || r.employeeId === person) && issues.has(r.id)).length;
  const sum = (list: ReceiptRow[], k: (r: ReceiptRow) => number | null | undefined) => list.reduce((a, r) => a + (k(r) ?? 0), 0);

  // 월말 취합: 선택한 월 기준 부서별·개인별 건수와 합계
  const groups = useMemo(() => {
    const byDept = new Map<string, Group>();
    const byPerson = new Map<string, Group>();
    for (const r of inMonth) {
      const p = who(r);
      const d = byDept.get(p.dept) ?? { key: p.dept, label: p.dept, dept: p.dept, count: 0, total: 0, expense: 0 };
      const e = byPerson.get(r.employeeId) ?? { key: r.employeeId, label: showName(p.name), dept: p.dept, count: 0, total: 0, expense: 0 };
      for (const g of [d, e]) {
        g.count += 1;
        g.total += paidOf(r) ?? 0;
        g.expense += r.expenseAmount ?? 0;
      }
      byDept.set(p.dept, d);
      byPerson.set(r.employeeId, e);
    }
    const sort = (m: Map<string, Group>) => [...m.values()].sort((a, b) => b.expense - a.expense);
    return { depts: sort(byDept), people: sort(byPerson).filter((g) => !dept || g.dept === dept) };
  }, [inMonth, who, dept]);

  async function onExport() {
    setBusy(true);
    try {
      const label = [month || '전체', dept, person ? showName(who(shown[0]).name) : ''].filter(Boolean).join('_').replace(/[^\w가-힣*-]/g, '');
      await downloadExcel({ label }, shown, names);
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(r: ReceiptRow) {
    setDeleteBusy(true);
    try {
      await deleteReceipt(r.id);
      setRows((rows ?? []).filter((x) => x.id !== r.id));
      setNotice('삭제했어요.');
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setDeleteBusy(false);
      setDeleting(null);
    }
  }

  const pick = (kind: 'dept' | 'person', key: string) => {
    if (kind === 'dept') {
      setDept(dept === key ? '' : key);
      setPerson('');
    } else setPerson(person === key ? '' : key);
  };

  return (
    <div className="ax-stack">
      <div className="ax-section-head" style={{ borderBottom: 0, paddingBottom: 0, marginBottom: 0 }}>
        <h1 className="ax-h1 ax-grow">사용 내역 · 월말 취합</h1>
        <input type="month" className="ax-input" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="월 선택" />
        <Link href="/m/new" className="ax-btn ax-btn-primary">영수증 등록</Link>
      </div>
      {error && <LoadError message={error} onRetry={load} />}

      <div className="ax-split">
        <section className="ax-panel">
          <div className="ax-section-head"><h2 className="ax-h2 ax-grow">부서별</h2></div>
          <div className="ax-table-wrap">
            <table className="ax-table is-small">
              <thead><tr><th>부서</th><th className="r">건수</th><th className="r">총 결제금액</th><th className="r">비용처리 합계</th></tr></thead>
              <tbody>
                {groups.depts.map((g) => (
                  <tr key={g.key} onClick={() => pick('dept', g.key)} className={`is-link${dept === g.key ? ' is-selected' : ''}`} aria-selected={dept === g.key}>
                    <td>{g.label}</td><td className="r">{g.count}</td><td className="r">{won(g.total)}</td><td className="r">{won(g.expense)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows && !groups.depts.length && <div className="ax-empty">이 달의 내역이 없습니다</div>}
        </section>
        <section className="ax-panel">
          <div className="ax-section-head"><h2 className="ax-h2 ax-grow">개인별{dept ? ` · ${dept}` : ''}</h2></div>
          <div className="ax-table-wrap">
            <table className="ax-table is-small">
              <thead><tr><th>사원</th><th>부서</th><th className="r">건수</th><th className="r">비용처리 합계</th></tr></thead>
              <tbody>
                {groups.people.map((g) => (
                  <tr key={g.key} onClick={() => pick('person', g.key)} className={`is-link${person === g.key ? ' is-selected' : ''}`} aria-selected={person === g.key}>
                    <td>{g.label}</td><td>{g.dept}</td><td className="r">{g.count}</td><td className="r">{won(g.expense)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="ax-panel">
        <div className="ax-section-head">
          <h2 className="ax-h2">{shown.length}건</h2>
          <span className="ax-muted ax-num">총 결제금액 {won(sum(shown, paidOf))}원 · 비용처리 합계 {won(sum(shown, (r) => r.expenseAmount))}원{shown.some((r) => r.expenseAmount == null) ? ' (미확정 제외)' : ''}</span>
          <span className="ax-grow" />
          {(dept || person) && <button className="ax-btn ax-btn-secondary" onClick={() => { setDept(''); setPerson(''); }}>선택 해제</button>}
          <button className="ax-btn ax-btn-primary" onClick={onExport} disabled={busy || !shown.length}>{busy ? '만드는 중' : 'ERP 입력목록 엑셀 내보내기'}</button>
        </div>
        {notice && <div className="ax-alert ax-alert-info" role="status">{notice}</div>}
        {issueCount > 0 && (
          <div className="ax-alert ax-alert-warning" style={{ marginBottom: 12 }}>
            <strong>제출 전 확인 {issueCount}건</strong>
            <span>검산 불일치·중복 의심</span>
            <span className="ax-grow" />
            <button className="ax-btn ax-btn-secondary" onClick={() => setOnlyIssues(!onlyIssues)}>{onlyIssues ? '전체 보기' : '이 건만 보기'}</button>
          </div>
        )}
        <div className="ax-table-wrap">
          <table className="ax-table">
            <thead>
              <tr>
                <th>결제일</th><th>사원</th><th>부서</th><th>거래처</th>
                <th className="r">총 결제금액</th><th className="r">과세 공급가액</th><th className="r">면세</th><th className="r">부가세</th><th className="r">비용처리 금액</th>
                <th>계정과목</th><th>세부계정</th><th>프로젝트</th><th>지역</th><th className="r">동반</th><th>상태</th><th />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="ax-num">{r.fields.paidAt ?? '-'}</td>
                  <td>{showName(who(r).name)}</td>
                  <td>{who(r).dept}</td>
                  <td>{r.fields.vendor ?? '-'}</td>
                  <td className="r">{won(r.fields.total)}
                    {!!r.fields.pointsUsed && <div className="ax-muted">포인트 {won(r.fields.pointsUsed)}원{r.fields.pointMode === 'discount' ? ' (총액에서 차감됨)' : r.fields.pointMode === 'split' ? '' : ' · 확인 필요'}</div>}
                    {(() => { const c = pointCalc(r.fields); return c && c.points > 0 ? <div className="ax-muted">비용 인정 {won(c.paid)}원</div> : null; })()}
                    {!!r.fields.couponDiscount && <div className="ax-muted">쿠폰 {won(r.fields.couponDiscount)}원</div>}
                    {r.fields.cardPaid != null && r.fields.cardPaid !== r.fields.total && <div className="ax-muted">카드 {won(r.fields.cardPaid)}원</div>}
                  </td>
                  <td className="r">{won(r.fields.taxableSupply)}</td>
                  <td className="r">{won(r.fields.taxFree)}</td>
                  <td className="r">{won(r.fields.vat)}</td>
                  <td className="r ax-strong">{won(r.expenseAmount)}</td>
                  <td>{r.accountCode ? names.account[r.accountCode] ?? r.accountCode : '-'}</td>
                  <td>{r.subAccountCode ? names.account[r.subAccountCode] ?? r.subAccountCode : '-'}</td>
                  <td>{r.projectId ? names.project[r.projectId] ?? r.projectId : '-'}</td>
                  <td>{r.regionCity ?? '-'}</td>
                  <td className="r">{r.companionCount ? `${r.companionCount}명` : '-'}</td>
                  <td>
                    <Badge status={r.verifyStatus} forEmployee />
                    {issues.has(r.id) && <div className="ax-muted ax-hint" style={{ marginTop: 4, whiteSpace: 'nowrap' }}>{issues.get(r.id)!.join(', ')}</div>}
                  </td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.verifyStatus === 'confirmed' ? (
                      <span className="ax-muted" title="재무팀이 확인을 마친 내역은 바꿀 수 없어요">수정 불가</span>
                    ) : (
                      <>
                        <button className="ax-btn ax-btn-secondary" onClick={() => setEditing(r)}>수정</button>{' '}
                        <button className="ax-btn ax-btn-danger" onClick={() => setDeleting(r)}>삭제</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && !shown.length && <div className="ax-empty">등록된 영수증이 없습니다</div>}
          {!rows && !error && <div className="ax-empty">불러오는 중</div>}
        </div>
      </section>
      {deleting && (
        <ConfirmModal
          title="영수증을 삭제할까요?"
          detail={`${deleting.fields.vendor ?? '거래처 없음'} · ${won(deleting.fields.total)}원 · 사진도 함께 지워져요`}
          confirmText={deleteBusy ? '삭제 중' : '삭제'}
          busy={deleteBusy}
          onConfirm={() => onDelete(deleting)}
          onClose={() => !deleteBusy && setDeleting(null)}
        />
      )}
      {editing && (
        <EditModal
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setRows((rows ?? []).map((x) => (x.id === saved.id ? saved : x)));
            setEditing(null);
            setNotice('수정했어요. 관리자가 다시 검증해요.');
          }}
        />
      )}
    </div>
  );
}
