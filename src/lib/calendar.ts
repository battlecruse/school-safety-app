import type { Fetcher } from "./google-rest";

export const CALENDAR_EVENTS_SCOPE = "https://www.googleapis.com/auth/calendar.events";
export const CALENDAR_APP = "school-safety";
export const CHECK_DAY_KEY = "안전점검의 날";
export const CALENDAR_DENIED = "캘린더 권한을 받지 못했어요. 대신 일정 옆 「캘린더에 추가」 버튼을 써 주세요.";
export const CALENDAR_FAIL = "캘린더에 반영하지 못했어요. 대신 일정 옆 「캘린더에 추가」 버튼을 써 주세요.";

const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

export type CalendarItem = {
  key: string;
  summary: string;
  /** 비어 있으면 기존 일정을 지웁니다. */
  date: string;
  description: string;
  recurrence?: string[];
};

export type CalendarBody = {
  summary: string;
  description: string;
  start: { date: string };
  end: { date: string };
  recurrence?: string[];
  extendedProperties: { private: { app: string; key: string; school?: string } };
};

export type CalendarEventRef = { id: string; key: string; school?: string; summary?: string };

export type CalendarScope = { schoolId?: string; schoolName?: string };

export type CalendarApi = {
  insert: (body: CalendarBody) => Promise<string>;
  patch: (id: string, body: CalendarBody) => Promise<string | null>;
  remove: (id: string) => Promise<void>;
  findByKey: (key: string) => Promise<string | null>;
  /** 이 앱이 만든 일정입니다. */
  listAppEvents: () => Promise<CalendarEventRef[]>;
};

/** 조용한 캘린더 권한 갱신이 실패하면 자동 등록을 끈 설정입니다. */
export function disableCalendarSync<T extends { calendarSync: boolean }>(settings: T): T {
  return { ...settings, calendarSync: false };
}

export function calendarStatusLine(updated: number) {
  return `캘린더에 ${updated}건 반영했어요`;
}

export function nextYmd(ymd: string) {
  const [year, month, day] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** 오늘을 포함한 다음 안전점검의 날. 일은 1–28로 맞춥니다. */
export function nextCheckDate(day: number, today: string) {
  const n = Math.min(28, Math.max(1, Math.round(day) || 1));
  const [year, month, date] = today.split("-").map(Number);
  let y = year;
  let m = month;
  if (date > n) {
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return `${y}-${String(m).padStart(2, "0")}-${String(n).padStart(2, "0")}`;
}

export function monthlyRule(day: number) {
  const n = Math.min(28, Math.max(1, Math.round(day) || 1));
  return `RRULE:FREQ=MONTHLY;BYMONTHDAY=${n}`;
}

export function calendarDetails(appUrl: string) {
  return `학교안전점검 앱에서 추가한 일정\n${appUrl}`;
}

export function calendarTemplateUrl(input: { schoolName: string; itemName: string; date: string; appUrl: string; authuser: string }) {
  const start = input.date.replace(/-/g, "");
  const end = nextYmd(input.date).replace(/-/g, "");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `[${input.schoolName}] ${input.itemName}`,
    dates: `${start}/${end}`,
    details: calendarDetails(input.appUrl),
    authuser: input.authuser,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function eventBody(item: CalendarItem, schoolId = ""): CalendarBody {
  const body: CalendarBody = {
    summary: item.summary,
    description: item.description,
    start: { date: item.date },
    end: { date: nextYmd(item.date) },
    extendedProperties: { private: { app: CALENDAR_APP, key: item.key, ...(schoolId ? { school: schoolId } : {}) } },
  };
  if (item.recurrence?.length) body.recurrence = item.recurrence;
  return body;
}

export function buildCalendarItems(input: {
  schoolName: string;
  checkDay: number;
  legal: { name: string; next: string }[];
  appUrl: string;
  today: string;
}): CalendarItem[] {
  const school = input.schoolName.trim() || "학교";
  const description = calendarDetails(input.appUrl);
  const day = Math.min(28, Math.max(1, Math.round(input.checkDay) || 4));
  const items: CalendarItem[] = [
    {
      key: CHECK_DAY_KEY,
      summary: `[${school}] ${CHECK_DAY_KEY}`,
      date: nextCheckDate(day, input.today),
      description,
      recurrence: [monthlyRule(day)],
    },
  ];
  input.legal.forEach((item) => {
    if (!item.name) return;
    items.push({
      key: item.name,
      summary: `[${school}] ${item.name}`,
      date: /^\d{4}-\d{2}-\d{2}$/.test(item.next) ? item.next : "",
      description,
    });
  });
  return items;
}

export function parseEventIds(raw: string): Record<string, string> {
  if (!raw.trim()) return {};
  try {
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const ids: Record<string, string> = {};
    Object.entries(data).forEach(([key, value]) => {
      if (key && typeof value === "string" && value.trim()) ids[key] = value.trim();
    });
    return ids;
  } catch {
    return {};
  }
}

export function withCalendarEventIds<T extends { calendarEventIds?: Record<string, string> }>(settings: T, ids: Record<string, string>): T {
  return { ...settings, calendarEventIds: ids };
}

export function sameEventIds(left: Record<string, string>, right: Record<string, string>) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if ((left[key] || "") !== (right[key] || "")) return false;
  }
  return true;
}

/** 저장해 둔 스냅샷과 지금 설정이 다른 객체이거나 세대가 다르면 그 스냅샷은 옛 설정입니다. */
export function settingsReplaced(input: {
  generation: number;
  snapshot: object;
  currentGeneration: number;
  current: object | null;
}) {
  if (!input.current || input.current !== input.snapshot) return true;
  return input.currentGeneration !== input.generation;
}

/**
 * 일정 번호만 최신 설정에 저장합니다.
 * 다시 받은 설정은 세대가 그대로여도 다른 객체이면 옛 스냅샷을 시트에 쓰지 않습니다.
 */
export async function saveCalendarIds<T extends { calendarEventIds?: Record<string, string> }>(input: {
  ids: Record<string, string>;
  read: () => { settings: T | null; generation: number };
  persist: (settings: T) => Promise<number>;
  save: (settings: T) => Promise<void>;
  stillCurrent?: () => boolean;
  attempts?: number;
}) {
  let repairSheet = false;
  const attempts = input.attempts ?? 3;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (input.stillCurrent && !input.stillCurrent()) return;
    const seen = input.read();
    if (!seen.settings) return;
    const idsAlready = sameEventIds(input.ids, seen.settings.calendarEventIds || {});
    if (idsAlready && !repairSheet) return;
    const prepared = withCalendarEventIds(seen.settings, input.ids);
    const writtenGeneration = await input.persist(prepared);
    if (input.stillCurrent && !input.stillCurrent()) return;
    const mid = input.read();
    if (settingsReplaced({ generation: writtenGeneration, snapshot: prepared, currentGeneration: mid.generation, current: mid.settings })) continue;
    await input.save(prepared);
    if (input.stillCurrent && !input.stillCurrent()) return;
    const after = input.read();
    if (settingsReplaced({ generation: writtenGeneration, snapshot: prepared, currentGeneration: after.generation, current: after.settings })) {
      repairSheet = true;
      continue;
    }
    return;
  }
}

/** 학교 표시가 있으면 그 학교 일정만 이 학교 것으로 봅니다. 표시가 없으면 제목이 `[학교명]`으로 시작할 때만 해당합니다. */
export function eventBelongsToSchool(event: { school?: string; summary?: string }, scope?: CalendarScope) {
  const schoolId = scope?.schoolId?.trim() || "";
  const schoolName = scope?.schoolName?.trim() || "";
  if (!schoolId && !schoolName) return true;
  if (event.school) return schoolId !== "" && event.school === schoolId;
  const summary = event.summary?.trim() || "";
  return schoolName !== "" && summary.startsWith(`[${schoolName}]`);
}

const CALENDAR_LIST_MS = 5000;

export function isCalendarAuthError(error: unknown) {
  return error instanceof Error && error.message === "calendar-auth";
}

/** 401과 권한 부족만 토큰을 다시 받을 이유로 봅니다. 호출 제한이나 한 일정의 403은 그 일정만 실패합니다. */
export function isCalendarAuthFailure(status: number, reason = "") {
  if (status === 401) return true;
  if (status !== 403) return false;
  const text = reason.toLowerCase();
  if (!text || text.includes("rate") || text.includes("quota") || text.includes("service_disabled")) return false;
  return text.includes("insufficient") || text.includes("scope") || text.includes("auth");
}

export function calendarErrorText(body: unknown) {
  const root = body && typeof body === "object" ? (body as { error?: unknown }).error : null;
  const error = root && typeof root === "object" ? (root as {
    status?: unknown;
    message?: unknown;
    errors?: { reason?: unknown; message?: unknown }[];
    details?: { reason?: unknown; message?: unknown }[];
  }) : null;
  if (!error) return "";
  const parts: string[] = [];
  if (typeof error.status === "string") parts.push(error.status);
  if (typeof error.message === "string") parts.push(error.message);
  for (const item of error.errors || []) {
    if (typeof item?.reason === "string") parts.push(item.reason);
    if (typeof item?.message === "string") parts.push(item.message);
  }
  for (const item of error.details || []) {
    if (typeof item?.reason === "string") parts.push(item.reason);
    if (typeof item?.message === "string") parts.push(item.message);
  }
  return parts.filter(Boolean).join(" ");
}

async function calendarError(res: Response): Promise<never> {
  let reason = "";
  try {
    reason = calendarErrorText(await res.json());
  } catch {
    reason = "";
  }
  if (isCalendarAuthFailure(res.status, reason)) throw new Error("calendar-auth");
  throw new Error("calendar");
}

function listWithin(work: Promise<CalendarEventRef[]>, ms: number) {
  return new Promise<CalendarEventRef[]>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("calendar-list")), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("calendar"));
      },
    );
  });
}

export async function reconcileCalendar(api: CalendarApi, items: CalendarItem[], stored: Record<string, string>, scope?: CalendarScope, options?: { listTimeoutMs?: number }) {
  const ids = { ...stored };
  const keep = new Set(items.filter((item) => item.date).map((item) => item.key));
  const dropped = new Set<string>();
  const moved = new Set<string>();
  const missing = new Set<string>();
  let updated = 0;
  let error = "";
  const scoped = Boolean(scope?.schoolId?.trim() || scope?.schoolName?.trim());
  const schoolId = scope?.schoolId?.trim() || "";
  const drop = async (id: string) => {
    if (!id || dropped.has(id)) return;
    await api.remove(id);
    dropped.add(id);
    updated += 1;
  };
  const listedPromise = listWithin(api.listAppEvents(), options?.listTimeoutMs ?? CALENDAR_LIST_MS);
  for (const item of items) {
    const known = ids[item.key] || "";
    if (!item.date || !known) continue;
    try {
      const patched = await api.patch(known, eventBody(item, schoolId));
      if (patched) {
        moved.add(item.key);
        updated += 1;
      } else {
        delete ids[item.key];
        missing.add(item.key);
      }
    } catch (patchError) {
      if (isCalendarAuthError(patchError)) throw patchError;
      error = CALENDAR_FAIL;
      moved.add(item.key);
    }
  }
  let listed: CalendarEventRef[] = [];
  let listTimedOut = false;
  let listFailed = false;
  try {
    listed = await listedPromise;
  } catch (listError) {
    if (isCalendarAuthError(listError)) throw listError;
    if (listError instanceof Error && listError.message === "calendar-list") {
      listTimedOut = true;
    } else {
      listFailed = true;
      error = CALENDAR_FAIL;
    }
  }
  for (const item of items) {
    if (moved.has(item.key)) continue;
    const known = ids[item.key] || "";
    try {
      if (!item.date) {
        if (known) await drop(known);
        if (!scoped && !listTimedOut) {
          const found = (await api.findByKey(item.key)) || "";
          if (found) await drop(found);
        }
        if (!known || dropped.has(known)) delete ids[item.key];
        continue;
      }
      const body = eventBody(item, schoolId);
      let id = known;
      if (id) {
        const patched = await api.patch(id, body);
        if (!patched) id = "";
      }
      if (!id && !(listTimedOut && missing.has(item.key))) {
        id = listed.find((event) => event.key === item.key && eventBelongsToSchool(event, scope))?.id || "";
        if (!id && !scoped) id = (await api.findByKey(item.key)) || "";
        if (id) {
          const patched = await api.patch(id, body);
          if (!patched) id = "";
        }
      }
      if ((listTimedOut || listFailed) && !id && !missing.has(item.key)) {
        error = CALENDAR_FAIL;
        continue;
      }
      if (!id) id = await api.insert(body);
      ids[item.key] = id;
      updated += 1;
    } catch (itemError) {
      if (isCalendarAuthError(itemError)) throw itemError;
      error = CALENDAR_FAIL;
    }
  }
  if (listTimedOut) return { ids, updated, error };
  for (const [key, id] of Object.entries({ ...ids })) {
    if (keep.has(key)) continue;
    try {
      await drop(id);
      if (dropped.has(id)) delete ids[key];
    } catch (dropError) {
      if (isCalendarAuthError(dropError)) throw dropError;
      error = CALENDAR_FAIL;
    }
  }
  for (const event of listed) {
    if (!event.key || keep.has(event.key) || !eventBelongsToSchool(event, scope)) continue;
    try {
      await drop(event.id);
      if (dropped.has(event.id) && ids[event.key] === event.id) delete ids[event.key];
    } catch (dropError) {
      if (isCalendarAuthError(dropError)) throw dropError;
      error = CALENDAR_FAIL;
    }
  }
  return { ids, updated, error };
}

async function readId(res: Response, fallback = "") {
  if (res.status === 404 || res.status === 410) return null;
  if (!res.ok) await calendarError(res);
  if (res.status === 204) return fallback;
  const data = (await res.json()) as { id?: string };
  return data.id || fallback;
}

function calendarInit(init: RequestInit): RequestInit {
  if (init.signal || typeof AbortSignal === "undefined" || typeof AbortSignal.timeout !== "function") return init;
  return { ...init, signal: AbortSignal.timeout(8000) };
}

export function googleCalendarClient(token: string, fetchImpl: Fetcher = fetch): CalendarApi {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const call = (input: string, init: RequestInit) => fetchImpl(input, calendarInit(init));
  return {
    async insert(body) {
      const res = await call(CALENDAR_BASE, { method: "POST", headers, body: JSON.stringify(body) });
      const id = await readId(res);
      if (!id) throw new Error("calendar");
      return id;
    },
    async patch(id, body) {
      const res = await call(`${CALENDAR_BASE}/${encodeURIComponent(id)}`, { method: "PATCH", headers, body: JSON.stringify(body) });
      return readId(res, id);
    },
    async remove(id) {
      const res = await call(`${CALENDAR_BASE}/${encodeURIComponent(id)}`, { method: "DELETE", headers });
      if (res.status === 404 || res.status === 410 || res.status === 204 || res.ok) return;
      await calendarError(res);
    },
    async findByKey(key) {
      const url = new URL(CALENDAR_BASE);
      url.searchParams.append("privateExtendedProperty", `app=${CALENDAR_APP}`);
      url.searchParams.append("privateExtendedProperty", `key=${key}`);
      url.searchParams.set("maxResults", "2");
      const res = await call(url.toString(), { headers });
      if (res.status === 404 || res.status === 410) return null;
      if (!res.ok) await calendarError(res);
      const data = (await res.json()) as { items?: { id?: string }[] };
      return data.items?.find((item) => item.id)?.id || null;
    },
    async listAppEvents() {
      const found: CalendarEventRef[] = [];
      let pageToken = "";
      for (let page = 0; page < 5; page += 1) {
        const url = new URL(CALENDAR_BASE);
        url.searchParams.append("privateExtendedProperty", `app=${CALENDAR_APP}`);
        url.searchParams.set("maxResults", "250");
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const res = await call(url.toString(), { headers });
        if (res.status === 404 || res.status === 410) return found;
        if (!res.ok) await calendarError(res);
        const data = (await res.json()) as {
          items?: { id?: string; summary?: string; extendedProperties?: { private?: { key?: string; school?: string } } }[];
          nextPageToken?: string;
        };
        for (const item of data.items || []) {
          const key = item.extendedProperties?.private?.key || "";
          if (item.id && key) found.push({ id: item.id, key, school: item.extendedProperties?.private?.school || "", summary: item.summary || "" });
        }
        pageToken = data.nextPageToken || "";
        if (!pageToken) break;
      }
      return found;
    },
  };
}
