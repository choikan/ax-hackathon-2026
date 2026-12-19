import { useState } from "react";
import s from "./mobile.module.css";

/** 긴 변 2,000px 이하의 새 JPEG로 만든다. 촬영 방향을 바로잡고 위치 정보(EXIF)는 빠진다 */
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
  photo: HTMLCanvasElement;
  submit: (blob: Blob | null) => void;
  busy: boolean;
}) {
  const [sent, setSent] = useState(false);
  return (
    <>
      <p className={s.hint}>글자가 흐리거나 잘렸으면 다시 찍어 주세요.</p>
      <canvas
        ref={(node) => node?.getContext("2d")?.drawImage(photo, 0, 0)}
        className={s.canvas}
        style={{ touchAction: "auto", cursor: "default" }}
        width={photo.width}
        height={photo.height}
        aria-label="영수증 미리보기"
      />
      <button
        type="button"
        className={s.primary}
        disabled={busy || sent}
        onClick={() => {
          setSent(true);
          photo.toBlob(
            (blob) => {
              setSent(false);
              submit(blob);
            },
            "image/jpeg",
            0.92,
          );
        }}
      >
        이 사진으로 입력하기
      </button>
    </>
  );
}
