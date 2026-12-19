// 임시 첫 화면 — D(웹)가 사원/관리자 선택 화면으로 교체한다.
export default function Home() {
  return (
    <main style={{ padding: 32, fontFamily: 'Pretendard, "Noto Sans KR", sans-serif' }}>
      <h1>영수증 관리 AI</h1>
      <p>인프라 준비 완료. 서버 상태: <a href="/api/health">/api/health</a></p>
    </main>
  );
}
