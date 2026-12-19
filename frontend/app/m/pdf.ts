// PDF 영수증의 첫 쪽을 기기 안에서 사진으로 바꾼다. 변환기(pdf.js)는 PDF를 골랐을 때만 불러온다.
type Page = {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: object): { promise: Promise<void> };
};
type Doc = { numPages: number; getPage(n: number): Promise<Page>; destroy(): Promise<void> };
type PdfJs = {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(o: object): { promise: Promise<Doc> };
};
const root = "/pdfjs/";

/** 화면에 그대로 보여 줄 안내가 있는 오류 */
export class PdfError extends Error {}

export const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

export async function pdfToCanvas(file: File, maxSide: number) {
  const url = root + "pdf.min.mjs";
  const pdfjs = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url)) as PdfJs;
  pdfjs.GlobalWorkerOptions.workerSrc = root + "pdf.worker.min.mjs";
  let doc: Doc;
  try {
    doc = await pdfjs.getDocument({
      data: await file.arrayBuffer(),
      cMapUrl: root + "cmaps/",
      cMapPacked: true,
      standardFontDataUrl: root + "standard_fonts/",
      isEvalSupported: false,
    }).promise;
  } catch (e) {
    const locked = e instanceof Error && e.name === "PasswordException";
    throw new PdfError(
      locked
        ? "비밀번호가 걸린 PDF예요. 비밀번호를 풀고 다시 올려 주세요."
        : "PDF를 열 수 없어요. 파일이 손상되지 않았는지 확인해 주세요.",
    );
  }
  try {
    // 일부만 읽고 나머지를 빠뜨리지 않게, 여러 쪽이면 받지 않는다
    if (doc.numPages > 1)
      throw new PdfError(`${doc.numPages}쪽짜리 PDF예요. 영수증 한 장씩, 1쪽짜리 PDF로 올려 주세요.`);
    const page = await doc.getPage(1);
    const size = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(4, maxSide / Math.max(size.width, size.height)) });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const canvasContext = canvas.getContext("2d", { willReadFrequently: true });
    if (!canvasContext) throw new Error("canvas");
    await page.render({ canvasContext, viewport, background: "#fff" }).promise;
    return canvas;
  } finally {
    await doc.destroy();
  }
}
