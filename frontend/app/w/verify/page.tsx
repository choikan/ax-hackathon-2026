'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { isMock } from '../_lib/data';
import { won } from '../_lib/format';
import { ImageModal } from '../_ui/parts';
import { engineHealth, imageUrl, runVerify, type EngineResult, type Item, type Verdict } from './engine';
import { SAMPLE } from './sample';

// 재무팀: ERP 전표 엑셀 1개 + 영수증 원본 파일 여러 개 → 거래별 판정과 근거
const TABS: Verdict[] = ['불일치', '확인 필요', '일치'];
const TONE: Record<Verdict, string> = { 일치: 'ax-badge-success', 불일치: 'ax-badge-danger', '확인 필요': 'ax-badge-warning' };
const RECEIPT_EXT = /\.(pdf|pptx|xlsx)$/i;

type Row = Item & { key: string; voucher: string | null };

const VOUCHER_RE = /(\d{8}-\d{4})/;
type Pairing = { vouchers: string[]; missing: string[]; orphan: string[]; unnamed: string[]; error?: string };

/** 검증 시작 전 짝 맞추기: 전표 엑셀의 전표번호와 영수증 파일명의 [전표번호]를 미리 맞춰 본다 (엔진과 같은 규칙: 첫 시트, '전표번호' 열) */
async function pairFiles(erp: File, receipts: File[]): Promise<Pairing> {
  const fromName = receipts.map((f) => ({ name: f.name, v: VOUCHER_RE.exec(f.name)?.[1] ?? null }));
  const unnamed = fromName.filter((x) => !x.v).map((x) => x.name);
  try {
    const XLSX = await import('xlsx');
    const wb = XLSX.read(await erp.arrayBuffer(), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1 });
    const col = (rows[0] ?? []).findIndex((h) => String(h ?? '').trim() === '전표번호');
    if (col < 0) return { vouchers: [], missing: [], orphan: [], unnamed, error: '전표 엑셀 첫 시트에서 전표번호 열을 찾지 못했어요. 영수증 파일을 전표 칸에 넣지 않았는지 확인해 주세요.' };
    const vouchers = [...new Set(rows.slice(1).map((r) => VOUCHER_RE.exec(String(r?.[col] ?? ''))?.[1]).filter((v): v is string => !!v))];
    const have = new Set(fromName.map((x) => x.v).filter(Boolean));
    return {
      vouchers,
      missing: vouchers.filter((v) => !have.has(v)),
      orphan: fromName.filter((x) => x.v && !vouchers.includes(x.v)).map((x) => x.name),
      unnamed,
    };
  } catch {
    return { vouchers: [], missing: [], orphan: [], unnamed, error: '전표 엑셀을 읽지 못했어요. 파일이 열리는지 확인해 주세요.' };
  }
}

const num = (v: unknown) => (typeof v === 'number' ? v : null);
const rowNo = (r: Row) => r.tx_data?.cost_row ?? r.tx_data?.vat_row ?? null;
const reasonOf = (r: Row) =>
  r.diffs.map((d) => d.reason ?? `${d.item} ${d.gap !== undefined ? `${won(Math.abs(d.gap))}원 차이` : '다름'}`).join(' · ') || '모든 항목 일치';

/** 비교 항목별 판정. reason이 없는 차이는 값이 다른 것, 있는 차이는 확인 사유나 참고다 */
function fieldState(r: Row, name: string): { text: string; cls: string; reason?: string; tone: string } {
  if (!r.tx_data || !r.receipt_data) return { text: '비교 불가', cls: 'ax-badge-neutral', tone: '' };
  const d = r.diffs.find((x) => x.item === name);
  if (!d) return { text: '일치', cls: 'ax-badge-success', tone: '' };
  if (!d.reason) return { text: '불일치', cls: 'ax-badge-danger', tone: 'is-danger' };
  if (r.status === '확인 필요' && !d.reason.includes('참고') && !d.reason.includes('정상'))
    return { text: '확인 필요', cls: 'ax-badge-warning', reason: d.reason, tone: 'is-warning' };
  return { text: '참고', cls: 'ax-badge-info', reason: d.reason, tone: '' };
}

const COMPARED = ['결제일', '거래처', '결제금액', '과세 공급가액', '부가세'];

function Detail({ row, onZoom }: { row: Row; onZoom: (src: string) => void }) {
  const t = row.tx_data;
  const r = row.receipt_data;
  const src = imageUrl(r);
  const values: Record<string, [string, string]> = {
    결제일: [t?.date ?? '-', r?.pay_date ?? '-'],
    거래처: [t?.vendor ?? '-', r?.vendor || '-'],
    결제금액: [won(t?.total), won(r?.total)],
    '과세 공급가액': [won(num(t?.supply)), won(r?.supply)],
    부가세: [won(t?.vat), won(r?.vat)],
  };
  const others = row.diffs.filter((d) => !COMPARED.includes(d.item));
  return (
    <div className="ax-detail" id="detail">
      <section className="ax-panel">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="영수증 원본" className="ax-thumb" onClick={() => onZoom(src)} />
        ) : (
          <div className="ax-thumb ax-thumb-empty" style={{ aspectRatio: '4 / 3', padding: 16, textAlign: 'center' }}>
            {r ? '표시할 원본 사진이 없습니다. 아래 위치에서 확인해 주세요.' : '연결된 영수증이 없습니다'}
          </div>
        )}
        <dl className="ax-kv">
          <dt>영수증 파일</dt><dd style={{ overflowWrap: 'anywhere' }}>{r?.source ?? '-'}</dd>
          <dt>영수증 위치</dt><dd>{r?.loc ?? '-'}</dd>
          <dt>비용행</dt><dd className="ax-num">{t?.cost_row ?? '-'}</dd>
          <dt>부가세행</dt><dd className="ax-num">{t?.vat_row ?? '없음'}</dd>
          {r && <><dt>면세 금액</dt><dd className="ax-num">{r.tax_free == null ? '판독 불가' : won(r.tax_free) + '원'}</dd></>}
          {r?.bag_fee ? <><dt>봉투값 등</dt><dd className="ax-num">{won(r.bag_fee)}원</dd></> : null}
        </dl>
      </section>
      <div className="ax-stack">
        <section className="ax-panel">
          <div className="ax-section-head">
            <h2 className="ax-h2 ax-grow">{t?.vendor ?? r?.vendor ?? '거래처 없음'}</h2>
            <span className={`ax-badge ${TONE[row.status]}`}>{row.status}</span>
          </div>
          <div className="ax-table-wrap" style={{ maxHeight: 'none' }}>
            <table className="ax-table is-small">
              <thead><tr><th>항목</th><th className="r">ERP 전표</th><th className="r">영수증</th><th>판정</th></tr></thead>
              <tbody>
                {COMPARED.map((name) => {
                  const s = fieldState(row, name);
                  return (
                    <Fragment key={name}>
                      <tr className={s.tone}>
                        <td>{name}</td><td className="r">{values[name][0]}</td><td className="r">{values[name][1]}</td>
                        <td><span className={`ax-badge ${s.cls}`}>{s.text}</span></td>
                      </tr>
                      {s.reason && <tr className={s.tone ? 'ax-cause is-warning' : ''}><td colSpan={4} className="wrap ax-muted">{s.reason}</td></tr>}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {others.map((d, i) => (
            <div key={i} className={`ax-alert ${row.status === '확인 필요' ? 'ax-alert-warning' : 'ax-alert-info'}`} style={{ marginTop: 12 }}>
              <strong>{d.item}</strong><span>{d.reason}</span>
            </div>
          ))}
        </section>
        {row.recommend.length > 0 && (
          <section className="ax-panel">
            <div className="ax-section-head"><h2 className="ax-h2 ax-grow">전표 수정 권장값</h2></div>
            <div className="ax-table-wrap" style={{ maxHeight: 'none' }}>
              <table className="ax-table is-small">
                <thead><tr><th>전표행번호</th><th>열</th><th className="r">지금 값</th><th className="r">권장값</th></tr></thead>
                <tbody>
                  {row.recommend.map((x, i) => (
                    <tr key={i}><td className="ax-num">{x.row}</td><td>{x.col}</td><td className="r">{won(x.from)}</td><td className="r ax-strong">{won(x.to)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export default function VerifyPage() {
  const [demoMode, setDemoMode] = useState<boolean | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [erp, setErp] = useState<File | null>(null);
  const [receipts, setReceipts] = useState<File[]>([]);
  const [result, setResult] = useState<EngineResult | null>(null);
  const [sample, setSample] = useState(false);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Verdict>('불일치');
  const [picked, setPicked] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  useEffect(() => {
    if (!erp || !receipts.length) { setPairing(null); return; }
    let live = true;
    pairFiles(erp, receipts).then((p) => live && setPairing(p));
    return () => { live = false; };
  }, [erp, receipts]);

  const check = () => { setOnline(null); engineHealth().then(setOnline); };
  useEffect(() => {
    let live = true;
    fetch('/api/mode', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(mode => {
      if (!live) return;
      if (mode?.mode === 'private') { setDemoMode(false); check(); if (isMock()) show(SAMPLE, true); }
      else { setDemoMode(true); setOnline(false); show(SAMPLE, true); }
    }).catch(() => { if (live) { setDemoMode(true); setOnline(false); show(SAMPLE, true); } });
    return () => { live = false; abort.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const started = Date.now();
    const id = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(id);
  }, [busy]);

  function show(r: EngineResult, isSample: boolean) {
    setResult(r);
    setSample(isSample);
    // 결과가 나오면 첫 탭(보통 불일치)의 첫 거래 근거를 바로 펼친다
    const first = TABS.find((t) => r.summary[t] > 0) ?? '일치';
    setTab(first);
    let key: string | null = null;
    r.vouchers.some((v, i) => v.items.some((x, j) => (x.status === first ? ((key = `${i}-${j}`), true) : false)));
    setPicked(key);
  }

  async function start() {
    if (demoMode !== false || !erp || !receipts.length) return;
    const c = new AbortController();
    abort.current = c;
    setBusy(true); setSeconds(0); setError(''); setResult(null); setSample(false);
    try {
      show(await runVerify(erp, receipts, c.signal), false);
      setOnline(true);
    } catch (e) {
      if (!c.signal.aborted) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function chooseReceipts(list: FileList | null) {
    const all = [...(list ?? [])];
    const ok = all.filter((f) => RECEIPT_EXT.test(f.name));
    setReceipts(ok);
    setError(ok.length < all.length ? '영수증은 PDF, PPTX, XLSX 파일만 올릴 수 있어요. 다른 파일은 뺐어요.' : '');
  }

  const rows = useMemo<Row[]>(
    () => (result?.vouchers ?? []).flatMap((v, i) => v.items.map((x, j) => ({ ...x, key: `${i}-${j}`, voucher: v.voucher }))),
    [result],
  );
  const shown = rows.filter((r) => r.status === tab);
  const current = rows.find((r) => r.key === picked) ?? null;
  const warnings = (result?.vouchers ?? []).filter((v) => v.items.length > 0).flatMap((v) => (v.warnings ?? []).map((w) => `${v.voucher ?? '번호 없음'}: ${w}`));
  const noFile = (result?.vouchers ?? []).filter((v) => v.items.length === 0).map((v) => v.voucher);

  async function downloadReview() {
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      const changes = rows.flatMap((r) => r.status === '불일치' ? r.recommend.map((x) => ({
        전표번호: r.voucher ?? '', 전표행번호: x.row, 수정항목: x.col, 기존값: x.from, 권장값: x.to,
        근거: x.text, 영수증파일: r.receipt_data?.source ?? '', 영수증위치: r.receipt_data?.loc ?? '',
      })) : []);
      const review = rows.filter((r) => r.status !== '일치').map((r) => ({
        판정: r.status, 전표번호: r.voucher ?? '', 전표행번호: rowNo(r) ?? '',
        사유: reasonOf(r), 영수증파일: r.receipt_data?.source ?? '', 영수증위치: r.receipt_data?.loc ?? '',
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(changes, {
        header: ['전표번호', '전표행번호', '수정항목', '기존값', '권장값', '근거', '영수증파일', '영수증위치'],
      }), '수정 권장값');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(review, {
        header: ['판정', '전표번호', '전표행번호', '사유', '영수증파일', '영수증위치'],
      }), '확인 대상');
      XLSX.writeFile(wb, sample ? '가상예시_전표검토목록.xlsx' : '전표검토목록.xlsx');
    } catch {
      setError('검토 목록을 내보내지 못했어요. 다시 시도해 주세요.');
    }
  }

  function pick(key: string) {
    setPicked(key);
    requestAnimationFrame(() => document.getElementById('detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  return (
    <div className="ax-stack">
      <h1 className="ax-h1">전표 검증</h1>

      <section className="ax-panel">
        <div className="ax-section-head">
          <h2 className="ax-h2">파일 올리기</h2>
          <span className={`ax-badge ${online ? 'ax-badge-success' : online === false ? 'ax-badge-danger' : 'ax-badge-neutral'}`}>
            {online ? '검증 서버 연결됨' : online === false ? '검증 서버 꺼짐' : '검증 서버 확인 중'}
          </span>
          <span className="ax-grow" />
          {busy && <button className="ax-btn ax-btn-secondary" onClick={() => abort.current?.abort()}>취소</button>}
          <button className="ax-btn ax-btn-primary" onClick={start} disabled={busy || demoMode !== false || !erp || !receipts.length}>{busy ? `검증 중 ${seconds}초` : '검증 시작'}</button>
        </div>
        {demoMode === true && <div className="ax-alert ax-alert-warning">공개 체험 환경입니다. 가상 검증 결과를 이용하세요. 실제 원본 파일은 사내 PC에서만 검증할 수 있습니다.</div>}
        {demoMode === false && online === false && (
          <div className="ax-alert ax-alert-info" style={{ marginBottom: 16 }}>
            <span>검증 서버(재무팀 PC)가 꺼져 있어요</span>
            <span style={{ flex: 1 }} />
            <button className="ax-btn ax-btn-secondary" onClick={check}>다시 연결</button>
            <button className="ax-btn ax-btn-secondary" onClick={() => show(SAMPLE, true)}>예시 결과 보기</button>
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
          <label>
            <div className="ax-label">ERP 전표 엑셀 (1개)</div>
            <input className="ax-input" style={{ width: '100%', paddingTop: 7 }} type="file" accept=".xlsx" disabled={busy || demoMode !== false} onChange={(e) => setErp(e.target.files?.[0] ?? null)} />
          </label>
          <label>
            <div className="ax-label">영수증 원본 (파일명에 [전표번호], 여러 개)</div>
            <input className="ax-input" style={{ width: '100%', paddingTop: 7 }} type="file" accept=".pdf,.pptx,.xlsx" multiple disabled={busy || demoMode !== false} onChange={(e) => chooseReceipts(e.target.files)} />
          </label>
        </div>
        {pairing && !busy && (
          <div className={`ax-alert ${pairing.error || pairing.missing.length || pairing.orphan.length ? 'ax-alert-warning' : 'ax-alert-info'}`} style={{ marginTop: 12, flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
            {pairing.error ? (
              <span>{pairing.error}</span>
            ) : (
              <>
                <strong>시작 전 확인 · 전표 {pairing.vouchers.length}건 중 영수증 파일이 있는 전표 {pairing.vouchers.length - pairing.missing.length}건</strong>
                {pairing.missing.length > 0 && <span>영수증 파일이 없는 전표: {pairing.missing.join(', ')} (영수증 누락 의심)</span>}
                {pairing.orphan.length > 0 && <span>전표 엑셀에 없는 번호의 파일: {pairing.orphan.join(', ')}</span>}
              </>
            )}
            {pairing.unnamed.length > 0 && <span>파일명에 전표번호가 없는 파일 {pairing.unnamed.length}개는 금액·날짜로 전표를 찾아 연결해요: {pairing.unnamed.join(', ')}</span>}
          </div>
        )}
      </section>

      {error && <div className="ax-alert ax-alert-danger" role="alert">{error}</div>}

      {result && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <button className="ax-btn ax-btn-secondary" type="button" onClick={downloadReview}>
              {sample ? '가상 예시 검토 목록 내려받기' : '수정 권장·확인 대상 엑셀 내려받기'}
            </button>
            <span className="ax-muted">ERP에는 자동 반영하지 않습니다. 근거 확인 후 수정하세요.</span>
          </div>
          {sample && <div className="ax-alert ax-alert-warning"><strong>예시 결과</strong><span>화면 설명용으로 지어낸 데이터입니다. 실제 검증 결과가 아닙니다.</span></div>}
          <div className="ax-metrics">
            <div className="ax-panel"><div className="ax-metric"><div className="ax-metric-label">전체</div><div className="ax-metric-value">{rows.length}</div></div></div>
            <div className="ax-panel"><div className="ax-metric"><div className="ax-metric-label">일치</div><div className="ax-metric-value is-success">{result.summary['일치']}</div></div></div>
            <div className="ax-panel"><div className="ax-metric"><div className="ax-metric-label">확인 필요</div><div className="ax-metric-value is-warning">{result.summary['확인 필요']}</div></div></div>
            <div className="ax-panel"><div className="ax-metric"><div className="ax-metric-label">불일치</div><div className="ax-metric-value is-danger">{result.summary['불일치']}</div></div></div>
          </div>
          {warnings.map((w) => <div key={w} className="ax-alert ax-alert-warning">{w}</div>)}
          {noFile.length > 0 && <div className="ax-alert ax-alert-info">영수증 파일을 올리지 않아 검증하지 않은 전표 {noFile.length}개: {noFile.join(', ')}</div>}

          <section className="ax-panel">
            <div className="ax-section-head">
              <div className="ax-tabs" role="tablist">
                {TABS.map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t} className={`ax-tab${tab === t ? ' is-active' : ''}`} onClick={() => { setTab(t); setPicked(null); }}>
                    {t} {result.summary[t]}
                  </button>
                ))}
              </div>
            </div>
            <div className="ax-table-wrap">
              <table className="ax-table">
                <thead><tr><th>판정</th><th>전표행번호</th><th>결제일</th><th>거래처</th><th className="r">전표 금액</th><th className="r">영수증 금액</th><th>사유</th></tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.key} tabIndex={0} className={`is-link${picked === r.key ? ' is-selected' : ''}`} onClick={() => pick(r.key)} onKeyDown={(e) => e.key === 'Enter' && pick(r.key)}>
                      <td><span className={`ax-badge ${TONE[r.status]}`}>{r.status}</span></td>
                      <td className="ax-num">{rowNo(r) ?? `${r.voucher ?? '번호 없음'} (전표 없음)`}</td>
                      <td className="ax-num">{r.tx_data?.date ?? r.receipt_data?.pay_date ?? '-'}</td>
                      <td>{r.tx_data?.vendor ?? r.receipt_data?.vendor ?? '-'}</td>
                      <td className="r">{won(r.tx_data?.total)}</td>
                      <td className="r">{won(r.receipt_data?.total)}</td>
                      <td className="wrap" style={{ minWidth: 260 }}>{reasonOf(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shown.length && <div className="ax-empty">{tab} 거래가 없습니다</div>}
            </div>
          </section>
          {current && <Detail row={current} onZoom={setZoom} />}
        </>
      )}
      {zoom && <ImageModal src={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}
