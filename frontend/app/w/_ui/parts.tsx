'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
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
    <nav className="ax-nav" aria-label="주요 메뉴">
      <Link href="/" className="ax-nav-brand"><Image src="/enscape-logo.png" alt="enscape" className="ax-logo" width={242} height={75} unoptimized />영수증 관리</Link>
      <div className="ax-nav-menu">
        {items.map((it) => (
          <Link key={it.href} href={it.href} aria-current={path.startsWith(it.href) ? "page" : undefined} className={`ax-nav-item${path.startsWith(it.href) ? ' is-active' : ''}`}>{it.label}</Link>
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
      <span>화면 확인용 예시입니다.</span>
      <span style={{ flex: 1 }} />
      <button className="ax-btn ax-btn-secondary" onClick={() => { setMock(false); location.href = location.pathname; }}>실제 데이터로 보기</button>
    </div>
  );
}

/** API 실패 안내 + 다시 시도 / 임시 데이터로 보기 */
export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="ax-alert ax-alert-danger" role="alert">
      <span>{message || '불러오지 못했어요. 다시 시도해 주세요.'}</span>
      <span style={{ flex: 1 }} />
      {message.includes('관리자 코드') && <a className="ax-btn ax-btn-primary" href={`/w/login?next=${encodeURIComponent(location.pathname + location.search)}`}>관리자 로그인</a>}
      <button className="ax-btn ax-btn-secondary" onClick={onRetry}>다시 시도</button>
      <button className="ax-btn ax-btn-secondary" onClick={() => { setMock(true); location.reload(); }}>임시 데이터로 보기</button>
    </div>
  );
}

/** 브라우저가 모달 안에서 초점을 순환시키고 닫을 때 원래 위치로 돌려준다. */
export function Modal({ label, children, onClose }: { label: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="ax-modal" aria-label={label}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ax-modal-content">{children}</div>
    </dialog>
  );
}

export function ImageModal({ src, onClose }: { src: string; onClose: () => void }) {
  return (
    <Modal label="영수증 원본" onClose={onClose}>
      <div className="ax-modal-head">
        <h2 className="ax-h2">영수증 원본</h2>
        <button className="ax-btn ax-btn-secondary" onClick={onClose}>닫기</button>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="영수증 원본" />
    </Modal>
  );
}

/** 되돌릴 수 없는 동작(삭제 등) 확인 창. 위험 버튼은 #DC2626 */
export function ConfirmModal({ title, detail, confirmText, busy, onConfirm, onClose }: { title: string; detail?: string; confirmText: string; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal label={title} onClose={onClose}>
      <div className="ax-modal-head">
        <h2 className="ax-h2">{title}</h2>
        <button className="ax-btn ax-btn-secondary" onClick={onClose} disabled={busy}>취소</button>
        <button className="ax-btn ax-btn-danger" onClick={onConfirm} disabled={busy}>{confirmText}</button>
      </div>
      {detail && <div className="ax-num">{detail}</div>}
    </Modal>
  );
}
