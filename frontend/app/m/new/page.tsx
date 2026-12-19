"use client";

import { useEffect, useRef, useState } from "react";
import { sensitive } from "../privacy";
import { Photo, resize } from "../Photo";
import { People, guestLabel, employeeLabel } from "../People";
import {
  empty,
  keys,
  labels,
  money,
  won,
  expense,
  fields,
  issue,
  lookup,
  recognize,
  upload,
  save,
  type Draft,
  type Key,
  type Upload,
  type Option,
  type Guest,
  aiFields,
} from "../receipt";
import s from "../mobile.module.css";

function Art() {
  return (
    <svg aria-hidden="true" className={s.art} viewBox="0 0 290 206" fill="none">
      <ellipse cx="145" cy="104" rx="105" ry="88" fill="#e6effe" />
      <path
        d="M49 58V41q0-11 11-11h19m132 0h19q11 0 11 11v17M49 148v17q0 11 11 11h19m132 0h19q11 0 11-11v-17"
        stroke="#3569b9"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <g transform="rotate(-9 142 102)">
        <path
          d="M90 20h110v158l-11-7-11 7-11-7-11 7-11-7-11 7-11-7-11 7-11-7-11 7z"
          fill="#bfd3ef"
          transform="translate(5,6)"
        />
        <path
          d="M90 20h110v158l-11-7-11 7-11-7-11 7-11-7-11 7-11-7-11 7-11-7-11 7z"
          stroke="#a6c1ed"
          fill="white"
        />
        <path d="M107 42h31m-31 14h52" stroke="#003b90" strokeWidth="6" strokeLinecap="round" />
        <path d="M107 72h75m-75 49h75" stroke="#b8c9e5" strokeWidth="2" strokeDasharray="4 4" />
        <path
          d="M108 86h29m29 0h15m-73 18h20m38 0h15"
          stroke="#96b1d7"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path d="M108 141h45" stroke="#3268bd" strokeWidth="7" strokeLinecap="round" />
      </g>
      <path d="M60 96h170" stroke="#447ff2" strokeLinecap="round" strokeWidth="3" />
      <circle cx="202" cy="148" r="29" fill="#003b90" stroke="white" strokeWidth="4" />
      <path
        d="m190 148 8 8 16-17"
        stroke="white"
        strokeWidth="5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Select({
  label,
  rows,
  value,
  change,
}: {
  label: string;
  rows: Option[];
  value: string;
  change: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => change(e.target.value)} disabled={!rows.length} required>
        <option value="">{label} 선택</option>
        {rows.map((row) => (
          <option value={row.id} key={row.id}>
            {row.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function MobileReceipt() {
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState<HTMLCanvasElement>();
  const [version, bump] = useState(0);
  const [preview, setPreview] = useState("");
  const [file, setFile] = useState<Upload>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft>(empty);
  const [region, setRegion] = useState("");
  const [uncertain, setUncertain] = useState<Key[]>([]);
  const [auto, setAuto] = useState(false);
  // 사람 확인: AI가 채운 원래 값과, 사원이 "맞아요"를 누른 칸. 수정한 칸은 확인한 것으로 본다.
  const [aiDraft, setAiDraft] = useState<Draft | null>(null);
  const [checked, setChecked] = useState<Key[]>([]);
  const fromAi = (k: Key) => !!aiDraft && aiDraft[k] !== "";
  const edited = (k: Key) => fromAi(k) && draft[k] !== aiDraft![k];
  const reviewed = (k: Key) => !fromAi(k) || edited(k) || checked.includes(k);
  const pending = keys.filter((k) => !reviewed(k));
  const [person, setPerson] = useState<Option>();
  const [guests, setGuests] = useState<Guest[]>([]);
  const [accounts, setAccounts] = useState<Option[]>([]);
  const [projects, setProjects] = useState<Option[]>([]);
  const [account, setAccount] = useState("");
  const [sub, setSub] = useState("");
  const [project, setProject] = useState("");
  const [reload, refresh] = useState(0);
  const [lookupError, setLookupError] = useState(false);
  const camera = useRef<HTMLInputElement>(null),
    album = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const cost = expense(draft);
  const parts = accounts.filter((row) => row.parent === account);
  const steps = ["사진 등록", "내용 입력", "최종 확인"];
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(() => {
    if (!file) return;
    let active = true;
    Promise.all([lookup("accounts"), lookup("projects")])
      .then(([a, p]) => {
        if (!active) return;
        setAccounts(a);
        setProjects(p);
        setLookupError(!a.length || !p.length);
      })
      .catch(() => {
        if (active) setLookupError(true);
      });
    return () => {
      active = false;
    };
  }, [file, reload]);
  function go(n: number) {
    setStep(n);
    setError("");
    window.scrollTo(0, 0);
  }
  async function pick(selected?: File) {
    if (!selected || lock.current) return;
    lock.current = true;
    setPhoto(undefined);
    setBusy("사진 준비 중…");
    setError("");
    try {
      setPhoto(await resize(selected));
      bump((v) => v + 1);
    } catch {
      setError("사진을 열 수 없어요. 25MB 이하의 JPG 또는 PNG 사진을 선택해 주세요.");
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  async function send(blob: Blob | null) {
    if (lock.current || !photo) return;
    if (!blob) {
      setError("사진 변환에 실패했어요. 다시 촬영해 주세요.");
      return;
    }
    lock.current = true;
    setBusy("사진 업로드 중…");
    setError("");
    try {
      const image = await upload(blob);
      setPreview(URL.createObjectURL(blob));
      setPhoto(undefined);
      setFile(image);
      setBusy("영수증 읽는 중…");
      try {
        const ai = await recognize(image);
        setDraft(ai.draft);
        setAiDraft(ai.draft);
        setChecked([]);
        setUncertain(ai.uncertain);
        setRegion(ai.region);
        setAuto(true);
      } catch {
        setAuto(false);
        setAiDraft(null);
        setChecked([]);
        setDraft(empty);
        setUncertain([]);
        setRegion("");
      }
      go(1);
    } catch (e) {
      setError(
        e instanceof Error && e.message === "409"
          ? "이미 등록된 사진이에요. 내역을 확인해 주세요."
          : "사진을 업로드하지 못했어요. 연결을 확인하고 다시 시도해 주세요.",
      );
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  async function register() {
    if (!file || !person || lock.current || step !== 2) return;
    lock.current = true;
    setBusy("등록 중…");
    setError("");
    try {
      await save({
        ...file,
        ...fields(draft),
        employeeId: person.id,
        accountCode: account,
        subAccountCode: sub || undefined,
        projectId: project,
        companions: guests,
        regionCity: region.trim() || undefined,
        // AI 원래 값과 사원 확인 기록. 카드 정보는 recognize()에서 이미 걸러진 값만 남는다.
        aiRaw: aiDraft
          ? {
              source: "mobile",
              fields: aiFields(aiDraft),
              review: {
                by: person.id,
                at: new Date().toISOString(),
                confirmed: keys.filter((k) => fromAi(k) && !edited(k)),
                edited: keys.filter(edited),
                manual: keys.filter((k) => !fromAi(k)),
              },
            }
          : undefined,
      });
      go(3);
      setPreview("");
      setFile(undefined);
    } catch (e) {
      setError(
        e instanceof Error && e.message === "409"
          ? "이미 등록된 영수증이에요. 내역을 확인해 주세요."
          : "등록 완료를 확인하지 못했어요. 내역을 확인한 뒤 다시 시도해 주세요.",
      );
    } finally {
      lock.current = false;
      setBusy("");
    }
  }
  function field(k: Key) {
    const maybe = uncertain.includes(k);
    return (
      <label key={k}>
        {labels[k]}
        {fromAi(k) && <small className={s.aiTag}>AI 입력</small>}
        {maybe && <small className={s.flag}> 신뢰도 낮음</small>}
        <input
          className={maybe ? s.uncertain : undefined}
          autoComplete="off"
          onPaste={(e) => {
            if (k !== "paidAt" && sensitive(e.clipboardData.getData("text"))) {
              e.preventDefault();
              setError("카드 정보로 보이는 내용은 붙여넣을 수 없어요.");
            }
          }}
          required
          type={k === "paidAt" ? "date" : "text"}
          value={draft[k]}
          inputMode={money.has(k) || k === "bizNo" ? "numeric" : "text"}
          maxLength={money.has(k) || k === "bizNo" ? 10 : k === "approvalNo" ? 12 : 100}
          placeholder={money.has(k) ? "금액 입력" : k === "bizNo" ? "숫자 10자리" : labels[k] + " 입력"}
          onChange={(e) => {
            let v = e.target.value;
            if (money.has(k) || k === "bizNo") {
              v = v.replace(/[\s,원]/g, "");
              if (k === "bizNo") v = v.replace(/-/g, "");
              if (!/^\d*$/.test(v)) return;
            }
            if (k !== "paidAt" && sensitive(v)) {
              setError("카드번호와 소유자 정보는 입력할 수 없어요.");
              return;
            }
            setDraft({ ...draft, [k]: v });
            setUncertain(uncertain.filter((a) => a !== k));
            setError("");
          }}
        />
        {fromAi(k) &&
          (edited(k) ? (
            <small className={s.reviewNote}>
              수정함 · AI 값: {money.has(k) && aiDraft![k] ? won(Number(aiDraft![k])) : aiDraft![k]}
            </small>
          ) : (
            <button
              type="button"
              className={checked.includes(k) ? s.okOn : s.okOff}
              aria-pressed={checked.includes(k)}
              onClick={() =>
                setChecked(checked.includes(k) ? checked.filter((a) => a !== k) : [...checked, k])
              }
            >
              {checked.includes(k) ? "✓ 영수증과 같아요" : "영수증과 같으면 눌러 주세요"}
            </button>
          ))}
      </label>
    );
  }
  const controls = (
    <div className={photo ? s.pair : s.stack}>
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="카메라"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        ref={album}
        type="file"
        accept="image/*"
        aria-label="사진 파일"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        className={photo ? s.secondary : s.primary}
        onClick={() => camera.current?.click()}
        disabled={!!busy}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h3l2-3h6l2 3h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2Z" />
          <circle cx="12" cy="13" r="4" />
        </svg>
        {photo ? "재촬영" : "영수증 촬영"}
      </button>
      <button
        type="button"
        className={s.secondary}
        onClick={() => album.current?.click()}
        disabled={!!busy}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="3" />
          <circle cx="9" cy="9" r="2" />
          <path d="m4 18 5-5 3 3 4-5 5 6" />
        </svg>
        {photo ? "사진 변경" : "앨범에서 선택"}
      </button>
    </div>
  );
  return (
    <main className={s.mobile} lang="ko">
      <header>
        <strong>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 21V3h16v18l-4-2-4 2-4-2zM8 8h8M8 12h5" />
          </svg>
          영수증 등록
        </strong>
        <a href="/w/employee">
          내 사용 내역 <span>›</span>
        </a>
      </header>
      {step < 3 && (
        <ol>
          {steps.map((title, i) => (
            <li
              key={title}
              aria-current={i === step ? "step" : undefined}
              className={i <= step ? s.active : ""}
            >
              <b>{step > i ? "✓" : i + 1}</b>
              {title}
            </li>
          ))}
        </ol>
      )}
      {step === 0 && (
        <section className={s.card}>
          {!photo ? (
            <>
              <Art />
              <div className={s.center}>
                <h1>영수증을 찍어 주세요</h1>
                <p>
                  영수증 전체가 보이게 찍으면
                  <br />
                  결제 정보를 자동으로 채워 드려요.
                </p>
              </div>
              {controls}
            </>
          ) : (
            <>
              <h1>사진을 확인해 주세요</h1>
              <Photo photo={photo} key={version} submit={send} busy={!!busy} />
              {controls}
            </>
          )}
        </section>
      )}
      {step === 0 && !photo && (
        <aside>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2 3 6v6q0 6 9 10 9-4 9-10V6zM8 12l3 3 5-6" />
          </svg>
          카드번호와 소유자 이름은 읽거나 글자로 저장하지 않아요.
        </aside>
      )}
      {step === 1 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const problem = issue(draft);
            if (pending.length)
              setError(
                `AI가 채운 칸 ${pending.length}개를 영수증과 대조해 주세요: ${pending.map((k) => labels[k]).join(", ")}`,
              );
            else if (problem) setError(problem);
            else if (!person) setError("조직도에서 등록 사원을 선택해 주세요.");
            else if (!account || (parts.length > 0 && !sub) || !project)
              setError("계정과목, 세부계정과 프로젝트를 확인해 주세요.");
            else if (
              !projects.some((p) => p.id === project) ||
              !accounts.some((a) => a.id === account && !a.parent) ||
              (parts.length > 0 && !parts.some((a) => a.id === sub))
            )
              setError("사용 목적과 프로젝트를 다시 선택해 주세요.");
            else go(2);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
          }}
        >
          <section className={s.card}>
            <h1>결제 정보</h1>
            <p className={s.hint}>
              {auto
                ? "AI가 채운 칸은 영수증과 하나씩 대조해서, 같으면 \"영수증과 같아요\"를 누르고 다르면 고쳐 주세요. 모두 확인해야 다음으로 넘어가요."
                : "자동 입력을 사용할 수 없어요. 영수증을 보고 직접 입력해 주세요."}
            </p>
            <details>
              <summary>영수증 사진 보기</summary>
              {/* eslint-disable-next-line @next/next/no-img-element -- 기기에서 생성한 비공개 blob */}
              <img src={preview} alt="업로드한 영수증" />
            </details>
            {auto && (
              <p className={s.reviewNote} role="status">
                확인 {keys.filter((k) => fromAi(k) && reviewed(k)).length} / {keys.filter(fromAi).length}칸
              </p>
            )}
            {keys.slice(0, 4).map(field)}
            <label>
              지역 (시·군)
              <input
                type="text"
                autoComplete="off"
                maxLength={20}
                value={region}
                placeholder="예: 청주시 (선택)"
                onChange={(e) => {
                  if (!sensitive(e.target.value)) setRegion(e.target.value);
                }}
              />
            </label>
          </section>
          <section className={s.card}>
            <h2>
              결제 금액 <small>원 단위</small>
            </h2>
            {keys.slice(4).map(field)}
            <small>
              봉투값 등은 면세·부가세 제외 금액에 포함하세요. 해당 금액이 없으면 0을 입력하세요.
            </small>
            <div className={s.cost}>
              <div>
                비용처리 금액<small>총 결제금액 − 부가세</small>
              </div>
              <strong>{cost === null ? "—" : won(cost)}</strong>
            </div>
          </section>
          <People person={person} setPerson={setPerson} guests={guests} setGuests={setGuests} />
          <section className={s.card}>
            <h2>사용 목적</h2>
            {lookupError && (
              <div role="alert">
                목록을 불러오지 못했어요.{" "}
                <button type="button" className={s.link} onClick={() => refresh(reload + 1)}>
                  다시 시도
                </button>
              </div>
            )}
            <Select
              label="계정과목"
              rows={accounts.filter((a) => !a.parent)}
              value={account}
              change={(v) => {
                setAccount(v);
                setSub("");
              }}
            />
            {account && !parts.length ? (
              <small>세부계정이 없는 계정과목입니다.</small>
            ) : (
              <Select label="세부계정" rows={parts} value={sub} change={setSub} />
            )}
            {projects.some((p) => p.mock) && <small>프로젝트는 임시 목록입니다.</small>}
            <Select label="프로젝트" rows={projects} value={project} change={setProject} />
          </section>
          <button className={s.primary}>등록 내용 확인</button>
          <button
            className={s.secondary}
            type="button"
            onClick={() => {
              setPreview("");
              setFile(undefined);
              go(0);
            }}
          >
            다른 사진으로 다시 입력
          </button>
        </form>
      )}
      {step === 2 && person && (
        <section className={s.card}>
          <h1>등록 전 최종 확인</h1>
          {/* eslint-disable-next-line @next/next/no-img-element -- 기기에서 생성한 비공개 blob */}
          <img className={s.thumb} src={preview} alt="등록할 영수증" />
          <dl>
            {keys.map((k) => (
              <div key={k}>
                <dt>{labels[k]}</dt>
                <dd>
                  {money.has(k) ? won(Number(draft[k])) : draft[k]}
                  <small>
                    {!fromAi(k)
                      ? "직접 입력"
                      : edited(k)
                        ? `사원 수정 (AI: ${money.has(k) ? won(Number(aiDraft![k])) : aiDraft![k]})`
                        : "AI 입력 · 사원 확인"}
                  </small>
                </dd>
              </div>
            ))}
            <div>
              <dt>지역</dt>
              <dd>{region.trim() || "미입력"}</dd>
            </div>
            <div className={s.cost}>
              <dt>비용처리 금액</dt>
              <dd>{won(cost!)}</dd>
            </div>
            <div>
              <dt>등록 사원</dt>
              <dd>{employeeLabel(person)}</dd>
            </div>
            <div>
              <dt>동반 {guests.length}명</dt>
              <dd>{guests.map(guestLabel).join(", ") || "없음"}</dd>
            </div>
            <div>
              <dt>사용 목적</dt>
              <dd>
                {accounts.find((a) => a.id === account)?.name}
                {sub && " / " + parts.find((a) => a.id === sub)?.name}
              </dd>
            </div>
            <div>
              <dt>프로젝트</dt>
              <dd>{projects.find((p) => p.id === project)?.name}</dd>
            </div>
          </dl>
          <button className={s.primary} disabled={!!busy} onClick={register}>
            확인 후 등록
          </button>
          <button className={s.secondary} disabled={!!busy} onClick={() => go(1)}>
            수정하기
          </button>
        </section>
      )}
      {step === 3 && (
        <section className={s.card}>
          <div className={s.center}>
            <Art />
            <h1>영수증을 등록했어요</h1>
            <p>
              {draft.vendor} · {won(Number(draft.total))}
            </p>
          </div>
          <a className={s.primary} href="/m/new">
            새 영수증 등록
          </a>
        </section>
      )}
      {busy && (
        <div className={s.busy} role="status">
          {busy}
        </div>
      )}
      {error && (
        <div className={s.error} role="alert">
          {error}
        </div>
      )}
    </main>
  );
}
