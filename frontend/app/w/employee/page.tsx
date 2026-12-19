'use client';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReceiptRow } from '@/lib/types';
import { downloadExcel, fetchNames, fetchReceipt, fetchReceipts, isMock, type Names } from '../_lib/data';
import { won } from '../_lib/format';
import { Badge, LoadError } from '../_ui/parts';

// 데모 기본값은 유지하되 모바일 등록 직후에는 같은 탭의 등록 사원으로 조회한다.
const DEFAULT_EMPLOYEE = 'demo-employee';
async function registeredEmployee() {
  let id: string | null;
  try { id = sessionStorage.getItem('ax-last-receipt'); } catch { return DEFAULT_EMPLOYEE; }
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return DEFAULT_EMPLOYEE;
  return (await fetchReceipt(id)).employeeId || DEFAULT_EMPLOYEE;
}

export default function EmployeePage() {
  const [rows, setRows] = useState<ReceiptRow[] | null>(null);
  const [names, setNames] = useState<Names>({ account: {}, project: {} });
  const [error, setError] = useState('');
  const [month, setMonth] = useState('');
  const [busy, setBusy] = useState(false);
  const [employeeId, setEmployeeId] = useState(DEFAULT_EMPLOYEE);

  const load = useCallback(() => {
    setError('');
    setRows(null);
    let active = true;
    const mock = isMock();
    (mock ? Promise.resolve(DEFAULT_EMPLOYEE) : registeredEmployee())
      .then(async (id) => {
        const data = await fetchReceipts({ employeeId: mock ? undefined : id });
        if (active) {
          setEmployeeId(id);
          setRows(data);
        }
      })
      .catch((e) => { if (active) setError(e.message); });
    fetchNames().then((value) => { if (active) setNames(value); });
    return () => { active = false; };
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => (rows ?? []).filter((r) => !month || (r.fields.paidAt ?? '').startsWith(month)), [rows, month]);
  const sum = (k: (r: ReceiptRow) => number | null | undefined) => shown.reduce((a, r) => a + (k(r) ?? 0), 0);

  async function onExport() {
    setBusy(true);
    try {
      await downloadExcel({ employeeId, month }, shown, names);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ax-stack">
      <div className="ax-section-head" style={{ borderBottom: 0, paddingBottom: 0, marginBottom: 0 }}>
        <h1 className="ax-h1 ax-grow">내 사용 내역</h1>
        <Link href="/m/new" className="ax-btn ax-btn-primary">영수증 등록</Link>
      </div>
      {error && <LoadError message={error} onRetry={load} />}
      <section className="ax-panel">
        <div className="ax-section-head">
          <h2 className="ax-h2">{shown.length}건</h2>
          <span className="ax-muted ax-num">비용처리 합계 {won(sum((r) => r.expenseAmount))}원</span>
          <span className="ax-grow" />
          <input type="month" className="ax-input" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="월 선택" />
          <button className="ax-btn ax-btn-secondary" onClick={onExport} disabled={busy || !shown.length}>{busy ? '만드는 중' : '엑셀 내보내기'}</button>
        </div>
        {shown.some(r => r.expenseAmount == null) && <p className="ax-muted">비용처리 금액이 미확정인 거래는 합계에서 제외됩니다.</p>}
        <div className="ax-table-wrap">
          <table className="ax-table">
            <thead>
              <tr>
                <th>결제일</th><th>거래처</th>
                <th className="r">총 결제금액</th><th className="r">과세 공급가액</th><th className="r">면세</th><th className="r">부가세</th><th className="r">비용처리 금액</th>
                <th>계정과목</th><th>세부계정</th><th>프로젝트</th><th className="r">동반 인원</th><th>상태</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  <td className="ax-num">{r.fields.paidAt ?? '-'}</td>
                  <td>{r.fields.vendor ?? '-'}</td>
                  <td className="r">{won(r.fields.total)}
                    {!!r.fields.pointsUsed && <div className="ax-muted">포인트 {won(r.fields.pointsUsed)}원</div>}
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
                  <td className="r">{r.companionCount ? `${r.companionCount}명` : '-'}</td>
                  <td><Badge status={r.verifyStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows && !shown.length && <div className="ax-empty">등록된 영수증이 없습니다</div>}
          {!rows && !error && <div className="ax-empty">불러오는 중</div>}
        </div>
      </section>
    </div>
  );
}
