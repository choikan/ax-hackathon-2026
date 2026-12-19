import Link from 'next/link';
import Image from 'next/image';
import { ReceiptMark } from './ReceiptMark';
import './w/_ui/ax.css';

const Arrow = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>;

export default function Home() {
  return (
    <main className="ax-page ax-home">
      <div className="ax-panel ax-landing">
        <div className="ax-intro">
          <Image src="/enscape-logo.png" alt="enscape" width={242} height={75} className="ax-logo" priority unoptimized />
          <h1 className="ax-h1">영수증 관리</h1>
          <ReceiptMark />
        </div>
        <nav aria-label="역할 선택">
          <div>
            <h2 className="ax-h2">관리자</h2>
            <p className="ax-muted">영수증 검토 · ERP 전표 검증</p>
            <Link href="/w/admin" className="ax-btn ax-btn-primary">관리자 검토함<Arrow /></Link>
          </div>
          <div>
            <h2 className="ax-h2">일반 사원</h2>
            <p className="ax-muted">영수증 등록 · 월말 취합</p>
            <Link href="/w/employee" className="ax-btn ax-btn-secondary">내 사용 내역<Arrow /></Link>
          </div>
        </nav>
      </div>
    </main>
  );
}
