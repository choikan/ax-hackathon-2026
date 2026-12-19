import Link from 'next/link';
import './w/_ui/ax.css';
import { dataMode } from '@/lib/access';

export const dynamic = 'force-dynamic';

// 첫 화면: 역할만 고른다 (로그인 없음, 데모). 사원은 모바일 등록(/m/new, B 담당)과 웹 내역 중 내역으로 보낸다.
export default function Home() {
  return (
    <div className="ax-page">
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
      <main className="ax-home">
        <div className="ax-panel ax-home-card">
          <h1 className="ax-h1">영수증 관리</h1>
          {dataMode() === 'locked' && <div className="ax-alert ax-alert-warning">데이터 환경 준비 중입니다. 관리자에게 문의하세요.</div>}
          <div className="ax-home-actions">
            <Link href="/w/employee" className="ax-btn ax-btn-secondary">일반 사원</Link>
            <Link href="/w/admin" className="ax-btn ax-btn-primary">관리자</Link>
          </div>
        </div>
      </main>
    </div>
  );
}
