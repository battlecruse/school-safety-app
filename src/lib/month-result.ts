import { localDay, locText, pad } from "./format";
import { placeInspected, type InspectionSheet } from "./inspection-done";
import type { Fault, Location } from "./types";

export type PlaceMonthResult = "미점검" | "이상발견" | "이상없음";

export type MonthPlaceRow = {
  locId: string;
  name: string;
  owner: string;
  ownerEmail: string;
  result: PlaceMonthResult;
  checks: number;
  bad: number;
  last?: string;
  checker?: string;
  openFaults: number;
};

export type MonthSnapshot = {
  ym: string;
  from: string;
  to: string;
  label: string;
  school: string;
  activePlaces: number;
  checkedPlaces: number;
  okPlaces: number;
  badPlaces: number;
  missedPlaces: number;
  completionPct: number;
  okRecords: number;
  faultRecords: number;
  doneFaults: number;
  openFaults: number;
  places: MonthPlaceRow[];
  faults: Fault[];
  missedByOwner: { owner: string; ownerEmail: string; places: string[] }[];
};

function monthEnd(ym: string) {
  const [year, month] = ym.split("-").map(Number);
  return `${ym}-${pad(new Date(year, month, 0).getDate())}`;
}

function placeMonthResult(inspected: boolean, rows: Fault[]): PlaceMonthResult {
  if (!inspected) return "미점검";
  if (rows.some((row) => row.status !== "양호")) return "이상발견";
  return "이상없음";
}

export function monthSnapshot(input: {
  school: string;
  ym: string;
  locations: Location[];
  records: Fault[];
  checklists?: InspectionSheet[];
  today?: string;
  includeTest?: boolean;
}): MonthSnapshot {
  const from = `${input.ym}-01`;
  const to = monthEnd(input.ym);
  const [year, month] = input.ym.split("-").map(Number);
  const label = `${year}년 ${month}월`;
  const inMonth = input.records.filter((row) => {
    if (!input.includeTest && row.test) return false;
    const day = localDay(row.at);
    return day >= from && day <= to;
  });
  const byLoc = new Map<string, Fault[]>();
  for (const row of inMonth) {
    if (!row.locId) continue;
    const list = byLoc.get(row.locId) || [];
    list.push(row);
    byLoc.set(row.locId, list);
  }
  const sheets = input.checklists || [];
  const seen = (id: string) => placeInspected(sheets, id, from, to);
  const roster = input.locations.filter((loc) => {
    if (seen(loc.id) || byLoc.has(loc.id)) return true;
    if (!loc.active) return false;
    return !loc.created || loc.created <= to;
  });
  const included = roster;
  const places = included.map((loc) => {
    const rows = byLoc.get(loc.id) || [];
    let last = "";
    let checker = "";
    for (const row of rows) {
      const day = localDay(row.at);
      if (day >= last) {
        last = day;
        checker = row.checker;
      }
    }
    return {
      locId: loc.id,
      name: locText(loc),
      owner: loc.owner || "미지정",
      ownerEmail: loc.ownerEmail || "",
      result: placeMonthResult(seen(loc.id), rows),
      checks: rows.length,
      bad: rows.filter((row) => row.status !== "양호").length,
      last: last || undefined,
      checker: checker || undefined,
      openFaults: rows.filter((row) => row.status === "접수" || row.status === "수리중").length,
    };
  });
  const rank: Record<PlaceMonthResult, number> = { 이상발견: 0, 미점검: 1, 이상없음: 2 };
  places.sort((a, b) => {
    const byResult = rank[a.result] - rank[b.result];
    if (byResult) return byResult;
    if (a.result === "이상발견") {
      const open = (a.openFaults > 0 ? 0 : 1) - (b.openFaults > 0 ? 0 : 1);
      if (open) return open;
    }
    return 0;
  });
  const active = roster;
  const activeResult = (loc: Location) => placeMonthResult(seen(loc.id), byLoc.get(loc.id) || []);
  const checkedPlaces = active.filter((loc) => seen(loc.id)).length;
  const faults = inMonth
    .filter((row) => row.status !== "양호")
    .sort((a, b) => {
      const open = (a.status === "접수" || a.status === "수리중" ? 0 : 1) - (b.status === "접수" || b.status === "수리중" ? 0 : 1);
      if (open) return open;
      return (a.doneAt || a.at).localeCompare(b.doneAt || b.at);
    });
  const missedGroups = new Map<string, { owner: string; ownerEmail: string; places: string[] }>();
  for (const row of places) {
    if (row.result !== "미점검") continue;
    if (!active.some((loc) => loc.id === row.locId)) continue;
    const key = `${row.owner}\n${row.ownerEmail}`;
    const group = missedGroups.get(key) || { owner: row.owner, ownerEmail: row.ownerEmail, places: [] };
    group.places.push(row.name);
    missedGroups.set(key, group);
  }
  const activePlaces = active.length;
  return {
    ym: input.ym,
    from,
    to,
    label,
    school: input.school || "우리 학교",
    activePlaces,
    checkedPlaces,
    okPlaces: active.filter((loc) => activeResult(loc) === "이상없음").length,
    badPlaces: active.filter((loc) => activeResult(loc) === "이상발견").length,
    missedPlaces: active.filter((loc) => activeResult(loc) === "미점검").length,
    completionPct: activePlaces ? Math.round((checkedPlaces * 100) / activePlaces) : 0,
    okRecords: inMonth.filter((row) => row.status === "양호").length,
    faultRecords: faults.length,
    doneFaults: faults.filter((row) => row.status === "완료").length,
    openFaults: faults.filter((row) => row.status === "접수" || row.status === "수리중").length,
    places,
    faults,
    missedByOwner: [...missedGroups.values()],
  };
}

export function reminderText(snapshot: MonthSnapshot) {
  if (!snapshot.missedByOwner.length) return `${snapshot.school} 안전점검\n${snapshot.label}에는 미점검 장소가 없어요.`;
  const lines = [`${snapshot.school} 안전점검`, `${snapshot.label}에 아직 점검하지 않은 장소예요.`];
  for (const group of snapshot.missedByOwner) {
    for (const place of group.places) lines.push(`• ${place} (${group.owner})`);
  }
  return lines.join("\n");
}

export function hanDate(ymd: string) {
  const [year, month, day] = ymd.split("-");
  return `${year}. ${Number(month)}. ${Number(day)}.`;
}
