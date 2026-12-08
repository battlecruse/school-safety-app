import { deputyActive, localDay, locText, methodOpen, methodView } from "./format";
import type { Fault, Location } from "./types";

export const CHECKER_KEY = "safety.checker";
export const CHECKER_UNTIL_KEY = "safety.checkerUntil";
export const CHECKER_MEMORY_MS = 30 * 24 * 60 * 60 * 1000;

/** 만료 전이고 담당자 명단에 있는 이름만 되돌립니다. */
export function savedCheckerName(people: { name: string }[], stored: string | null | undefined, until: string | null | undefined, now = Date.now()) {
  const name = String(stored || "").trim();
  const expiry = Number(until);
  if (!name || !Number.isFinite(expiry) || now >= expiry) return "";
  return people.some((person) => person.name === name) ? name : "";
}

function sameText(left: string, right: string) {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  return Boolean(a) && a === b;
}

function urgentOpen(row: Fault) {
  return row.urgent && !row.test && (row.status === "접수" || row.status === "수리중");
}

/** 등록 장소의 긴급 고장과, 목록에 없는 직접 입력 장소의 긴급 고장을 함께 셉니다. */
export function bannedPlaceNames(locations: Location[], records: Fault[]) {
  const names: string[] = [];
  const seen = new Set<string>();
  const add = (name: string) => {
    const text = name.trim();
    if (!text || seen.has(text)) return;
    seen.add(text);
    names.push(text);
  };
  for (const loc of locations) {
    const label = locText(loc);
    const hit = records.some((row) => urgentOpen(row) && (row.locId === loc.id || row.location === label || (loc.place && row.location.endsWith(loc.place))));
    if (hit) add(label);
  }
  for (const row of records) {
    if (!urgentOpen(row)) continue;
    if (row.locId && locations.some((loc) => loc.id === row.locId)) continue;
    const covered = locations.some((loc) => {
      const label = locText(loc);
      return row.location === label || (loc.place && row.location.endsWith(loc.place));
    });
    if (!covered) add(row.location);
  }
  return names;
}

export type DutyPerson = { name: string; email?: string; fields?: string; phone?: string };

function fieldList(value: string) {
  return value.split(/[·,/\s]+/).filter((field) => field && field !== "전체");
}

/**
 * 직접 담당(이름·계정, 대리 기간이면 대리)과, 담당자가 비어 있고 분야가 겹치는 장소를 함께 셉니다.
 * 다른 사람이 담당인 장소는 분야가 겹쳐도 넣지 않습니다.
 */
export function placeAssignedTo(loc: Location, person: DutyPerson, today = localDay(new Date().toISOString())) {
  if (!loc.active) return false;
  const name = person.name.trim();
  const email = person.email || "";
  if (deputyActive(loc, today)) return sameText(loc.deputy, name) || sameText(loc.deputyEmail, email);
  if (sameText(loc.owner, name) || sameText(loc.ownerEmail, email)) return true;
  if (loc.owner.trim() || loc.ownerEmail.trim()) return false;
  const mine = fieldList(person.fields || "");
  if (!mine.length) return false;
  const placeFields = loc.fields.split(/[·,/\s]+/).filter(Boolean);
  return mine.some((field) => placeFields.includes(field));
}

export function assignedPlaceIds(locations: Location[], person: DutyPerson, today = localDay(new Date().toISOString())) {
  return locations.filter((loc) => placeAssignedTo(loc, person, today)).map((loc) => loc.id);
}

export type DutyGroup = { name: string; contact: string; placeIds: string[] };

export function dutyGroups(locations: Location[], people: DutyPerson[], today = localDay(new Date().toISOString())): DutyGroup[] {
  const active = locations.filter((loc) => loc.active);
  const claimed = new Set<string>();
  const groups: DutyGroup[] = [];
  for (const person of people) {
    if (!person.name.trim()) continue;
    const placeIds = active.filter((loc) => placeAssignedTo(loc, person, today)).map((loc) => loc.id);
    if (!placeIds.length) continue;
    placeIds.forEach((id) => claimed.add(id));
    groups.push({ name: person.name, contact: person.phone || "", placeIds });
  }
  const leftover = new Map<string, string[]>();
  for (const loc of active) {
    if (claimed.has(loc.id)) continue;
    const name = deputyActive(loc, today) ? (loc.deputy.trim() || "(담당 미지정)") : (loc.owner.trim() || "(담당 미지정)");
    leftover.set(name, [...(leftover.get(name) || []), loc.id]);
  }
  for (const [name, placeIds] of leftover) groups.push({ name, contact: "", placeIds });
  return groups;
}

export function dutyOwner(loc: Location, field: string, people: DutyPerson[], today = localDay(new Date().toISOString())) {
  if (deputyActive(loc, today) && (loc.deputy || loc.deputyEmail)) return { owner: loc.deputy, ownerEmail: loc.deputyEmail };
  if (loc.owner || loc.ownerEmail) return { owner: loc.owner, ownerEmail: loc.ownerEmail };
  const fieldsOf = (person: DutyPerson) => (person.fields || "").split(/[·,/\s]+/).filter(Boolean);
  const match = people.find((person) => fieldsOf(person).includes(field)) || people.find((person) => fieldsOf(person).includes("전체"));
  return { owner: match?.name || "", ownerEmail: match?.email || "" };
}

export function checklistMark(guideItemId: string, lists: { answers: { itemId: string; mark: string }[] }[]): "X" | "T" | "" {
  if (!guideItemId) return "";
  let mark: "X" | "T" | "" = "";
  for (const list of lists) {
    const answer = list.answers.find((row) => row.itemId === guideItemId);
    if (answer?.mark === "X" || answer?.mark === "T") mark = answer.mark;
  }
  return mark || "X";
}

export function sortFaultQueue<T extends { id?: string; status: string; urgent: boolean; at: string; doneAt?: string }>(
  rows: T[],
  markOf: (row: T) => "X" | "T" | "" = () => "",
) {
  const rank = (row: T) => {
    const open = row.status === "접수" || row.status === "수리중";
    if (!open) return 3;
    if (row.urgent) return 0;
    return markOf(row) === "T" ? 2 : 1;
  };
  return [...rows].sort((a, b) => {
    const left = rank(a);
    const right = rank(b);
    if (left !== right) return left - right;
    if (left === 3) {
      const doneA = a.doneAt || a.at;
      const doneB = b.doneAt || b.at;
      if (doneA !== doneB) return doneB.localeCompare(doneA);
    } else if (a.at !== b.at) return a.at.localeCompare(b.at);
    return (a.id || "").localeCompare(b.id || "");
  });
}

export function methodChipCounts(rows: { method: string }[]) {
  return {
    "": rows.length,
    self: rows.filter((row) => methodView(row.method) === "self").length,
    office: rows.filter((row) => methodView(row.method) === "office").length,
    open: rows.filter((row) => methodOpen(row.method)).length,
  };
}

export type FaultStatusView = "open" | "done" | "all";

/** 미조치 화면은 접수·수리중만, 완료·전체 화면은 완료 건을 포함합니다. */
export function faultsForStatusView<T extends { status: string }>(rows: T[], view: FaultStatusView) {
  if (view === "done") return rows.filter((row) => row.status === "완료");
  if (view === "all") return rows;
  return rows.filter((row) => row.status === "접수" || row.status === "수리중");
}
