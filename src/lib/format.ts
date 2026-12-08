import { withBase } from "./base-path";
import { placeInspected, type InspectionSheet } from "./inspection-done";
import type { AccountKind, Connection, Fault, Location, User, YearMode } from "./types";

export function nid(prefix: string) {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}${hex}`;
}

export function accountKind(email: string): { kind: AccountKind; domain: string | null } {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (!domain || domain === "gmail.com" || domain === "googlemail.com") {
    return { kind: "gmail", domain: null };
  }
  return { kind: "workspace", domain };
}

export function modeNote(email: string) {
  const { kind, domain } = accountKind(email);
  if (kind === "gmail") {
    return "개인 구글 계정 모드입니다. 선생님은 구글 계정 초대로 들어옵니다. 관리자를 바꿀 때는 데이터를 복사합니다.";
  }
  return `학교 계정 모드입니다 (${domain}). 학교 전체 공유 또는 구글 계정 초대를 쓸 수 있습니다. 다른 학교나 개인 구글 계정으로 바꿀 때는 데이터를 복사합니다.`;
}

export function isPin(pin: string) {
  return /^\d{4}$/.test(pin);
}

export function isStaffPin(pin: string) {
  return /^\d{4,8}$/.test(pin);
}

export function clampCount(value: string, min: number, max: number, fallback: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function placeDialogTitle(adding: boolean) {
  return adding ? "장소 추가" : "장소 수정";
}

export async function hashPin(pin: string, salt: string) {
  const data = new TextEncoder().encode(`학교안전점검:${salt}:${pin}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function localDay(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthKey(isoOrDate: string | Date) {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function formatMonthTitle(ym: string) {
  const [y, m] = ym.split("-");
  return `${y}년 ${Number(m)}월`;
}

export function formatWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function nowIso() {
  return new Date().toISOString();
}

export function todayStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function addDays(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  date.setDate(date.getDate() + n);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addMonthsYmd(ymd: string, months: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  const cursor = new Date(y, (m || 1) - 1 + months, 1);
  const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  cursor.setDate(Math.min(d || 1, last));
  return `${cursor.getFullYear()}-${pad(cursor.getMonth() + 1)}-${pad(cursor.getDate())}`;
}

export function yearLabel(mode: YearMode, now = new Date()) {
  const year = now.getFullYear();
  if (mode === "cal") return `${year}년`;
  const start = now.getMonth() + 1 >= 3 ? year : year - 1;
  return `${start}학년도`;
}

export function yearBounds(mode: YearMode, now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (mode === "cal") return { from: `${year}-01-01`, to: `${year}-12-31` };
  const start = month >= 3 ? year : year - 1;
  const end = new Date(start + 1, 2, 0);
  const day = String(end.getDate()).padStart(2, "0");
  return { from: `${start}-03-01`, to: `${start + 1}-02-${day}` };
}

export function locText(loc: Pick<Location, "type" | "building" | "floor" | "place">) {
  if (loc.type === "교외") return loc.place || loc.building;
  const building = loc.building === loc.place ? "" : loc.building;
  return [building, loc.floor, loc.place].filter(Boolean).join(" ");
}

export function deputyActive(loc: Location, today = localDay(new Date().toISOString())) {
  if (!loc.deputy) return false;
  if (loc.deputyStart && today < loc.deputyStart) return false;
  if (loc.deputyEnd && today > loc.deputyEnd) return false;
  return true;
}

export type CycleState = "done" | "over" | "soon" | "todo";

export const CYCLES = ["매일", "주간", "월간", "분기", "반기", "연간"] as const;

export function normCycle(value: string) {
  const text = String(value || "").replace(/\s/g, "");
  if (!text) return "월간";
  if (/매일|일일|daily|^일$|날마다/i.test(text)) return "매일";
  if (/주|week/i.test(text)) return "주간";
  if (/분기|quarter|3개월/i.test(text)) return "분기";
  if (/반기|6개월|학기/i.test(text)) return "반기";
  if (/연|년|year|12개월/i.test(text)) return "연간";
  return "월간";
}

function calendarDay(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseYmd(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

function shiftDay(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function mondayBased(date: Date) {
  return date.getDay() || 7;
}

function nextWeekday(date: Date) {
  let cursor = new Date(date);
  while (mondayBased(cursor) >= 6) cursor = shiftDay(cursor, 1);
  return cursor;
}

function monthLast(year: number, month: number) {
  return new Date(year, month, 0);
}

export function periodOf(cycle: string, today: string, checkDay: number) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const kind = normCycle(cycle);
  if (kind === "매일") return { start: today, due: today, soon: 0, label: "오늘" };
  if (kind === "주간") {
    const monday = shiftDay(parseYmd(today), 1 - mondayBased(parseYmd(today)));
    return { start: calendarDay(monday), due: calendarDay(shiftDay(monday, 4)), soon: 2, label: "이번 주" };
  }
  if (kind === "월간") {
    const day = Math.min(28, Math.max(1, checkDay || 4));
    const due = nextWeekday(parseYmd(`${today.slice(0, 7)}-${pad(day)}`));
    return { start: `${today.slice(0, 7)}-01`, due: calendarDay(due), soon: 3, label: `${month}월` };
  }
  if (kind === "분기") {
    const startMonth = Math.floor((month - 1) / 3) * 3 + 1;
    return {
      start: `${year}-${pad(startMonth)}-01`,
      due: calendarDay(monthLast(year, startMonth + 2)),
      soon: 14,
      label: `${Math.floor((month - 1) / 3) + 1}분기`,
    };
  }
  if (kind === "반기") {
    const startMonth = month <= 6 ? 1 : 7;
    return {
      start: `${year}-${pad(startMonth)}-01`,
      due: calendarDay(monthLast(year, startMonth + 5)),
      soon: 21,
      label: month <= 6 ? "상반기" : "하반기",
    };
  }
  const schoolYear = month >= 3 ? year : year - 1;
  return {
    start: `${schoolYear}-03-01`,
    due: calendarDay(monthLast(schoolYear + 1, 2)),
    soon: 30,
    label: `${schoolYear}학년도`,
  };
}

export const CYCLE_GRACE_DAYS = 7;

export function addCalendarDays(ymd: string, days: number) {
  return calendarDay(shiftDay(parseYmd(ymd), days));
}

export function seoulParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  return { year: pick("year"), month: pick("month"), day: pick("day"), hour: pick("hour"), minute: pick("minute"), second: pick("second") };
}

export function seoulDay(now = new Date()) {
  const parts = seoulParts(now);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function seoulStamp(now = new Date()) {
  const parts = seoulParts(now);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export function placeCycle(loc: Location, records: Fault[], checkDay: number, now = new Date(), checklists: InspectionSheet[] = []) {
  const today = calendarDay(now);
  const period = periodOf(loc.cycle, today, checkDay);
  const mine = records.filter((row) => row.locId === loc.id && !row.test);
  const last = mine.slice().sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  const lastDay = last ? localDay(last.at) : "";
  const windowEnd = today > period.due ? today : period.due;
  let from = period.start;
  if (normCycle(loc.cycle) === "주간" && period.start.slice(0, 7) !== period.due.slice(0, 7)) from = `${period.due.slice(0, 7)}-01`;
  const done = placeInspected(checklists, loc.id, from, windowEnd);
  let due = period.due;
  const created = /^\d{4}-\d{2}-\d{2}/.test(loc.created || "") ? loc.created.slice(0, 10) : "";
  if (!done && created && created > period.due) {
    const extended = addCalendarDays(created, CYCLE_GRACE_DAYS);
    if (extended > due) due = extended;
  }
  const dday = Math.round((parseYmd(due).getTime() - parseYmd(today).getTime()) / 86400000);
  const state: CycleState = done ? "done" : dday < 0 ? "over" : dday <= period.soon ? "soon" : "todo";
  return {
    state,
    dday,
    lastBad: Boolean(done && last && lastDay >= period.start && last.status !== "양호"),
    last: last?.at ?? "",
    lastBy: last?.checker ?? "",
    period: period.label,
    due,
    cycle: normCycle(loc.cycle),
  };
}

export function publicPhotoUrl(id: string) {
  return `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w1280`;
}

export function appOrigin() {
  if (typeof window === "undefined") return "";
  return window.location.origin;
}

export function inviteUrl(connection: Pick<Connection, "spreadsheetId">) {
  const url = new URL(withBase("/"), appOrigin() || "http://localhost");
  url.searchParams.set("join", connection.spreadsheetId);
  return url.toString();
}

export function handoverUrl(connection: Pick<Connection, "spreadsheetId">) {
  const url = new URL(withBase("/"), appOrigin() || "http://localhost");
  url.searchParams.set("handover", connection.spreadsheetId);
  return url.toString();
}

export function placeUrl(connection: Pick<Connection, "spreadsheetId">, placeId: string) {
  const url = new URL(inviteUrl(connection));
  url.searchParams.set("loc", placeId);
  return url.toString();
}

export function displayName(user: User) {
  return user.name?.trim() || user.email;
}

export function personName(name?: string) {
  const text = name?.trim() || "";
  return text.includes("@") ? "" : text;
}

/** 화면용 처리 방법. 저장값은 조치방법 열 그대로입니다. */
export function methodView(method: string): "self" | "office" | "" {
  if (method === "자체 조치" || method === "업체 수리") return "self";
  if (method === "교육청 요청") return "office";
  return "";
}

export function methodWrite(current: string, pick: "self" | "office") {
  const shown = methodView(current);
  if (pick === "self") {
    if (shown === "self") return "";
    return current === "업체 수리" ? "업체 수리" : "자체 조치";
  }
  return shown === "office" ? "" : "교육청 요청";
}

export function methodOpen(method: string) {
  return methodView(method) === "";
}

export function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function phoneTail(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits.slice(-4);
}
