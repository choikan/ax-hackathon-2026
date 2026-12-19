import Link from 'next/link';
import Image from 'next/image';
import './w/_ui/ax.css';

// 첫 화면: 역할만 고른다 (로그인 없음, 데모). 사원은 모바일 등록(/m/new, B 담당)과 웹 내역 중 내역으로 보낸다.
const Arrow = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6" /></svg>;

export default function Home() {
  return (
    <div className="ax-page">
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
      <main className="ax-home">
        <div className="ax-landing">
          <Image src="/enscape-logo.png" alt="enscape" width={242} height={75} className="ax-landing-logo" priority unoptimized />
          <h1>영수증 관리</h1>
          <nav aria-label="역할 선택">
            <Link href="/w/admin" className="is-main">관리자<Arrow /></Link>
            <Link href="/w/employee" className="is-sub">일반 사원<Arrow /></Link>
          </nav>
        </div>
      </main>
    </div>
  );
}
