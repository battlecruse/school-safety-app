import { INSPECTION_GUIDE } from "@/data/inspectionGuide";
import { FIELDS } from "./types";

const itemGroup = new Map<string, { id: string; title: string }>();
for (const area of INSPECTION_GUIDE) {
  for (const group of area.groups) {
    for (const item of group.items) itemGroup.set(item.id, { id: group.id, title: group.title });
  }
}

/** 안내서 장소 종류를 통계·담당 분야의 여섯 이름으로 묶습니다. */
const AREA_FIELD: Record<string, (typeof FIELDS)[number]> = {
  교실: "건축",
  관리실: "건축",
  실험실: "설비",
  건축물: "건축",
  놀이시설: "교외시설",
  체육시설: "교외시설",
  통학로: "교외시설",
  통학버스: "교외시설",
  급식실: "설비",
  기숙사: "건축",
  체육관: "건축",
  점검: "건축",
};

const GROUP_FIELD: Record<string, (typeof FIELDS)[number]> = {
  "3.3": "소방",
  "3.4": "전기",
  "3.5": "설비",
  "3.6": "가스",
  "4.1": "교외시설",
  "5.1": "교외시설",
  "5.2": "교외시설",
  "6.1": "설비",
  "6.4": "소방",
};

function knownField(value: string): (typeof FIELDS)[number] | "" {
  return (FIELDS as readonly string[]).includes(value) ? value as (typeof FIELDS)[number] : "";
}

function fieldFromGroup(id: string, title: string): (typeof FIELDS)[number] | "" {
  if (GROUP_FIELD[id]) return GROUP_FIELD[id];
  const named = knownField(title.replace(/분야/g, "").trim());
  if (named) return named;
  if (id.startsWith("1.") || id === "3.1" || id === "3.2" || id === "6.2" || id === "6.3") return "건축";
  if (id.startsWith("2.")) return "설비";
  return "";
}

/**
 * 이미 여섯 분야면 그대로 둡니다. 안내 항목이 있으면 그 절(소방분야 등)을 쓰고,
 * 예전 기록의 장소 종류(건축물, 교실…)는 같은 여섯 분야로 바꿉니다.
 * ‘전체’와 양호 기록은 바꾸지 않습니다.
 */
export function faultFieldName(field: string, guideItemId = "", status = ""): string {
  const trimmed = field.trim();
  if (status === "양호" || trimmed === "전체") return trimmed;
  const known = knownField(trimmed);
  if (known) return known;
  if (guideItemId) {
    const group = itemGroup.get(guideItemId);
    const fromGroup = group ? fieldFromGroup(group.id, group.title) : "";
    if (fromGroup) return fromGroup;
  }
  return AREA_FIELD[trimmed] || trimmed;
}

export function chartField(field: string, guideItemId = ""): (typeof FIELDS)[number] {
  const named = knownField(faultFieldName(field, guideItemId));
  return named || "건축";
}

export function fieldChartCounts(faults: { field: string; guideItemId?: string }[]) {
  const counts = FIELDS.map((field) => ({ field, n: 0 }));
  for (const row of faults) {
    const hit = counts.find((item) => item.field === chartField(row.field, row.guideItemId || ""));
    if (hit) hit.n += 1;
  }
  return counts;
}

export function normalizeFaultRecord<T extends { field: string; guideItemId?: string; status?: string }>(row: T): T {
  const field = faultFieldName(row.field, row.guideItemId || "", row.status || "");
  if (field === row.field) return row;
  return { ...row, field };
}
