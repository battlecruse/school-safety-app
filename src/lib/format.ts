import { withBase } from "./base-path";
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
    return "개인 Gmail 모드입니다. 선생님은 이메일 초대로 들어옵니다. 관리자를 바꿀 때는 데이터를 복사합니다.";
  }
  return `학교 계정 모드입니다 (${domain}). 학교 전체 공유 또는 이메일 초대를 쓸 수 있습니다. 다른 학교나 개인 Gmail로 바꿀 때는 데이터를 복사합니다.`;
}

export function isPin(pin: string) {
  return /^\d{4}$/.test(pin);
}

export function isStaffPin(pin: string) {
  return /^\d{4,8}$/.test(pin);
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

export function placeCycle(loc: Location, records: Fault[], checkDay: number, now = new Date()) {
  const ym = monthKey(now);
  const mine = records.filter((row) => row.locId === loc.id && row.at.slice(0, 7) === ym && !row.test);
  const last = mine[mine.length - 1];
  const lastBad = mine.some((row) => row.status !== "양호");
  const day = now.getDate();
  let state: CycleState = "todo";
  const dday = checkDay - day;
  if (mine.length) state = "done";
  else if (day > checkDay) state = "over";
  else if (day === checkDay) state = "soon";
  return {
    state,
    dday,
    lastBad,
    last: last?.at ?? "",
    lastBy: last?.checker ?? "",
    period: `${now.getFullYear()}/${pad(now.getMonth() + 1)}`,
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

export function validEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function phoneTail(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits.slice(-4);
}
