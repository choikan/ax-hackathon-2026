// 미리 가리거나 줄을 제거하지 않고 기기에서 사진 전체를 한 번 읽는다.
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
export async function scanAll<T>(
  image: HTMLCanvasElement,
  signal: AbortSignal,
  parse: (lines: Line[], readAmount: (line: Line) => Promise<number | undefined>) => Promise<T>,
): Promise<T> {
  let worker: Reader | undefined;
  let stopped = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let fail: () => void;
  const guard = new Promise<never>((_, reject) => {
    fail = () => reject(new Error("local-check-failed"));
    timeout = setTimeout(fail, 45000);
  });
  if (signal.aborted) {
    clearTimeout(timeout);
    throw new Error("aborted");
  }
  const cancel = () => fail();
  signal?.addEventListener("abort", cancel, { once: true });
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
    const lines = await scan(image);
    return parse(lines, async (line) => {
      const { x0, x1, y0, y1 } = line.bbox;
      const w = x1 - x0,
        h = y1 - y0;
      if (w <= 0 || h <= 0 || signal.aborted) return;
      const crop = document.createElement("canvas");
      const scale = Math.min(3, 64 / h);
      crop.width = Math.ceil(w * scale) + 32;
      crop.height = Math.ceil(h * scale) + 32;
      const ctx = crop.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, crop.width, crop.height);
      ctx.drawImage(image, x0, y0, w, h, 16, 16, w * scale, h * scale);
      await reader.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "0123456789," });
      const digits = (await scan(crop))
        .map((row) => row.text)
        .join("")
        .replace(/[,\s]/g, "");
      return /^\d{1,10}$/.test(digits) ? Number(digits) : undefined;
    });
  };
  try {
    return await Promise.race([job(), guard]);
  } finally {
    signal?.removeEventListener("abort", cancel);
    stopped = true;
    clearTimeout(timeout);
    if (worker) void worker.terminate();
    image.width = 0;
    image.height = 0;
  }
}
