// 모바일 기기에서만 사용하는 판독기다. 서버로 보낼 수 있는 것은 새 캔버스뿐이다.
type Bounds = { x0: number; y0: number; x1: number; y1: number };
type Line = { text: string; bbox: Bounds; confidence: number };
type ReadResult = { data: { blocks: { paragraphs: { lines: Line[] }[] }[] | null } };
type Reader = {
  setParameters(params: Record<string, string>): Promise<unknown>;
  recognize(input: HTMLCanvasElement, options: object, output: object): Promise<ReadResult>;
  terminate(): Promise<unknown>;
};
type Engine = {
  createWorker(langs: string, engine: number, options: object): Promise<Reader>;
};
const root = "/mobile-privacy/";
function engine() {
  return (window as Window & { Tesseract?: Engine }).Tesseract;
}

async function localReader(fail: () => void) {
  if (!engine()) {
    await new Promise<void>((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = root + "tesseract.min.js";
      tag.onload = () => resolve();
      tag.onerror = () => reject(new Error("local-ocr"));
      document.head.appendChild(tag);
    });
  }
  const ocr = engine();
  if (!ocr) throw new Error("local-ocr");
  return ocr.createWorker("kor+eng", 1, {
    workerPath: root + "worker.min.js",
    corePath: root + "tesseract-core-lstm.wasm.js",
    langPath: root.slice(0, -1),
    workerBlobURL: false,
    cacheMethod: "none",
    errorHandler: fail,
  });
}

function compact(value: string) {
  return value
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[\s\u200b-\u200f\u2060\ufeff]/g, "");
}
export function sensitive(value: string) {
  const t = compact(value);
  if (
    /카드(번호|소유|명의|회원|주|성명)|소지자|소유자|명의자|회원명|고객명|성명|대표자|서명|카드주|CARD(NO|NUM|HOLDER|OWNER|#)|HOLDER|NAME|CVC|CVV|유효기간|VALIDTHRU|EXPIRY/.test(
      t,
    )
  )
    return true;
  // 날짜+시각 줄은 숫자가 12자리 넘게 붙어도 카드번호가 아니다. 기울어진 사진에서 라벨이 깨져 읽혀도(예: "HUT:") 날짜로 본다.
  if (
    /^((결제|거래|승인|판매|발행|구입)(일시|일자|일|시간)|날짜|DATE|[^\d]{1,6})?[:：]?(20)?\d{2}[-./년]\d{1,2}[-./월]\d{1,2}일?[(]?\d{1,2}:\d{2}(:\d{2})?\)?$/.test(
      t,
    )
  )
    return false;
  // 인쇄된 별표와 OCR에서 자주 혼동되는 문자도 검사한다.
  const candidate = t
    .replace(/[.\-‐–—_/·:]/g, "")
    .replace(/[OQ]/g, "0")
    .replace(/[IL|]/g, "1");
  return (
    /[0-9X*#●•×□○✱]{12,}/.test(candidate) ||
    /[X*#●•×□○✱]{2,}/.test(candidate) ||
    /\d{4}[^\d]{1,4}\d{4}[^\d]{1,4}\d{4}/.test(t)
  );
}
// 모르는 행은 기본적으로 공개하지 않는다. 승인번호·사업자번호는 별도 형식을 확인한다.
function allowed(line: Line) {
  const t = compact(line.text).replace(/^[|:·]+|[|:·]+$/g, "");
  if (!t || sensitive(t) || !(line.confidence >= 28)) return false;
  if (
    /^(상호명?|거래처명?|가맹점명|매장명|업체명|MERCHANT|STORE)[:：]?[가-힣A-Z0-9().&-]{2,36}$/.test(t)
  )
    return true;
  if (/^(사업자(등록)?(번호)?|사업자NO|BIZ(NO)?|등록번호)[:：#]?\d{3}-?\d{2}-?\d{5}$/.test(t))
    return true;
  if (/^(카드)?(승인(번호|NO|코드)|APPROVAL(NO|CODE)?|AUTH(CODE)?)[:：#]?[A-Z0-9]{4,10}$/.test(t))
    return true;
  if (
    /^((결제|거래|승인|판매|발행|구입)(일시|일자|일|시간)|날짜|DATE)?[:：]?(20)?\d{2}[-./년]\d{1,2}[-./월]\d{1,2}일?([(:]?\d{1,2}:\d{2}(:\d{2})?\)?)?$/.test(
      t,
    )
  )
    return true;
  return (
    /^(과세|면세|비과세|영세|합계|총액|총합계|총결제|결제|받을|판매|청구|승인금액|할인|공급|부가|세액|부가세|봉투|보증금|신용카드|카드결제|TOTAL|SUBTOTAL|VAT|TAX|AMOUNT)(대상|상품|물품|공급|금액|액|합계|가액|세액|금|값|가격|료|가치세|소계|\(원\))*[:：₩W￦]?[0-9,]{1,13}(원|KRW)?$/.test(
      t,
    ) && t.replace(/\D/g, "").length <= 10
  );
}

function project(image: HTMLCanvasElement, lines: Line[]) {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const keep = lines.filter(allowed);
  if (!keep.length) throw new Error("unreadable");
  // 배경과 OCR이 놓친 영역은 복사하지 않는다. 줄 전체 대신 인식한 텍스트의 경계만 사용한다.
  for (const {
    bbox: { x0, y0, x1, y1 },
  } of keep) {
    if (!(x1 > x0 && y1 > y0 && y1 - y0 < canvas.height * 0.2)) continue;
    ctx.drawImage(image, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  }
  // 카드 정보가 같은 줄에서 여러 조각으로 나뉘어 읽혀도 전체 폭을 다시 지운다.
  let hidden = 0;
  const masks: Bounds[] = [];
  for (const line of lines) {
    const { x0, y0, x1, y1 } = line.bbox;
    const pad = Math.max(3, Math.ceil((y1 - y0) * 0.12));
    const privateLine = sensitive(line.text);
    if (privateLine || !keep.includes(line)) {
      ctx.fillStyle = privateLine ? "#213651" : "#eef1f5";
      const box = {
        x0: privateLine ? 0 : x0 - pad,
        y0: y0 - pad,
        x1: privateLine ? canvas.width : x1 + pad,
        y1: y1 + pad,
      };
      ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
      masks.push(box);
      hidden++;
    }
  }
  return { canvas, hidden, masks };
}

// 재검사에서 우리가 칠한 가림 막대를 OCR이 숫자·기호로 잘못 읽는 경우가 있다(예: "~2222000022…").
// 그 안은 원본 픽셀이 없으므로, 줄 영역의 절반 이상이 가림 막대 안이면 재검사 대상에서 뺀다.
function insideMask(line: Line, masks: Bounds[]) {
  const { x0, y0, x1, y1 } = line.bbox;
  const area = Math.max(1, (x1 - x0) * (y1 - y0));
  const covered = masks.reduce((sum, m) => {
    const w = Math.min(x1, m.x1) - Math.max(x0, m.x0);
    const h = Math.min(y1, m.y1) - Math.max(y0, m.y0);
    return sum + (w > 0 && h > 0 ? w * h : 0);
  }, 0);
  return covered / area >= 0.5;
}
export type MaskedPhoto = ReturnType<typeof project>;

export async function protect(image: HTMLCanvasElement): Promise<MaskedPhoto> {
  let worker: Reader | undefined;
  let stopped = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let fail: () => void;
  const guard = new Promise<never>((_, reject) => {
    fail = () => reject(new Error("local-check-failed"));
    timeout = setTimeout(fail, 45000);
  });
  const job = async () => {
    const reader = await localReader(fail);
    if (stopped) {
      await reader.terminate();
      throw new Error("stopped");
    }
    worker = reader;
    await reader.setParameters({ tessedit_pageseg_mode: "6", preserve_interword_spaces: "1" });
    async function scan(input: HTMLCanvasElement) {
      const { data } = await reader.recognize(input, {}, { text: false, blocks: true });
      return (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
    }
    const masked = project(image, await scan(image));
    const remaining = (await scan(masked.canvas)).filter((l) => !insideMask(l, masked.masks));
    if (!remaining.some(allowed) || remaining.some((l) => sensitive(l.text))) throw new Error("check");
    return masked;
  };
  try {
    return await Promise.race([job(), guard]);
  } finally {
    stopped = true;
    clearTimeout(timeout);
    if (worker) void worker.terminate();
    image.width = 0;
    image.height = 0;
  }
}
