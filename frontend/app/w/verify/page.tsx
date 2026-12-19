'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { isMock } from '../_lib/data';
import { won } from '../_lib/format';
import { StatusBar, type Part } from '../_ui/StatusBar';
import { ImageModal } from '../_ui/parts';
import { engineHealth, imageUrl, runVerify, type EngineResult, type Item, type Verdict } from './engine';
import { SAMPLE } from './sample';

// 재무팀: ERP 전표 엑셀 1개 + 영수증 원본 파일 여러 개 → 거래별 판정과 근거
const TABS: Verdict[] = ['불일치', '확인 필요', '일치'];
const TONE: Record<Verdict, string> = { 일치: 'ax-badge-success', 불일치: 'ax-badge-danger', '확인 필요': 'ax-badge-warning' };
const CHART: Record<Verdict, Part<Verdict>['tone']> = { 일치: 'success', 불일치: 'danger', '확인 필요': 'warning' };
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
    <div className="ax-detail" id="detail" tabIndex={-1}>
      <section className="ax-panel">
        <div className="ax-section-head"><h2 className="ax-h2">영수증 원본</h2></div>
        {src ? (
          <button className="ax-zoom" aria-label="영수증 원본 확대" onClick={() => onZoom(src)}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt="영수증 원본" className="ax-thumb" />
          </button>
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
          {r?.tax_free ? <><dt>면세 금액</dt><dd className="ax-num">{won(r.tax_free)}원</dd></> : null}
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
            <table className="ax-table ax-compare is-small">
              <thead><tr><th>항목</th><th className="r">ERP 전표</th><th className="r">영수증</th><th>판정</th></tr></thead>
              <tbody>
                {COMPARED.map((name) => {
                  const s = fieldState(row, name);
                  const align = name === '거래처' ? '' : name === '결제일' ? 'ax-num' : 'r';
                  return (
                    <Fragment key={name}>
                      <tr className={s.tone}>
                        <td>{name}</td><td data-label="ERP 전표" className={align}>{values[name][0]}</td><td data-label="영수증" className={align}>{values[name][1]}</td>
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

function FileField({ label, hint, files, children }: { label: string; hint: string; files: File[]; children: React.ReactNode }) {
  return (
    <label>
      <span className="ax-label">{label}<span className="ax-hint">{hint}</span></span>
      <span className="ax-input ax-file">
        {children}
        <span className="ax-btn ax-btn-secondary">파일 선택</span>
        <span className="ax-filename" title={files.map((f) => f.name).join('\n')}>{files[0]?.name ?? '선택한 파일 없음'}</span>
        {files.length > 1 && <span>외 {files.length - 1}개</span>}
      </span>
    </label>
  );
}

export default function VerifyPage() {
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
    check();
    if (isMock()) show(SAMPLE, true);
    return () => abort.current?.abort();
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
    if (!erp || !receipts.length) return;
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

  function pick(key: string) {
    setPicked(key);
    requestAnimationFrame(() => {
      const detail = document.getElementById('detail');
      detail?.focus({ preventScroll: true });
      detail?.scrollIntoView({ block: 'start' });
    });
  }

  return (
    <div className="ax-stack">
      <header className="ax-page-head">
          <h1 className="ax-h1">전표 검증</h1>
          <span className={`ax-badge ${online ? 'ax-badge-success' : online === false ? 'ax-badge-danger' : 'ax-badge-neutral'}`}>
            {online ? '검증 서버 연결됨' : online === false ? '검증 서버 미연결' : '검증 서버 확인 중'}
          </span>
      </header>
      <section className="ax-panel">
        <div className="ax-section-head">
          <h2 className="ax-h2 ax-grow">전표와 영수증</h2>
          {busy && <button className="ax-btn ax-btn-secondary" onClick={() => abort.current?.abort()}>취소</button>}
          <button className="ax-btn ax-btn-primary" onClick={start} disabled={busy || !erp || !receipts.length}>{busy ? `검증 중 ${seconds}초` : '검증 시작'}</button>
        </div>
        {online === false && (
          <div className="ax-alert ax-alert-info" style={{ marginBottom: 16 }}>
            <span>재무팀 PC의 검증 서버를 확인해 주세요.</span>
            <span style={{ flex: 1 }} />
            <button className="ax-btn ax-btn-secondary" onClick={check}>다시 연결</button>
            <button className="ax-btn ax-btn-secondary" onClick={() => show(SAMPLE, true)}>예시 결과 보기</button>
          </div>
        )}
        <div className="ax-files">
          <FileField label="ERP 전표" hint="XLSX 1개" files={erp ? [erp] : []}>
            <input type="file" accept=".xlsx" aria-label="ERP 전표" disabled={busy} onChange={(e) => setErp(e.target.files?.[0] ?? null)} />
          </FileField>
          <FileField label="영수증 원본" hint="PDF · PPTX · XLSX 복수 선택 / 파일명에 [전표번호]" files={receipts}>
            <input type="file" accept=".pdf,.pptx,.xlsx" aria-label="영수증 원본" multiple disabled={busy} onChange={(e) => chooseReceipts(e.target.files)} />
          </FileField>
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
          {sample && <div className="ax-alert ax-alert-warning"><strong>예시 결과</strong><span>화면 설명용으로 지어낸 데이터입니다. 실제 검증 결과가 아닙니다.</span></div>}
          {warnings.map((w) => <div key={w} className="ax-alert ax-alert-warning">{w}</div>)}
          {noFile.length > 0 && <div className="ax-alert ax-alert-info">영수증 파일을 올리지 않아 검증하지 않은 전표 {noFile.length}개: {noFile.join(', ')}</div>}

          <section className="ax-panel">
            <StatusBar<Verdict>
              title="전체 거래" total={rows.length} active={tab}
              onPick={(t) => { setTab(t); setPicked(null); }}
              parts={TABS.map((key) => ({ key, label: key, count: result.summary[key], tone: CHART[key] }))}
            />
            <div className="ax-table-wrap">
              <table className="ax-table ax-entries" aria-label="전표 검증 결과">
                <thead><tr><th>판정</th><th>전표행번호</th><th>결제일</th><th>거래처</th><th className="r">전표 금액</th><th className="r">영수증 금액</th><th>사유</th></tr></thead>
                <tbody>
                  {shown.map((r) => (
                    <tr key={r.key} tabIndex={0} className={`is-link${picked === r.key ? ' is-selected' : ''}`} onClick={() => pick(r.key)} aria-selected={picked === r.key} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(r.key); } }}>
                      <td className="ax-state"><span className={`ax-badge ${TONE[r.status]}`}>{r.status}</span></td>
                      <td data-label="전표행번호" className="ax-num ax-strong">{rowNo(r) ?? `${r.voucher ?? '번호 없음'} (전표 없음)`}</td>
                      <td data-label="결제일" className="ax-num">{r.tx_data?.date ?? r.receipt_data?.pay_date ?? '-'}</td>
                      <td className="ax-vendor">{r.tx_data?.vendor ?? r.receipt_data?.vendor ?? '-'}</td>
                      <td data-label="전표 금액" className="r">{won(r.tx_data?.total)}</td>
                      <td data-label="영수증 금액" className="r">{won(r.receipt_data?.total)}</td>
                      <td data-label="사유" className="wrap ax-reason">{reasonOf(r)}</td>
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
