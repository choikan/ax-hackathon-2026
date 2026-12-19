import { isPdf, pdfToCanvas } from "./pdf";
// 기울어진 글줄의 경계가 같은 행에 최대한 모이는 각도를 찾는다.
// 부분 영역을 자르지 않고 회전 후 가장자리까지 포함되도록 캔버스를 넓힌다.
export function estimateTilt(gray: Uint8Array, width: number, height: number) {
  const x: number[] = [],
    y: number[] = [];
  for (let row = 3; row < height - 3; row++) {
    for (let col = 3; col < width - 3; col += 2) {
      const i = row * width + col;
      if (gray[i - width] - gray[i + width] > 34 && gray[i - width] > 100) {
        x.push(col - width / 2);
        y.push(row);
      }
    }
  }
  if (x.length < 55) return 0;
  const hist = new Int32Array(height + width + 4);
  const stride = Math.max(1, Math.ceil(x.length / 18000));
  function score(angle: number) {
    hist.fill(0);
    const slope = Math.tan((angle * Math.PI) / 180);
    for (let i = 0; i < x.length; i += stride) hist[Math.round(y[i] - x[i] * slope + width / 2)]++;
    let sum = 0;
    for (let i = 1; i < hist.length; i++) sum += hist[i] * (hist[i] + hist[i - 1]);
    return sum;
  }
  const start = score(0);
  let best = start,
    angle = 0;
  function probe(a: number) {
    const n = score(a);
    if (n > best) {
      best = n;
      angle = a;
    }
  }
  for (let a = -20; a <= 20; a++) probe(a);
  const center = angle;
  for (let a = -4; a <= 4; a++) probe(center + a * 0.2);
  return best > start * 1.1 && Math.abs(angle) >= 0.4 ? angle : 0;
}

function surface(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("canvas");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  return ctx;
}
function grayscale(data: Uint8ClampedArray) {
  const pixels = new Uint8Array(data.length / 4);
  for (let i = 0; i < pixels.length; i++) {
    const j = 4 * i;
    pixels[i] = (77 * data[j] + 150 * data[j + 1] + 29 * data[j + 2]) >> 8;
  }
  return pixels;
}
export function enhance(gray: Uint8Array, width: number, out: Uint8ClampedArray) {
  const hist = new Uint32Array(256);
  for (const v of gray) hist[v]++;
  function percentile(p: number) {
    let count = 0;
    for (let i = 0; i < 256; i++) if ((count += hist[i]) >= gray.length * p) return i;
    return 255;
  }
  const dark = percentile(0.01),
    light = percentile(0.99);
  const gain = Math.min(1.7, 255 / Math.max(1, light - dark));
  let sharp = 0;
  for (let i = 0; i < gray.length; i++) {
    const v = gray[i];
    let edge = 0;
    if (i >= width && i < gray.length - width && i % width && (i + 1) % width) {
      edge = v - (gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width]) / 4;
      if (Math.abs(edge) > 10) sharp++;
    }
    // 완만한 대비 확장과 비선명 마스크. 이진화로 옅은 숫자를 지우지 않는다.
    const value = 0.35 * v + 0.65 * ((v - dark) * gain) + Math.max(-36, Math.min(36, edge * 1.25));
    const j = i * 4;
    out[j] = out[j + 1] = out[j + 2] = value;
    out[j + 3] = 255;
  }
  return { soft: sharp / gray.length < 0.002, blank: sharp < 15 && light - dark < 12 };
}
export async function decode(file: File) {
  if (!file.size || file.size > 25 * 1024 * 1024) throw new Error("file");
  if (isPdf(file)) return pdfToCanvas(file, 2000);
  if (!file.type.startsWith("image/")) throw new Error("file");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale)),
      h = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = surface(w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    return ctx.canvas;
  } finally {
    bitmap.close();
  }
}
export function preprocess(original: HTMLCanvasElement) {
  const { width: w, height: h } = original;
  const ratio = Math.min(1, 740 / Math.max(w, h));
  const sw = Math.max(1, Math.round(w * ratio)),
    sh = Math.max(1, Math.round(h * ratio));
  const thumb = surface(sw, sh);
  thumb.drawImage(original, 0, 0, sw, sh);
  const tilt = estimateTilt(grayscale(thumb.getImageData(0, 0, sw, sh).data), sw, sh);
  const rad = (-tilt * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad)),
    s = Math.abs(Math.sin(rad));
  const width = Math.ceil(w * c + h * s),
    height = Math.ceil(h * c + w * s);
  const ctx = surface(width, height);
  ctx.translate(width / 2, height / 2);
  ctx.rotate(rad);
  ctx.drawImage(original, -w / 2, -h / 2);
  const frame = ctx.getImageData(0, 0, width, height);
  const quality = enhance(grayscale(frame.data), width, frame.data);
  if (quality.blank) throw new Error("blank");
  ctx.putImageData(frame, 0, 0);
  return { canvas: ctx.canvas, tilt, soft: quality.soft };
}
export function jpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("jpeg"))), "image/jpeg", 0.92),
  );
}
