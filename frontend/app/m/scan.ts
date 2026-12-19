import { scanAll } from "./privacy";
import { decode, preprocess, jpeg } from "./preprocess";
import { readLines, supportedTotal } from "./read-lines";
import { fromAnalysis, type Analysis } from "./receipt";

async function serverEnabled(signal: AbortSignal) {
  try {
    const timeout = AbortSignal.timeout(2500);
    const r = await fetch("/api/analyze", { cache: "no-store", signal: AbortSignal.any([signal, timeout]) });
    return r.ok && (await r.json()).fullScan === true;
  } catch {
    return false;
  }
}
export async function scanReceipt(
  file: File,
  signal: AbortSignal,
  busy: (s: string) => void,
  attach: (blob: Blob) => void,
) {
  busy("사진 방향과 크기를 조정하고 있어요…");
  const image = await decode(file);
  signal.throwIfAborted();
  attach(await jpeg(image));
  signal.throwIfAborted();
  busy("글줄의 기울기와 선명도를 보정하고 있어요…");
  const { canvas, tilt, soft } = preprocess(image);
  image.width = image.height = 0;
  const server = await serverEnabled(signal);
  signal.throwIfAborted();
  const source = server ? "승인된 서버 AI" : "기기 내 OCR";
  busy(source + "로 영수증 전체를 읽고 있어요…");
  let analysis: Analysis;
  if (server) {
    const data = new FormData();
    data.append("file", await jpeg(canvas), "scan.jpg");
    const res = await fetch("/api/analyze", {
      method: "POST",
      body: data,
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(40000)]),
    });
    if (!res.ok) throw new Error("analyze");
    analysis = await res.json();
  } else {
    analysis = await scanAll(canvas, signal, async (lines, readAmount) => {
      const initial = readLines(lines);
      const expected = supportedTotal(initial);
      if (expected) {
        const totalLines = lines.filter((l) => readLines([l]).fields.total != null);
        if (totalLines.length === 1 && (await readAmount(totalLines[0])) === expected) {
          initial.fields.total = expected;
          initial.confidence = { ...initial.confidence, total: 0.5 };
        }
      }
      return initial;
    });
  }
  signal.throwIfAborted();
  const result = fromAnalysis(analysis);
  const alternative = supportedTotal(analysis);
  if (alternative && !result.uncertain.includes("total")) result.uncertain.push("total");
  return { ...result, source, tilt, soft, alternative };
}
