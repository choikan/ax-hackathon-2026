'use client';

export type Part<K extends string> = { key: K; label: string; count: number; tone: 'danger' | 'warning' | 'success' | 'neutral' };

/** 분포와 필터의 순서를 일치시킨다. 필터를 눌러도 전체 분포는 유지된다. */
export function StatusBar<K extends string>({ title, total, parts, active, onPick }: { title: string; total: number | null; parts: Part<K>[]; active: K; onPick: (key: K) => void }) {
  return (
    <div className="ax-status" role="group" aria-label="상태별 건수">
      <div className="ax-status-total">
        <span className="ax-metric-label">{title}</span>
        <span className="ax-metric-value">{total ?? '–'}<small>건</small></span>
        <div className="ax-status-track" aria-hidden="true">
          {total ? parts.filter((p) => p.count > 0).map((p) => <span key={p.key} className={`is-${p.tone}`} style={{ flexGrow: p.count }} />) : null}
        </div>
      </div>
      <div className="ax-tabs" role="group" aria-label="판정 필터">
        {parts.map((p) => (
          <button key={p.key} type="button" className="ax-tab" aria-pressed={active === p.key} onClick={() => onPick(p.key)}>
            <i aria-hidden="true" className={`is-${p.tone}`} />{p.label}<b>{total === null ? '–' : p.count}</b>
          </button>
        ))}
      </div>
    </div>
  );
}
