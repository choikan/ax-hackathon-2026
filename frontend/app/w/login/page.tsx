'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

type Session = { admin: boolean; required: boolean; realData: boolean };

/** 관리자 로그인: ADMIN_CODE 를 넣으면 이 브라우저에만 12시간 동안 관리자 권한(httpOnly 쿠키)을 준다 */
function Login() {
  const sp = useSearchParams();
  const next = (sp.get('next') || '/w/admin').startsWith('/w/') ? sp.get('next') || '/w/admin' : '/w/admin';
  const [s, setS] = useState<Session | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/session', { cache: 'no-store' }).then((r) => r.json()).then(setS).catch(() => setErr('서버에 연결하지 못했어요.'));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim()) return setErr('관리자 코드를 입력해 주세요.');
    setBusy(true);
    setErr('');
    const res = await fetch('/api/session', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) }).catch(() => null);
    const body = await res?.json().catch(() => null);
    if (res?.ok) location.href = next;
    else {
      setErr(body?.error || '로그인하지 못했어요. 다시 시도해 주세요.');
      setBusy(false);
    }
  }

  async function logout() {
    await fetch('/api/session', { method: 'DELETE' });
    location.reload();
  }

  return (
    <section className="ax-panel ax-login">
      <h1 className="ax-h1">관리자 로그인</h1>
      {!s ? (
        <p className="ax-muted">{err || '확인 중'}</p>
      ) : !s.required ? (
        <div className="ax-stack">
          <p className="ax-muted">공개 데모에서는 관리자 코드 없이 가상 데이터를 검토할 수 있습니다.</p>
          <a className="ax-btn ax-btn-primary" href={next}>계속하기</a>
        </div>
      ) : s.admin ? (
        <div className="ax-stack" style={{ gap: 12 }}>
          <p>관리자로 로그인되어 있어요.</p>
          <div className="ax-tool-actions">
            <a className="ax-btn ax-btn-primary" href={next}>계속하기</a>
            <button className="ax-btn ax-btn-secondary" onClick={logout}>로그아웃</button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="ax-stack" style={{ gap: 12 }}>
          <p className="ax-muted">사내 검증 환경이에요. 재무팀에서 받은 관리자 코드를 입력해 주세요.</p>
          {err && <div className="ax-alert ax-alert-danger" role="alert">{err}</div>}
          <label>
            <span className="ax-label">관리자 코드</span>
            <input className="ax-input" style={{ width: '100%' }} type="password" aria-invalid={!!err} autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <button className="ax-btn ax-btn-primary" type="submit" disabled={busy}>{busy ? '확인 중' : '로그인'}</button>
        </form>
      )}
    </section>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}
