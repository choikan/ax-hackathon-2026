'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReceiptRow } from '@/lib/types';
import { EMP_STATUS, STATUS } from '../_lib/format';
import { isMock, setMock } from '../_lib/data';

export function Badge({ status, forEmployee }: { status: ReceiptRow['verifyStatus']; forEmployee?: boolean }) {
  const map = forEmployee ? EMP_STATUS : STATUS;
  const s = map[status] ?? map.unverified;
  return <span className={`ax-badge ${s.cls}`}>{s.text}</span>;
}

export function TopNav() {
  const path = usePathname();
  const items = [
    { href: '/w/employee', label: '내 사용 내역' },
    { href: '/w/admin', label: '관리자 검토함' },
    { href: '/w/verify', label: '전표 검증' },
  ];
  return (
    <nav className="ax-nav">
      <Link href="/" className="ax-nav-brand">영수증 관리</Link>
      <div className="ax-nav-menu">
        {items.map((it) => (
          <Link key={it.href} href={it.href} className={`ax-nav-item${path.startsWith(it.href) ? ' is-active' : ''}`}>{it.label}</Link>
        ))}
      </div>
    </nav>
  );
}

/** 임시 데이터로 보고 있을 때 항상 보이는 띠 (가짜 결과를 실제처럼 보이지 않게) */
export function MockBanner() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(isMock()), []);
  if (!on) return null;
  return (
    <div className="ax-alert ax-alert-warning ax-mock-banner">
      <strong>임시 데이터</strong>
      <span>화면 확인용 가짜 영수증이에요. 실제 등록 건이 아니에요.</span>
      <span style={{ flex: 1 }} />
      <button className="ax-btn ax-btn-secondary" onClick={() => { setMock(false); location.href = location.pathname; }}>실제 데이터로 보기</button>
    </div>
  );
}

/** API 실패 안내 + 다시 시도 / 임시 데이터로 보기 */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="ax-alert ax-alert-danger">
      <span>{message || '불러오지 못했어요. 다시 시도해 주세요.'}</span>
      <span style={{ flex: 1 }} />
      {message.includes('관리자 코드') && <a className="ax-btn ax-btn-primary" href={`/w/login?next=${encodeURIComponent(location.pathname + location.search)}`}>관리자 로그인</a>}
      <button className="ax-btn ax-btn-secondary" onClick={onRetry}>다시 시도</button>
      <button className="ax-btn ax-btn-secondary" onClick={() => { setMock(true); location.reload(); }}>임시 데이터로 보기</button>
    </div>
  );
}

export function ImageModal({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="ax-backdrop" onClick={onClose}>
      <div className="ax-modal" onClick={(e) => e.stopPropagation()}>
        <div className="ax-modal-head">
          <h2 className="ax-h2">영수증 원본</h2>
          <button className="ax-btn ax-btn-secondary" onClick={onClose}>닫기</button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="영수증 원본" />
      </div>
    </div>
  );
}

/** 되돌릴 수 없는 동작(삭제 등) 확인 창. 위험 버튼은 #DC2626 */
export function ConfirmModal({ title, detail, confirmText, busy, onConfirm, onClose }: { title: string; detail?: string; confirmText: string; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="ax-backdrop" onClick={onClose}>
      <div className="ax-modal" role="alertdialog" aria-modal="true" aria-label={title} style={{ width: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="ax-modal-head" style={detail ? undefined : { marginBottom: 0 }}>
          <h2 className="ax-h2">{title}</h2>
          <button className="ax-btn ax-btn-secondary" onClick={onClose} disabled={busy}>취소</button>
          <button className="ax-btn ax-btn-danger" onClick={onConfirm} disabled={busy}>{confirmText}</button>
        </div>
        {detail && <div className="ax-num">{detail}</div>}
      </div>
    </div>
  );
}
