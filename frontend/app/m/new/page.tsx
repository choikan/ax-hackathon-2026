"use client";

import { useEffect, useRef, useState } from "react";
import { sensitive } from "../privacy";
import { scanReceipt } from "../scan";
import { decode, jpeg } from "../preprocess";
import { checked, confirmLabels, requiredChecks, type ConfirmKey, type Marks } from "../confirm";
import { People, guestLabel } from "../People";
import {
  empty,
  employeeLabel,
  basicKeys,
  pointsOnly,
  keys,
  labels,
  money,
  won,
  expense,
  fields,
  mobileReview,
  issue,
  lookup,
  upload,
  save,
  type Draft,
  type Key,
  type Option,
  type Guest,
} from "../receipt";
import { assessPayment, extraKeys, extraLabels, isMode, modeNames } from "../../../lib/domestic";
import s from "../mobile.module.css";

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
      <span className={s.fieldTitle}>
        {label}
        <Tick active={!!value} />
      </span>
      <select
        aria-label={label}
        value={value}
        onChange={(e) => change(e.target.value)}
        disabled={!rows.length}
        required
      >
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

function Tick({ active }: { active: boolean }) {
  return (
    <span className={active ? s.done : s.pending} aria-hidden="true">
      {active && (
        <svg viewBox="0 0 24 24">
          <path d="M5 12l4 4L19 6" />
        </svg>
      )}
    </span>
  );
}
export default function MobileReceipt() {
  const [step, setStep] = useState(0);
  const [preview, setPreview] = useState("");
  const [zoom, setZoom] = useState(false);
  const [photo, setPhoto] = useState<Blob>();
  const [suggested, setSuggested] = useState<number>();
  const [message, setMessage] = useState("");
  const [marks, setMarks] = useState<Marks>({});
  const current = useRef<AbortController | null>(null);
  const [scanning, setScanning] = useState(false);
  const attachment = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft>(empty);
  const [uncertain, setUncertain] = useState<Key[]>([]);
  const [auto, setAuto] = useState(false);
  const [aiDraft, setAiDraft] = useState<Draft>();
  const fromAi = (k: Key) => !!aiDraft?.[k];
  const edited = (k: Key) => fromAi(k) && aiDraft?.[k] !== draft[k];
  function originLabel(k: Key) {
    const v = aiDraft?.[k];
    if (!v) return "직접 입력";
    return edited(k) ? "사원 수정 · AI " + (money.has(k) ? won(Number(v)) : v) : "AI 입력 · 사원 확인";
  }
  const [person, setPerson] = useState<Option>();
  const [guests, setGuests] = useState<Guest[]>([]);
  const [accounts, setAccounts] = useState<Option[]>([]);
  const [projects, setProjects] = useState<Option[]>([]);
  const [projectQuery, setProjectQuery] = useState("");
  const [projectSearchMessage, setProjectSearchMessage] = useState("");
  const [projectSearching, setProjectSearching] = useState(false);
  const [account, setAccount] = useState("");
  const [sub, setSub] = useState("");
  const [project, setProject] = useState("");
  const [reload, refresh] = useState(0);
  const [lookupError, setLookupError] = useState(false);
  const camera = useRef<HTMLInputElement>(null),
    album = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const cost = expense(draft);
  const payment = fields(draft);
  const { review, sum } = assessPayment(payment);
  const complete = !!(draft.total && draft.vat && draft.taxFree && draft.taxableSupply);
  const showExtra = !!(
    payment.pointMode ||
    payment.pointsUsed ||
    payment.couponDiscount ||
    payment.deposit ||
    (payment.cardPaid != null && payment.cardPaid !== payment.total)
  );
  const [expanded, setExpanded] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const paymentNote = review && (
    <div className={s.review} role="status">
      <strong>재무팀 확인 필요</strong>
      <p>{review}</p>
      <small>비용처리 금액은 영수증 기준 임시 계산값이에요.</small>
    </div>
  );
  const parts = accounts.filter((row) => row.parent === account);
  const steps = ["방법 선택", "내용 입력", "최종 확인"];
  const needed = requiredChecks(draft);
  const pending = needed.filter((k) => !checked(marks, draft, k));
  function mark(k: ConfirmKey, v = draft[k]) {
    setMarks((m) => ({ ...m, [k]: v?.trim() ? v : undefined }));
    setError("");
  }
  function checkButton(k: ConfirmKey) {
    const verified = checked(marks, draft, k);
    return (
      <button
        type="button"
        className={s.tickButton}
        aria-label={confirmLabels[k] + " 확인"}
        disabled={!draft[k]?.trim()}
        aria-pressed={verified}
        onClick={() => mark(k, verified ? "" : draft[k])}
      >
        <Tick active={verified} />
      </button>
    );
  }
  useEffect(() => () => current.current?.abort(), []);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(() => {
    if (step !== 1) return;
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
  }, [step, reload]);
  async function searchProjects() {
    const query = projectQuery.trim();
    if (query.length < 2) { setProjectSearchMessage("프로젝트명 또는 번호를 두 글자 이상 입력하세요."); return; }
    setProjectSearching(true);
    setProjectSearchMessage("");
    try {
      const result = await lookup("projects", query);
      setProjects(previous => [...new Map([...previous.filter(p => p.id === project), ...result].map(p => [p.id, p])).values()]);
      setProjectSearchMessage(result.length ? `검색 결과 ${result.length}건` : "검색 결과가 없어요. 다른 검색어로 시도해 주세요.");
    } catch { setProjectSearchMessage("프로젝트를 불러오지 못했어요. 다시 시도해 주세요."); }
    finally { setProjectSearching(false); }
  }
  function go(n: number) {
    setStep(n);
    setError("");
    window.scrollTo(0, 0);
  }
  function attach(blob?: Blob) {
    setPhoto(blob);
    setPreview(blob ? URL.createObjectURL(blob) : "");
  }
  function manual(reason = "영수증을 보고 직접 입력하세요. 사진은 선택 사항이에요.") {
    current.current?.abort();
    current.current = null;
    lock.current = false;
    setBusy("");
    setScanning(false);
    setAuto(false);
    setMessage(reason);
    go(1);
  }
  async function pick(selected?: File, attachOnly = false) {
    if (!selected || lock.current) return;
    const controller = new AbortController();
    current.current = controller;
    const active = () => current.current === controller && !controller.signal.aborted;
    lock.current = true;
    setScanning(true);
    setSuggested(undefined);
    setError("");
    if (!attachOnly) {
      setAiDraft(undefined);
      setDraft(empty);
      setAuto(false);
      setMarks({});
      setAccepted(false);
      setUncertain([]);
      attach();
    }
    let hasImage = false;
    try {
      if (attachOnly) {
        setBusy("증빙 사진을 준비하고 있어요…");
        const blob = await jpeg(await decode(selected));
        if (active()) {
          attach(blob);
          setAiDraft(undefined);
          setAuto(false);
          setUncertain([]);
          setMarks({});
          setMessage("사진을 첨부했어요. 입력한 내용을 사진과 대조해 주세요.");
        }
        return;
      }
      const ai = await scanReceipt(
        selected,
        controller.signal,
        (t) => {
          if (active()) setBusy(t);
        },
        (blob) => {
          if (active()) {
            attach(blob);
            hasImage = true;
          }
        },
      );
      if (!active()) return;
      const partial = !ai.draft.total || !!ai.alternative;
      setSuggested(ai.alternative);
      setDraft(ai.draft);
      setAiDraft(ai.draft);
      setExpanded(extraKeys.some((k) => !!ai.draft[k]) || !!ai.draft.pointMode);
      setUncertain(ai.uncertain);
      setAuto(!partial);
      const tilt = ai.tilt ? "기울기 " + Math.abs(ai.tilt).toFixed(1) + "° 보정 · " : "";
      setMessage(
        tilt +
          ai.source +
          " 판독. " +
          (ai.soft ? "글자가 흐려요. " : "") +
          (partial
            ? "총액을 확인할 수 없어 직접 입력으로 전환했어요. 읽은 값은 남겨 두었어요."
            : "영수증과 대조하고 빈칸을 채워 주세요."),
      );
      go(1);
    } catch {
      if (!active()) return;
      if (attachOnly) {
        setError("사진을 열 수 없어요. 다른 사진을 선택하거나 사진 없이 계속하세요.");
        return;
      }
      setAuto(false);
      setMessage(
        hasImage
          ? "보정 또는 인식에 실패해 직접 입력으로 전환했어요. 사진을 참고하거나 다시 촬영하세요."
          : "사진을 열 수 없어 직접 입력으로 전환했어요. 다른 사진을 첨부할 수 있어요.",
      );
      go(1);
    } finally {
      if (active()) {
        current.current = null;
        lock.current = false;
        setBusy("");
        setScanning(false);
      }
    }
  }
  async function register() {
    if (!person || pending.length || lock.current || step !== 2 || (review && !accepted)) return;
    lock.current = true;
    setBusy("등록 중…");
    setError("");
    try {
      const proof = photo ? await upload(photo) : { entryMode: "manual" as const };
      const receiptId = await save({
        ...proof,
        ...fields(draft),
        employeeId: person.id,
        accountCode: account,
        subAccountCode: sub || undefined,
        projectId: project,
        companions: guests,
        regionCity: draft.regionCity?.trim() || undefined,
        aiRaw: mobileReview(aiDraft, draft, person.id),
      });
      // 같은 탭에서 내 내역으로 이어질 때 복합 사원 ID(이름 포함)를 직접 저장하지 않는다.
      try {
        sessionStorage.setItem("ax-last-receipt", receiptId);
      } catch {
        // 브라우저 저장소가 차단돼도 등록은 완료됐다.
      }
      go(3);
      attach();
    } catch (e) {
      setError(
        e instanceof Error && e.message === "409"
          ? "이미 등록된 영수증이에요. 내역을 확인해 주세요."
          : e instanceof Error && e.message === "payment-not-saved"
            ? "영수증이 등록됐지만 추가 금액 저장을 확인하지 못했어요. 재등록하지 말고 내역을 확인해 주세요."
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
      <div key={k} className={s.field}>
        <label htmlFor={"entry-" + k} className={s.fieldTitle}>
          <span>
            {labels[k]}
            {k === "approvalNo" && pointsOnly(draft) && " (선택)"}
            {fromAi(k) && <small className={s.aiTag}>{edited(k) ? "사원 수정" : "AI 입력"}</small>}
            {maybe && !checked(marks, draft, k) && <small className={s.flag}> 판독 주의</small>}
          </span>
        </label>
        <div className={s.entry}>
          <input
            id={"entry-" + k}
            aria-label={labels[k]}
            onClick={() => mark(k)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                mark(k);
              }
            }}
            className={maybe ? s.uncertain : undefined}
            autoComplete="off"
            onPaste={(e) => {
              if (k !== "paidAt" && sensitive(e.clipboardData.getData("text"))) {
                e.preventDefault();
                setError("카드 정보로 보이는 내용은 붙여넣을 수 없어요.");
              }
            }}
            required={!(k in extraLabels) && !(k === "approvalNo" && pointsOnly(draft))}
            type={k === "paidAt" ? "date" : "text"}
            value={draft[k] ?? ""}
            inputMode={money.has(k) || k === "bizNo" ? "numeric" : "text"}
            maxLength={money.has(k) ? 16 : k === "bizNo" ? 10 : k === "approvalNo" ? 12 : 100}
            placeholder={
              k in extraLabels
                ? "미표기 시 빈칸"
                : money.has(k)
                  ? "금액 입력"
                  : k === "bizNo"
                    ? "숫자 10자리"
                    : labels[k] + " 입력"
            }
            onChange={(e) => {
              let v = e.target.value;
              if (money.has(k) || k === "bizNo") {
                v = v.replace(/[\s,원]/g, "");
                if (k === "bizNo") v = v.replace(/-/g, "");
                if (k === "pointsUsed" || k === "couponDiscount") v = v.replace(/^[-−]/, "");
                if (!/^\d{0,10}$/.test(v)) return;
              }
              if (k !== "paidAt" && sensitive(v)) {
                setError("카드번호와 소유자 정보는 입력할 수 없어요.");
                return;
              }
              const next = { ...draft, [k]: v };
              if (k === "pointsUsed")
                next.pointMode = Number(v) > 0 ? (draft.pointMode ?? "review") : undefined;
              setDraft(next);
              if (money.has(k)) setSuggested(undefined);
              mark(k, v);
              if (k === "pointsUsed") mark("pointMode", "");
              setUncertain(uncertain.filter((a) => a !== k));
              setError("");
            }}
          />
          {checkButton(k)}
        </div>
        {edited(k) && <small className={s.reviewNote}>{originLabel(k)}</small>}
      </div>
    );
  }
  const cameraButton = (
    <button type="button" className={s.primary} onClick={() => camera.current?.click()} disabled={!!busy}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 6h3l2-3h6l2 3h3q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2Z" />
        <circle cx="12" cy="13" r="4" />
      </svg>
      AI 스캔으로 자동 입력
    </button>
  );
  return (
    <main className={s.mobile} lang="ko">
      <input
        hidden
        type="file"
        ref={camera}
        capture="environment"
        accept="image/*"
        aria-label="카메라"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        ref={album}
        accept="image/*"
        aria-label="앨범 사진"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        hidden
        type="file"
        ref={attachment}
        accept="image/*"
        aria-label="증빙 사진만 첨부"
        onChange={(e) => {
          void pick(e.target.files?.[0], true);
          e.target.value = "";
        }}
      />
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
        <section className={`${s.card} ${s.bottom}`}>
          <h1>영수증을 어떻게 등록할까요?</h1>
          <span className={s.grow} />
          {cameraButton}
          <button type="button" className={s.secondary} onClick={() => manual()} disabled={!!busy}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14 5l5 5M3 21l5-1L21 7a2 2 0 00-5-5L3 15zM13 21h8" />
            </svg>
            직접 입력
          </button>
          <button type="button" className={s.link} onClick={() => album.current?.click()} disabled={!!busy}>
            앨범 사진으로 스캔
          </button>
          <small>카드번호·소유자 이름은 등록 항목에서 제외해요.</small>
        </section>
      )}
      {step === 1 && (
        <form
          noValidate
          inert={scanning}
          onSubmit={(e) => {
            e.preventDefault();
            const problem = issue(draft);
            if (problem) setError(problem);
            else if (pending.length) {
              const k = pending[0];
              if (k in extraLabels || k === "pointMode") setExpanded(true);
              setError(confirmLabels[k] + " 항목을 터치해 확인하세요.");
              requestAnimationFrame(() =>
                document
                  .getElementById("entry-" + k)
                  ?.scrollIntoView({ block: "center", behavior: "smooth" }),
              );
            } else if (!person) setError("조직도에서 등록 사원을 선택해 주세요.");
            else if (!account || (parts.length > 0 && !sub) || !project)
              setError("계정과목, 세부계정과 프로젝트를 확인해 주세요.");
            else if (
              !projects.some((p) => p.id === project) ||
              !accounts.some((a) => a.id === account && !a.parent) ||
              (parts.length > 0 && !parts.some((a) => a.id === sub))
            )
              setError("사용 목적과 프로젝트를 다시 선택해 주세요.");
            else {
              setAccepted(false);
              go(2);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
          }}
        >
          <section className={s.card}>
            <h1>{auto ? "AI 스캔 결과" : "직접 입력"}</h1>
            <p className={s.hint}>{message}</p>
            {preview && (
              <button type="button" className={s.thumbButton} onClick={() => setZoom(true)} aria-label="촬영한 영수증 크게 보기">
                {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
                <img src={preview} alt="촬영한 영수증" className={s.thumb} />
              </button>
            )}
            <div className={s.progress}>
              <div>
                <strong>영수증 항목 확인</strong>
                <b>
                  {needed.length - pending.length} / {needed.length}
                </b>
              </div>
              <progress aria-label="확인 완료" value={needed.length - pending.length} max={needed.length} />
              <small>입력란이나 오른쪽 원을 터치해 확인</small>
            </div>
            {basicKeys.slice(0, 4).map(field)}
            <div className={s.field}>
              <label htmlFor="entry-regionCity" className={s.fieldTitle}>지역 (시·군, 선택)</label>
              <div className={s.entry}>
                <input id="entry-regionCity" type="text" maxLength={20} autoComplete="off"
                  placeholder="예시 청주시" value={draft.regionCity ?? ""}
                  onClick={() => mark("regionCity")}
                  onChange={(e) => {
                    const regionCity = e.target.value;
                    if (sensitive(regionCity)) return;
                    setDraft({ ...draft, regionCity });
                    mark("regionCity", regionCity);
                  }}
                />
                {checkButton("regionCity")}
              </div>
            </div>
          </section>
          <section className={s.card}>
            <h2>
              결제 금액 <small>원 단위</small>
            </h2>
            <small>할인 후 합계 (포인트 결제분 포함)</small>
            {field("total")}
            {suggested != null && (
              <div className={s.review}>
                <p>세부 금액과 결제수단 합계가 모두 {won(suggested)}이에요. 영수증 합계와 대조하세요.</p>
                <button
                  type="button"
                  className={s.link}
                  onClick={() => {
                    setDraft({ ...draft, total: String(suggested) });
                    mark("total", String(suggested));
                    setSuggested(undefined);
                  }}
                >
                  {won(suggested)}으로 확인
                </button>
              </div>
            )}
            {basicKeys.slice(5).map(field)}
            <small>봉투값은 면세·부가세 제외 금액에 포함하세요. 보증금은 아래에 따로 입력하세요.</small>
            <details className={s.extra} open={expanded} onToggle={(e) => setExpanded(e.currentTarget.open)}>
              <summary>포인트 · 쿠폰 · 보증금 {showExtra ? "확인" : "입력"}</summary>
              <div className={s.stack}>
                <small>
                  적립·잔액은 제외하고 사용액만 원 단위로 입력하세요. 이미 적용된 할인은 다시 빼지 않아요.
                </small>
                {field("pointsUsed")}
                {!draft.pointsUsed && (
                  <label className={s.check}>
                    <input
                      type="checkbox"
                      checked={draft.pointMode === "review"}
                      onChange={(e) =>
                        setDraft({ ...draft, pointMode: e.target.checked ? "review" : undefined })
                      }
                    />
                    포인트를 썼지만 사용액을 읽을 수 없어요.
                  </label>
                )}
                {Number(draft.pointsUsed) > 0 && (
                  <div className={s.field}>
                    <label htmlFor="entry-pointMode">포인트 적용 방식</label>
                    <div className={s.entry}>
                      <select
                        id="entry-pointMode"
                        value={payment.pointMode ?? "review"}
                        onClick={() => mark("pointMode")}
                        onChange={(e) => {
                          const mode = e.target.value;
                          if (isMode(mode)) {
                            setDraft({ ...draft, pointMode: mode });
                            mark("pointMode", mode);
                          }
                        }}
                      >
                        {Object.entries(modeNames).map(([v, n]) => (
                          <option key={v} value={v}>
                            {n}
                          </option>
                        ))}
                      </select>
                      {checkButton("pointMode")}
                    </div>
                  </div>
                )}
                {extraKeys.slice(1).map(field)}
                {complete && sum !== null && (
                  <div className={s.breakdown}>
                    <span>세부 금액 합계</span>
                    <strong>{won(sum)}</strong>
                    {payment.pointMode === "split" && payment.cardPaid != null && (
                      <>
                        <span>카드 + 포인트</span>
                        <strong>{won(payment.cardPaid + (payment.pointsUsed ?? 0))}</strong>
                      </>
                    )}
                  </div>
                )}
              </div>
            </details>
            {complete && paymentNote}
            <div className={s.cost}>
              <div>
                비용처리 금액{complete && review ? " (임시)" : ""}
                <small>총 결제금액 − 부가세</small>
              </div>
              <strong>{cost === null ? "—" : won(cost)}</strong>
              <Tick
                active={checked(marks, draft, "total") && checked(marks, draft, "vat") && cost !== null}
              />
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
            <label>프로젝트명·번호 검색
              <input value={projectQuery} maxLength={50} placeholder="두 글자 이상 입력" onChange={e => setProjectQuery(e.target.value)}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (!projectSearching) void searchProjects(); } }} />
            </label>
            <button type="button" className={s.secondary} onClick={searchProjects} disabled={projectSearching}>{projectSearching ? "검색 중…" : "프로젝트 검색"}</button>
            {projectSearchMessage && <small role="status">{projectSearchMessage}</small>}
            <Select label="프로젝트" rows={projects} value={project} change={setProject} />
          </section>
          <div className={s.pair}>
            <button
              type="button"
              className={s.secondary}
              disabled={!!busy}
              onClick={() => camera.current?.click()}
            >
              {preview ? "다시 스캔" : "AI 스캔"}
            </button>
            <button
              type="button"
              className={s.secondary}
              disabled={!!busy}
              onClick={() => attachment.current?.click()}
            >
              {preview ? "사진 교체" : "사진만 첨부"}
            </button>
          </div>
          {preview && (
            <button
              type="button"
              className={s.link}
              onClick={() => {
                attach();
                setMessage("사진을 제외했어요. 입력한 정보는 유지됩니다.");
                setAuto(false);
              }}
            >
              사진 제외
            </button>
          )}
          <button className={s.primary} disabled={!!busy}>
            등록 내용 확인{pending.length > 0 ? " · " + pending.length + "개 남음" : ""}
          </button>
          <button
            className={s.secondary}
            type="button"
            onClick={() => {
              go(0);
            }}
          >
            등록 방법 다시 선택
          </button>
        </form>
      )}
      {step === 2 && person && (
        <section className={s.card}>
          <h1>등록 전 최종 확인</h1>
          <p className={s.hint}>
            {photo
              ? "가리지 않은 영수증 사진을 비공개로 첨부합니다."
              : "사진 없이 등록해요. 증빙 확인이 필요합니다."}
          </p>
          <dl>
            {keys
              .filter((k) => draft[k])
              .map((k) => (
                <div key={k}>
                  <dt>{labels[k]}</dt>
                  <dd>
                    {money.has(k) ? won(Number(draft[k])) : draft[k]}
                    <small>{originLabel(k)}</small>
                  </dd>
                </div>
              ))}
            {draft.regionCity?.trim() && (
              <div>
                <dt>지역</dt>
                <dd>{draft.regionCity}</dd>
              </div>
            )}
            {payment.pointMode && (
              <div>
                <dt>포인트 적용 방식</dt>
                <dd>{modeNames[payment.pointMode]}</dd>
              </div>
            )}
            <div className={s.cost}>
              <dt>비용처리 금액{review ? " (임시)" : ""}</dt>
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
          {paymentNote}
          {review && (
            <label className={s.check}>
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              금액을 대조했고 재무팀 확인 대상으로 등록합니다.
            </label>
          )}
          <button className={s.primary} disabled={!!busy || (!!review && !accepted)} onClick={register}>
            {review ? "확인 필요로 등록" : "확인 후 등록"}
          </button>
          <button className={s.secondary} disabled={!!busy} onClick={() => go(1)}>
            수정하기
          </button>
        </section>
      )}
      {step === 3 && (
        <section className={s.card}>
          <div className={s.center}>
            <h1>영수증을 등록했어요</h1>
            {review && <p>재무팀 확인 대상으로 표시했어요.</p>}
            <p>
              {draft.vendor} · {won(Number(draft.total))}
            </p>
          </div>
          <a className={s.primary} href="/m/new">
            새 영수증 등록
          </a>
        </section>
      )}
      {zoom && preview && (
        <div className={s.backdrop} onClick={() => setZoom(false)}>
          <div className={s.modal} role="dialog" aria-modal="true" aria-label="영수증 원본" onClick={(e) => e.stopPropagation()}>
            <div className={s.modalHead}>
              <h2>영수증 원본</h2>
              <button type="button" className={s.secondary} onClick={() => setZoom(false)}>닫기</button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview */}
            <img src={preview} alt="기기에서 확인하는 영수증 전체" />
          </div>
        </div>
      )}
      {busy && (
        <div className={s.busy} role="status">
          {busy}
          {scanning && (
            <button
              className={s.secondary}
              type="button"
              onClick={() => manual("스캔을 중단했어요. 직접 입력해 주세요.")}
            >
              직접 입력으로 전환
            </button>
          )}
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
