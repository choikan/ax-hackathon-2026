import type { MaskedPhoto } from "./privacy";
import { useRef, useState, type PointerEvent } from "react";
import s from "./mobile.module.css";

type Point = { x: number; y: number };
type Box = { x: number; y: number; width: number; height: number };
function box(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}
export async function resize(file: File) {
  if (!file.type.startsWith("image/") || !file.size || file.size > 25 * 1024 * 1024) throw new Error();
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const ratio = Math.min(1, 2000 / Math.max(image.width, image.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.width * ratio);
    canvas.height = Math.round(image.height * ratio);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    image.close();
  }
}

export function Photo({
  photo,
  submit,
  busy,
}: {
  photo: MaskedPhoto;
  submit: (blob: Blob | null) => void;
  busy: boolean;
}) {
  const { canvas: image, hidden } = photo;
  const view = useRef<HTMLCanvasElement>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [drag, setDrag] = useState<Box>();
  const origin = useRef<Point | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * image.width,
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * image.height,
    };
  }
  function draw(canvas: HTMLCanvasElement | null) {
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 0, 0);
    ctx.fillStyle = "#17263d";
    for (const b of drag ? [...boxes, drag] : boxes) ctx.fillRect(b.x, b.y, b.width, b.height);
  }
  return (
    <>
      <p className={s.hint}>
        <strong>기기 내 검사 완료 · {hidden}개 행 가림</strong>
        <br />
        결제 정보로 확인한 줄만 남겼어요. 카드번호나 소유자 이름이 보이면 드래그해 더 가려 주세요.
      </p>
      <canvas
        ref={(node) => {
          view.current = node;
          draw(node);
        }}
        className={s.canvas}
        width={image.width}
        height={image.height}
        aria-label="영수증 미리보기 및 개인정보 가리기"
        onPointerDown={(e) => {
          if (busy || !e.isPrimary) return;
          setConfirmed(false);
          e.currentTarget.setPointerCapture(e.pointerId);
          origin.current = point(e);
        }}
        onPointerMove={(e) => {
          if (origin.current && e.isPrimary) setDrag(box(origin.current, point(e)));
        }}
        onPointerCancel={() => {
          origin.current = null;
          setDrag(undefined);
        }}
        onPointerUp={(e) => {
          if (!origin.current || !e.isPrimary) return;
          const b = box(origin.current, point(e));
          if (b.width > 2 && b.height > 2) setBoxes([...boxes, b]);
          origin.current = null;
          setDrag(undefined);
        }}
      />
      {boxes.length > 0 && (
        <button
          type="button"
          className={s.link}
          disabled={busy}
          onClick={() => {
            setBoxes(boxes.slice(0, -1));
            setConfirmed(false);
          }}
        >
          추가 가리기 취소 ({boxes.length})
        </button>
      )}
      <label className={s.check}>
        <input
          type="checkbox"
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        카드번호와 소유자 정보가 보이지 않아요.
      </label>
      <button
        type="button"
        className={s.primary}
        disabled={!confirmed || busy || !!drag}
        onClick={() => {
          if (!confirmed || busy || drag || origin.current || !view.current) return;
          const ready = view.current;
          setConfirmed(false);
          ready.toBlob(submit, "image/jpeg", 0.92);
        }}
      >
        확인한 사진으로 입력하기
      </button>
    </>
  );
}
