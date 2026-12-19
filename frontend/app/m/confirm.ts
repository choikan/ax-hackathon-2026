import { keys, labels, pointsOnly, type Draft, type Key } from "./receipt";
import { extraLabels } from "../../lib/domestic";
export type ConfirmKey = Key | "pointMode" | "regionCity";
export const confirmLabels = { ...labels, pointMode: "포인트 적용 방식", regionCity: "지역" };
export type Marks = Partial<Record<ConfirmKey, string>>;
// 체크는 검토한 값에만 연결한다. 빈칸을 누르거나 다른 값으로 자동 교체하면 확인되지 않는다.
export function requiredChecks(d: Draft): ConfirmKey[] {
  const needed: ConfirmKey[] = keys.filter((k) => {
    if (k === "approvalNo" && pointsOnly(d) && !d.approvalNo) return false;
    return !(k in extraLabels) || !!d[k]?.trim();
  });
  if (Number(d.pointsUsed) > 0) needed.push("pointMode");
  if (d.regionCity?.trim()) needed.push("regionCity");
  return needed;
}
export function checked(marks: Marks, d: Draft, k: ConfirmKey) {
  return !!d[k]?.trim() && marks[k] === d[k];
}
