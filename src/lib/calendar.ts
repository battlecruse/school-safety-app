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
  extendedProperties: { private: { app: string; key: string } };
};

export type CalendarApi = {
  insert: (body: CalendarBody) => Promise<string>;
  patch: (id: string, body: CalendarBody) => Promise<string | null>;
  remove: (id: string) => Promise<void>;
  findByKey: (key: string) => Promise<string | null>;
  /** 이 앱이 만든 일정. key가 현재 항목에 없으면 지웁니다. */
  listAppEvents: () => Promise<{ id: string; key: string }[]>;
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

export function eventBody(item: CalendarItem): CalendarBody {
  const body: CalendarBody = {
    summary: item.summary,
    description: item.description,
    start: { date: item.date },
    end: { date: nextYmd(item.date) },
    extendedProperties: { private: { app: CALENDAR_APP, key: item.key } },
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

export function sameEventIds(left: Record<string, string>, right: Record<string, string>) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if ((left[key] || "") !== (right[key] || "")) return false;
  }
  return true;
}

export async function reconcileCalendar(api: CalendarApi, items: CalendarItem[], stored: Record<string, string>) {
  const ids = { ...stored };
  const current = new Set(items.map((item) => item.key));
  const dropped = new Set<string>();
  let updated = 0;
  let error = "";
  const drop = async (id: string) => {
    if (!id || dropped.has(id)) return;
    dropped.add(id);
    await api.remove(id);
    updated += 1;
  };
  for (const item of items) {
    const known = ids[item.key] || "";
    try {
      if (!item.date) {
        const id = known || (await api.findByKey(item.key)) || "";
        if (id) await drop(id);
        delete ids[item.key];
        continue;
      }
      const body = eventBody(item);
      let id = known;
      if (id) {
        const patched = await api.patch(id, body);
        if (!patched) id = "";
      }
      if (!id) {
        id = (await api.findByKey(item.key)) || "";
        if (id) {
          const patched = await api.patch(id, body);
          if (!patched) id = "";
        }
      }
      if (!id) id = await api.insert(body);
      ids[item.key] = id;
      updated += 1;
    } catch {
      error = CALENDAR_FAIL;
    }
  }
  for (const [key, id] of Object.entries({ ...ids })) {
    if (current.has(key)) continue;
    try {
      await drop(id);
      delete ids[key];
    } catch {
      error = CALENDAR_FAIL;
    }
  }
  try {
    const listed = await api.listAppEvents();
    for (const event of listed) {
      if (!event.key || current.has(event.key)) continue;
      try {
        await drop(event.id);
        delete ids[event.key];
      } catch {
        error = CALENDAR_FAIL;
      }
    }
  } catch {
    error = CALENDAR_FAIL;
  }
  return { ids, updated, error };
}

async function readId(res: Response, fallback = "") {
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("calendar");
  if (res.status === 204) return fallback;
  const data = (await res.json()) as { id?: string };
  return data.id || fallback;
}

export function googleCalendarClient(token: string, fetchImpl: Fetcher = fetch): CalendarApi {
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  return {
    async insert(body) {
      const res = await fetchImpl(CALENDAR_BASE, { method: "POST", headers, body: JSON.stringify(body) });
      const id = await readId(res);
      if (!id) throw new Error("calendar");
      return id;
    },
    async patch(id, body) {
      const res = await fetchImpl(`${CALENDAR_BASE}/${encodeURIComponent(id)}`, { method: "PATCH", headers, body: JSON.stringify(body) });
      return readId(res, id);
    },
    async remove(id) {
      const res = await fetchImpl(`${CALENDAR_BASE}/${encodeURIComponent(id)}`, { method: "DELETE", headers });
      if (res.status === 404 || res.status === 410 || res.status === 204 || res.ok) return;
      throw new Error("calendar");
    },
    async findByKey(key) {
      const url = new URL(CALENDAR_BASE);
      url.searchParams.append("privateExtendedProperty", `app=${CALENDAR_APP}`);
      url.searchParams.append("privateExtendedProperty", `key=${key}`);
      url.searchParams.set("maxResults", "2");
      const res = await fetchImpl(url.toString(), { headers });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error("calendar");
      const data = (await res.json()) as { items?: { id?: string }[] };
      return data.items?.find((item) => item.id)?.id || null;
    },
    async listAppEvents() {
      const found: { id: string; key: string }[] = [];
      let pageToken = "";
      for (let page = 0; page < 5; page += 1) {
        const url = new URL(CALENDAR_BASE);
        url.searchParams.append("privateExtendedProperty", `app=${CALENDAR_APP}`);
        url.searchParams.set("maxResults", "250");
        if (pageToken) url.searchParams.set("pageToken", pageToken);
        const res = await fetchImpl(url.toString(), { headers });
        if (res.status === 404) return found;
        if (!res.ok) throw new Error("calendar");
        const data = (await res.json()) as {
          items?: { id?: string; extendedProperties?: { private?: { key?: string } } }[];
          nextPageToken?: string;
        };
        for (const item of data.items || []) {
          const key = item.extendedProperties?.private?.key || "";
          if (item.id && key) found.push({ id: item.id, key });
        }
        pageToken = data.nextPageToken || "";
        if (!pageToken) break;
      }
      return found;
    },
  };
}
