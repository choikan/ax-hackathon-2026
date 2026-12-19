'use client';

export type Part<K extends string> = { key: K; label: string; count: number; tone: 'danger' | 'warning' | 'success' | 'neutral' };

/** 전체 건수와 상태별 비율을 한 줄로 보여 준다. 누르면 그 상태의 목록으로 바뀐다 */
export function StatusBar<K extends string>({ title, total, parts, active, onPick }: { title: string; total: number | null; parts: Part<K>[]; active: K; onPick: (key: K) => void }) {
  return (
    <section className="ax-panel ax-status" aria-label="상태별 건수">
      <div className="ax-status-total">
        <span className="ax-metric-label">{title}</span>
        <span className="ax-metric-value">{total ?? '-'}<small>건</small></span>
      </div>
      <div className="ax-status-body">
        <div className="ax-status-track" aria-hidden="true">
          {total ? parts.filter((p) => p.count > 0).map((p) => <span key={p.key} className={`is-${p.tone}`} style={{ flexGrow: p.count }} />) : null}
        </div>
        <div className="ax-status-legend" role="tablist" aria-label="상태 선택">
          {parts.map((p) => (
            <button key={p.key} type="button" role="tab" className={active === p.key ? 'is-active' : ''} aria-selected={active === p.key} onClick={() => onPick(p.key)}>
              <i className={`is-${p.tone}`} />{p.label}<b>{total === null ? '-' : p.count}</b>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
