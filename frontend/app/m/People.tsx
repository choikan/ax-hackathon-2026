import { sensitive } from "./privacy";
import { useEffect, useState } from "react";
import { employeeLabel, lookup, type Guest, type Option } from "./receipt";
import s from "./mobile.module.css";

export function guestLabel(g: Guest) {
  return "externalName" in g ? g.externalName.slice(0, 1) + "** · 외부" : g.employeeName.slice(0, 1) + "**";
}

export function People({
  person,
  setPerson,
  guests,
  setGuests,
}: {
  person?: Option;
  setPerson: (v?: Option) => void;
  guests: Guest[];
  setGuests: (v: Guest[]) => void;
}) {
  const [q, search] = useState("");
  const [rows, setRows] = useState<Option[]>([]);
  const [message, note] = useState("");
  const [outside, setOutside] = useState("");
  const [mode, setMode] = useState<"internal" | "external">("internal");
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!q.trim()) return;
      try {
        const list = await lookup("employees", q.trim());
        if (cancelled) return;
        const available = list.filter(
          (row) => row.id !== person?.id && !guests.some((g) => "employeeId" in g && g.employeeId === row.id),
        );
        setRows(available);
        note(available.length ? "" : "선택 가능한 사원이 없어요.");
      } catch {
        if (!cancelled) note("조직도를 불러오지 못했어요. 다시 검색해 주세요.");
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      cancelled = true;
    };
  }, [q, person, guests]);
  function reset(value = "") {
    search(value);
    setRows([]);
    note(value.trim() ? "검색 중…" : "");
  }
  const finder = (
    <>
      <label htmlFor="person-search">{person ? "동반 사원 검색" : "등록 사원 검색"}</label>
      <input
        id="person-search"
        aria-label={person ? "동반 사원 검색" : "등록 사원 검색"}
        value={q}
        placeholder="이름 또는 부서 두 글자 이상"
        autoComplete="off"
        onChange={(e) => {
          if (!sensitive(e.target.value)) reset(e.target.value);
        }}
      />
      {message && <small role="status">{message}</small>}
      {rows.map((row) => (
        <button
          key={row.id}
          type="button"
          className={s.option}
          onClick={() => {
            if (!person) setPerson(row);
            else setGuests([...guests, { employeeId: row.id, employeeName: row.name }]);
            reset();
          }}
        >
          {employeeLabel(row)}
        </button>
      ))}
    </>
  );
  return (
    <section className={s.card}>
      <h2>
        등록 사원
        {person && (
          <span className={s.done} aria-label="선택 완료">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12l4 4L19 6" />
            </svg>
          </span>
        )}
      </h2>
      {person ? (
        <div className={s.row}>
          <strong>{employeeLabel(person)}</strong>
          <button
            className={s.link}
            type="button"
            onClick={() => {
              reset();
              setPerson();
            }}
          >
            변경
          </button>
        </div>
      ) : (
        finder
      )}
      {person && (
        <>
          <hr />
          <h2>
            동반 인원 <span>{guests.length}명</span>
          </h2>
          <div className={s.tabs} role="group" aria-label="동반 인원 구분">
            {(["internal", "external"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={s.secondary}
                aria-pressed={mode === m}
                onClick={() => {
                  setMode(m);
                  reset();
                }}
              >
                {m === "internal" ? "사내 검색" : "외부 입력"}
              </button>
            ))}
          </div>
          {mode === "internal" ? (
            finder
          ) : (
            <div>
              <label htmlFor="outside-name">외부 인원 이름</label>
              <div className={s.row}>
                <input
                  id="outside-name"
                  aria-label="외부 인원 이름"
                  value={outside}
                  maxLength={40}
                  placeholder="외부 인원 이름"
                  autoComplete="off"
                  onChange={(e) => {
                    if (!sensitive(e.target.value)) setOutside(e.target.value);
                  }}
                />
                <button
                  type="button"
                  className={s.link}
                  disabled={!outside.trim() || sensitive(outside)}
                  onClick={() => {
                    setGuests([...guests, { externalName: outside.trim() }]);
                    setOutside("");
                  }}
                >
                  추가
                </button>
              </div>
            </div>
          )}
          {guests.map((g, i) => (
            <div key={i} className={s.row}>
              <span className={s.validated}>
                <span className={s.done} aria-label="추가 완료">
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M5 12l4 4L19 6" />
                  </svg>
                </span>
                {guestLabel(g)}
              </span>
              <button
                type="button"
                className={s.link}
                onClick={() => setGuests(guests.filter((_, j) => i !== j))}
              >
                삭제
              </button>
            </div>
          ))}
          <small>본인 포함 총 {guests.length + 1}명</small>
        </>
      )}
    </section>
  );
}
