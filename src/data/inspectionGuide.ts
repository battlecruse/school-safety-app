import generated from "./inspectionGuide.generated.json";
import { withBase } from "@/lib/base-path";

/** 안내서 그림. src는 `guide/파일.webp`처럼 basePath 기준 상대 경로입니다. */
export type GuidePhoto = {
  src: string;
  caption: string;
  mark?: "" | "O" | "T" | "X";
  kind?: "photo" | "form";
};

export type GuideItem = {
  id: string;
  title: string;
  checks: string[];
  good: string[];
  mid: string[];
  bad: string[];
  examples: string[];
  /** 비어 있으면 그림 없음. */
  photos: GuidePhoto[];
  /** 안내서에 ◯/△/X 문장이 없을 때 공통 기준을 씁니다. */
  generic?: boolean;
  page?: number;
};

export type GuideGroup = {
  id: string;
  title: string;
  items: GuideItem[];
};

export type GuideArea = {
  id: string;
  title: string;
  groups: GuideGroup[];
};

const GROUP_TITLE: Record<string, string> = { "1.2": "벽체" };

export const GENERIC_MARKS = {
  good: ["이상 없음"],
  mid: ["보통·관리자 확인 필요"],
  bad: ["결함·이상 있음"],
};

export const GUIDE_SOURCE = `출처: ${generated.source}`;

type RawItem = (typeof generated.items)[number];

function marksOf(item: RawItem) {
  const good = (item.criteria?.O || []).map((line) => line.trim()).filter(Boolean);
  const mid = (item.criteria?.T || []).map((line) => line.trim()).filter(Boolean);
  const bad = (item.criteria?.X || []).map((line) => line.trim()).filter(Boolean);
  if (!good.length && !mid.length && !bad.length) return { ...GENERIC_MARKS, generic: true };
  return { good, mid, bad, generic: false };
}

function photosOf(item: RawItem): GuidePhoto[] {
  return (item.photos || []).flatMap((photo) => {
    const src = String(photo.src || "").trim().replace(/^\/+/, "");
    if (!src) return [];
    const mark = photo.mark === "O" || photo.mark === "T" || photo.mark === "X" ? photo.mark : "";
    return [{ src, caption: photo.caption || "", mark, kind: photo.kind === "form" ? "form" as const : "photo" as const }];
  });
}

function buildGuide(): GuideArea[] {
  const areas = new Map<string, GuideArea>();
  for (const raw of generated.items) {
    const areaId = String(raw.areaId);
    const area = areas.get(areaId) || { id: areaId, title: raw.area || generated.areas.find((row) => String(row.id) === areaId)?.name || areaId, groups: [] };
    const groupId = raw.group?.id || "";
    let group = area.groups.find((row) => row.id === groupId);
    if (!group) {
      group = { id: groupId, title: raw.group?.title || GROUP_TITLE[groupId] || "기타", items: [] };
      area.groups.push(group);
    }
    const marks = marksOf(raw);
    const checks = (raw.checks || []).map((line) => line.trim()).filter(Boolean);
    group.items.push({
      id: raw.id,
      title: raw.title,
      checks: checks.length ? checks : [raw.title],
      good: marks.good,
      mid: marks.mid,
      bad: marks.bad,
      examples: [],
      photos: photosOf(raw),
      generic: marks.generic,
      page: raw.page,
    });
    areas.set(areaId, area);
  }
  return [...areas.values()];
}

export const INSPECTION_GUIDE: GuideArea[] = buildGuide();

export const PLACE_GUIDE_OPTIONS = [
  { id: "교실", label: "교실", groups: ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7"] },
  { id: "관리실", label: "관리실", groups: ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7"] },
  { id: "실험실", label: "실험실", groups: ["2.1", "2.2", "2.3"] },
  { id: "건축물", label: "건축물", groups: ["3.1", "3.2", "3.3", "3.4", "3.5", "3.6"] },
  { id: "놀이시설", label: "놀이시설", groups: ["4.1"] },
  { id: "체육시설", label: "체육시설", groups: ["4.1"] },
  { id: "통학로", label: "통학로", groups: ["5.1"] },
  { id: "통학버스", label: "통학버스", groups: ["5.2"] },
  { id: "급식실", label: "급식실", groups: ["6.1", "6.4"] },
  { id: "기숙사", label: "기숙사", groups: ["6.3", "6.4"] },
  { id: "체육관", label: "체육관", groups: ["6.2", "6.4"] },
] as const;

export type PlaceGuideId = (typeof PLACE_GUIDE_OPTIONS)[number]["id"];

export function isPlaceGuideId(value: string): value is PlaceGuideId {
  return PLACE_GUIDE_OPTIONS.some((option) => option.id === value);
}

export function allGuideItems(): GuideItem[] {
  return INSPECTION_GUIDE.flatMap((area) => area.groups.flatMap((group) => group.items));
}

export function guideItemById(id: string) {
  return allGuideItems().find((item) => item.id === id);
}

export function suggestGuideArea(name: string): PlaceGuideId | "" {
  const text = name.replace(/\s+/g, "");
  if (!text) return "";
  const rules: [RegExp, PlaceGuideId][] = [
    [/통학버스|스쿨버스|학교버스/, "통학버스"],
    [/통학로|통학/, "통학로"],
    [/급식|식당|조리/, "급식실"],
    [/기숙/, "기숙사"],
    [/체육관|강당/, "체육관"],
    [/놀이/, "놀이시설"],
    [/과학|실험/, "실험실"],
    [/교무|행정|보건|사무실|관리실/, "관리실"],
    [/화장실|복도|교실|학년|반/, "교실"],
    [/운동장|담장|교문|옹벽|석축|전기실|기계실|옥상|계단/, "건축물"],
    [/체육/, "체육시설"],
  ];
  return rules.find(([pattern]) => pattern.test(text))?.[1] || "";
}

/** 검색어가 있으면 고른 분야 탭이 아니라 안내서 전체를 찾는다. */
export function browseGuideGroups(query: string, areaId: string) {
  const q = query.trim().replace(/\s+/g, "");
  const areas = q ? INSPECTION_GUIDE : INSPECTION_GUIDE.filter((area) => area.id === areaId);
  return areas.flatMap((area) => area.groups.map((group) => ({
    key: `${area.id}-${group.id}`,
    label: q ? `${area.title} · ${group.id} ${group.title}` : `${group.id} ${group.title}`,
    items: group.items.filter((item) => !q || `${item.id} ${item.title} ${item.checks.join(" ")}`.replace(/\s+/g, "").includes(q)),
  }))).filter((group) => group.items.length);
}

export function guideGroupsFor(id: string): GuideGroup[] {
  const option = PLACE_GUIDE_OPTIONS.find((row) => row.id === id);
  if (!option) return [];
  const wanted = new Set<string>(option.groups);
  return INSPECTION_GUIDE.flatMap((area) => area.groups.filter((group) => wanted.has(group.id)));
}

export function guideNote(id: string): string {
  if (id === "체육시설") return "안내서의 이 항목은 어린이놀이시설 서식과 같습니다. 실내 체육관은 점검 분야를 체육관으로 두세요.";
  if (id === "놀이시설") return "초등학교·유치원은 안내서 별첨 서식으로 점검합니다.";
  return "";
}

export function guidePhotoSrc(file: string): string {
  const trimmed = file.trim();
  if (!trimmed) return "";
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  const relative = trimmed.replace(/^public\//, "").replace(/^\/+/, "");
  const underGuide = relative.startsWith("guide/") ? relative : `guide/${relative.replace(/^guide\//, "")}`;
  return withBase(`/${underGuide}`);
}

/**
 * 같은 항목 id의 글·사진을 얹습니다. 모르는 id는 버리고, 항목 구성은 그대로입니다.
 * 사진 한 장은 파일명 문자열이거나 { src|file|path|url, caption? } 입니다.
 */
export function absorbGuideJson(areas: GuideArea[], raw: unknown): GuideArea[] {
  const patches = new Map<string, Partial<GuideItem>>();
  for (const row of collectGuideRows(raw)) {
    const id = textOf(row.id);
    if (!id) continue;
    const patch: Partial<GuideItem> = {};
    const checks = stringList(row.checks);
    const good = stringList(row.good ?? row.ok ?? row.circle);
    const mid = stringList(row.mid ?? row.triangle);
    const bad = stringList(row.bad ?? row.x ?? row.cross);
    const examples = stringList(row.examples);
    const photos = photoList(row.photos ?? row.images ?? row.figures);
    if (checks.length) patch.checks = checks;
    if (good.length) patch.good = good;
    if (mid.length) patch.mid = mid;
    if (bad.length) patch.bad = bad;
    if (examples.length) patch.examples = examples;
    if (photos.length) patch.photos = photos;
    if (Object.keys(patch).length) patches.set(id, patch);
  }
  return areas.map((area) => ({
    ...area,
    groups: area.groups.map((group) => ({
      ...group,
      items: group.items.map((entry) => {
        const patch = patches.get(entry.id);
        return patch ? { ...entry, ...patch } : entry;
      }),
    })),
  }));
}

function collectGuideRows(raw: unknown): Record<string, unknown>[] {
  if (Array.isArray(raw)) return raw.filter(isRecord);
  if (!isRecord(raw)) return [];
  if (Array.isArray(raw.items)) return raw.items.filter(isRecord);
  return Object.entries(raw)
    .filter(([, value]) => isRecord(value))
    .map(([id, value]) => ({ id, ...(value as Record<string, unknown>) }));
}

function photoList(value: unknown): GuidePhoto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry === "string") {
      const src = guidePhotoSrc(entry);
      return src ? [{ src, caption: "" }] : [];
    }
    if (!isRecord(entry)) return [];
    const src = guidePhotoSrc(textOf(entry.src ?? entry.file ?? entry.path ?? entry.url));
    if (!src) return [];
    return [{ src, caption: textOf(entry.caption ?? entry.alt ?? entry.title) }];
  });
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => (typeof entry === "string" ? entry.trim() : "")).filter(Boolean);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
