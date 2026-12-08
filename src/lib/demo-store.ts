import type { Checklist, Fault } from "./types";

export const DEMO_RECORD_KEY = "safety.demo.records";
export const DEMO_CHECKLIST_KEY = "safety.demo.checklists";

function readList<T>(key: string, fallback: T[], valid: (row: T) => boolean): T[] {
  if (typeof sessionStorage === "undefined") return fallback;
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T[];
    if (!Array.isArray(parsed) || parsed.some((row) => !valid(row))) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
}

function writeList(key: string, rows: unknown[]) {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(key, JSON.stringify(rows));
  } catch {
    /* 용량이 넘으면 이번 화면의 메모리 기록만 유지합니다. */
  }
}

export function readDemoRecords(fallback: Fault[]): Fault[] {
  return readList(DEMO_RECORD_KEY, fallback, (row) => Boolean(row && typeof row.id === "string"));
}

export function writeDemoRecords(records: Fault[]) {
  writeList(DEMO_RECORD_KEY, records);
}

export function readDemoChecklists(fallback: Checklist[]): Checklist[] {
  return readList(DEMO_CHECKLIST_KEY, fallback, (row) => Boolean(row && typeof row.id === "string" && typeof row.locId === "string" && Array.isArray(row.answers)));
}

export function writeDemoChecklists(checklists: Checklist[]) {
  writeList(DEMO_CHECKLIST_KEY, checklists);
}
