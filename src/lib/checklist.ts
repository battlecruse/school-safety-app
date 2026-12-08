import { guideGroupsFor, guideItemById, type GuideItem } from "@/data/inspectionGuide";
import { dutyOwner, type DutyPerson } from "./duty";
import { faultFieldName } from "./fault-field";
import { locText, monthKey } from "./format";
import { monthBounds, placeInspected } from "./inspection-done";
import { clipFixNote, type CheckAnswer, type CheckMark, type Checklist, type CheckPhoto, type Fault, type Location } from "./types";

export type { CheckAnswer, CheckMark, Checklist, CheckPhoto };

const MARKS = new Set(["O", "T", "X"]);

export function skipIds(value: string | undefined) {
  return new Set((value || "").split(",").map((item) => item.trim()).filter(Boolean));
}

export function applicableItems(area: string, skip: string | undefined): GuideItem[] {
  const skipped = skipIds(skip);
  return guideGroupsFor(area).flatMap((group) => group.items.filter((item) => !skipped.has(item.id)));
}

export function answerOf(answers: CheckAnswer[], itemId: string) {
  return answers.find((row) => row.itemId === itemId);
}

export function progressOf(items: GuideItem[], answers: CheckAnswer[]) {
  const done = items.filter((item) => MARKS.has(answerOf(answers, item.id)?.mark || "")).length;
  return { done, total: items.length };
}

export function parseAnswers(raw: string): CheckAnswer[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const item = row as { itemId?: unknown; mark?: unknown; memo?: unknown; spot?: unknown; photos?: unknown };
      const itemId = typeof item.itemId === "string" ? item.itemId.trim() : "";
      if (!itemId) return [];
      const mark = item.mark === "O" || item.mark === "T" || item.mark === "X" ? item.mark : "";
      const photos = Array.isArray(item.photos)
        ? item.photos.flatMap((photo) => {
            if (!photo || typeof photo !== "object") return [];
            const file = photo as { id?: unknown; url?: unknown };
            const id = typeof file.id === "string" ? file.id : "";
            const url = typeof file.url === "string" ? file.url : "";
            if (!id && !url) return [];
            return [{ id, url }];
          })
        : [];
      const spot = typeof item.spot === "string" ? item.spot.trim().slice(0, 40) : "";
      return [{ itemId, mark, memo: typeof item.memo === "string" ? item.memo.slice(0, 80) : "", ...(spot ? { spot } : {}), photos }];
    });
  } catch {
    return [];
  }
}

export function answersJson(answers: CheckAnswer[]) {
  return JSON.stringify(
    answers.map((row) => ({
      itemId: row.itemId,
      mark: row.mark,
      memo: row.memo.slice(0, 80),
      ...(row.spot?.trim() ? { spot: row.spot.trim().slice(0, 40) } : {}),
      photos: row.photos.filter((photo) => photo.id || photo.url).map((photo) => ({ id: photo.id, url: photo.url })),
    })),
  );
}

/** 점검 월은 시트의 UTC 시각이 아니라 화면과 같은 지역 달력으로 맞춘다. */
export function sameChecklistMonth(at: string, ym: string) {
  return monthKey(at) === ym;
}

/** 이미 제출한 점검의 임시 저장은 시트를 되돌리지 않는다. */
export function keepSubmittedDraft(prev: { status: string } | undefined, submit: boolean) {
  return !submit && prev?.status === "제출";
}

export function swipeStep(index: number, count: number, delta: number) {
  if (count <= 0) return 0;
  if (delta > 40) return Math.max(0, index - 1);
  if (delta < -40) return Math.min(count - 1, index + 1);
  return Math.min(Math.max(index, 0), count - 1);
}

export function latestCheckPhoto(photos: CheckPhoto[]) {
  for (let index = photos.length - 1; index >= 0; index -= 1) {
    const photo = photos[index];
    if (photo?.id || photo?.url) return photo;
  }
  return undefined;
}

/** 제출본을 가리지 않는다. 이 기기에서 고친 초안이고, 그 제출 시각과 같을 때만 이어 연다. */
export function resumeSubmittedDraft(
  saved: { status: string; submittedAt: string; fixNote: string } | undefined,
  local: { rows?: object; fixNote?: unknown; edited?: boolean; baseSubmittedAt?: string } | null,
) {
  if (!saved || saved.status !== "제출" || !local?.edited || local.baseSubmittedAt !== saved.submittedAt) return null;
  if (!local.rows || typeof local.rows !== "object" || !Object.keys(local.rows).length) return null;
  return { rows: local.rows, fixNote: typeof local.fixNote === "string" ? local.fixNote : saved.fixNote };
}

export function addItemPhotos<T extends { mark: CheckMark | ""; memo: string; photos: CheckPhoto[] }>(
  rows: Record<string, T>,
  itemId: string,
  added: T["photos"],
): Record<string, T> {
  const prev = rows[itemId];
  const photos = [...(prev?.photos || []), ...added] as T["photos"];
  const next = { ...(prev || { mark: "" as const, memo: "" }), photos } as T;
  return { ...rows, [itemId]: next };
}

/** 빈 칸으로 같은 달 기록을 덮지 않으려면 fill, 선생님이 직접 고치면 replace. 시험 기록은 시험끼리만 맞춘다. */
export function spreadFixNote(records: Fault[], locId: string, ym: string, note: string, mode: "fill" | "replace", test = false) {
  const next = clipFixNote(note);
  if (mode === "fill" && !next) return records;
  return records.map((row) => {
    if (!locId || row.locId !== locId || row.test !== test || !sameChecklistMonth(row.at, ym) || row.fixNote === next) return row;
    return { ...row, fixNote: next };
  });
}

export type ChecklistFaultUpdate = {
  id: string;
  status?: "양호";
  memo?: string;
  beforeId?: string;
  beforeUrl?: string;
};

export function planChecklistFaults(input: {
  existing: Fault[];
  loc: Location;
  locationText: string;
  ym: string;
  checker: string;
  fixNote: string;
  answers: CheckAnswer[];
  /** 같은 시험 구분으로 이미 제출한 항목. 완료된 접수가 있으면 같은 ✕를 다시 접수하지 않는다. */
  previous?: CheckAnswer[];
  now: string;
  test: boolean;
  /** 장소 담당이 비어 있으면 분야가 맞는 사람을 담당으로 둡니다. */
  people?: DutyPerson[];
}) {
  const note = clipFixNote(input.fixNote);
  const create: Omit<Fault, "id">[] = [];
  const updates: ChecklistFaultUpdate[] = [];
  const monthRows = input.existing.filter((row) => row.locId === input.loc.id && row.test === input.test && sameChecklistMonth(row.at, input.ym));
  for (const answer of input.answers) {
    const linked = monthRows.filter((row) => row.guideItemId === answer.itemId);
    if (answer.mark === "X") {
      const open = linked.filter((row) => row.status === "접수" || row.status === "수리중");
      if (open.length) {
        const photo = latestCheckPhoto(answer.photos);
        for (const row of open) {
          updates.push({
            id: row.id,
            memo: answer.memo,
            ...(photo ? { beforeId: photo.id, beforeUrl: photo.url } : {}),
          });
        }
        continue;
      }
      const prior = (input.previous || []).find((row) => row.itemId === answer.itemId);
      if (prior?.mark === "X" && linked.some((row) => row.status === "완료")) continue;
      const guide = guideItemById(answer.itemId);
      const photo = latestCheckPhoto(answer.photos);
      const field = faultFieldName(input.loc.guideArea || "점검", answer.itemId);
      const owner = dutyOwner(input.loc, field, input.people || []);
      create.push({
        at: input.now,
        checker: input.checker,
        locType: input.loc.type,
        location: input.locationText,
        field,
        item: (guide?.title || answer.itemId).slice(0, 80),
        etc: "",
        memo: answer.memo,
        status: "접수",
        due: "",
        owner: owner.owner,
        ownerEmail: owner.ownerEmail,
        beforeId: photo?.id || "",
        beforeUrl: photo?.url || "",
        afterId: "",
        afterUrl: "",
        doneAt: "",
        doneNote: "",
        locId: input.loc.id,
        urgent: false,
        method: "",
        test: input.test,
        fixNote: note,
        guideItemId: answer.itemId,
      });
      continue;
    }
    for (const row of linked) {
      if (row.status === "접수") updates.push({ id: row.id, status: "양호" });
    }
  }
  return { create, updates };
}

export type BoardPlace = {
  locId: string;
  name: string;
  owner: string;
  area: string;
  submitted: boolean;
  counts: { O: number; T: number; X: number; blank: number };
  openX: number;
  items: { item: GuideItem; answer?: CheckAnswer }[];
};

export function checklistBoard(locations: Location[], checklists: Checklist[], records: Fault[], ym: string) {
  const bounds = monthBounds(ym);
  const places: BoardPlace[] = [];
  for (const loc of locations) {
    if (!loc.guideArea) continue;
    const real = checklists.filter((row) => row.locId === loc.id && row.ym === ym && !row.test);
    if (!loc.active && !real.length) continue;
    if (!real.length && loc.created && loc.created.slice(0, 10) > `${ym}-31`) continue;
    const items = applicableItems(loc.guideArea, loc.skipItems);
    if (!items.length && !real.length) continue;
    const sheet = real.find((row) => row.status === "제출");
    const counts = { O: 0, T: 0, X: 0, blank: 0 };
    let openX = 0;
    const rows = items.map((item) => {
      const answer = sheet ? answerOf(sheet.answers, item.id) : undefined;
      const mark = answer?.mark || "";
      if (mark === "O" || mark === "T" || mark === "X") counts[mark] += 1;
      else counts.blank += 1;
      if (mark === "X") {
        const related = records.filter((row) => row.locId === loc.id && row.guideItemId === item.id && !row.test && sameChecklistMonth(row.at, ym));
        const stillOpen = related.some((row) => row.status === "접수" || row.status === "수리중");
        const closed = related.some((row) => row.status === "완료");
        if (stillOpen || !closed) openX += 1;
      }
      return { item, answer };
    });
    places.push({
      locId: loc.id,
      name: locText(loc),
      owner: loc.owner || "미지정",
      area: loc.guideArea,
      submitted: placeInspected(checklists, loc.id, bounds.from, bounds.to),
      counts,
      openX,
      items: rows,
    });
  }
  places.sort((a, b) => rank(a) - rank(b) || a.area.localeCompare(b.area, "ko") || a.name.localeCompare(b.name, "ko"));
  const submitted = places.filter((row) => row.submitted);
  const marks = submitted.reduce(
    (sum, row) => ({ O: sum.O + row.counts.O, T: sum.T + row.counts.T, X: sum.X + row.counts.X }),
    { O: 0, T: 0, X: 0 },
  );
  return {
    places,
    submitted: submitted.length,
    total: places.length,
    marks,
    openX: places.reduce((sum, row) => sum + row.openX, 0),
  };
}

function rank(place: BoardPlace) {
  if (place.counts.X > 0) return 0;
  if (place.counts.T > 0) return 1;
  if (!place.submitted) return 2;
  return 3;
}

export function checklistReminder(school: string, label: string, places: BoardPlace[]) {
  const missed = places.filter((row) => !row.submitted);
  if (!missed.length) return "";
  const lines = [`${school} 안전점검`, `${label} 체크리스트를 아직 내지 않은 장소예요.`];
  for (const row of missed) lines.push(`• ${row.name} (${row.owner})`);
  return lines.join("\n");
}
