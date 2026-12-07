import { suggestGuideArea } from "@/data/inspectionGuide";
import { normCycle, seoulDay } from "./format";
import type { Location } from "./types";

export type PlaceRow = {
  line: number;
  type: "교내" | "교외";
  building: string;
  floor: string;
  place: string;
  fields: string;
  cycle: string;
  owner: string;
  contact: string;
  note: string;
};

export type PlaceDiff = {
  add: { name: string; row: PlaceRow }[];
  change: { name: string; id: string; diffs: string[] }[];
  off: { name: string; id: string }[];
  same: number;
  skipped: { line: number; name: string; why: string }[];
};

const HEADERS: Record<string, RegExp> = {
  type: /^(교내외|교내\/교외|구분|실내외)$/,
  building: /^(구역\/건물|구역|건물|건물명|동|동명|구역명|위치)$/,
  floor: /^(층|층수|층별)$/,
  place: /^(장소|장소명|점검장소|점검장소명|실명|실|공간|공간명|시설명|위치명)$/,
  fields: /^(점검분야|분야|점검항목|점검종류|종류)$/,
  cycle: /^(점검주기|주기|점검빈도|빈도)$/,
  owner: /^(담당자|담당|담당교사|담당자명|담당자이름|책임자|관리자|관리책임자)$/,
  note: /^(비고|메모|참고)$/,
};

const OUTDOOR = /운동장|놀이|담장|울타리|통학로|교문|화단|주차|옥외|실외/;

export function placeKey(building: string, floor: string, place: string) {
  return [building, floor, place].map((part) => part.trim().toLowerCase()).join("|");
}

export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

export function parsePlaceRows(raw: string[][]) {
  if (!raw.length) throw new Error("파일에 내용이 없어요.");
  if (raw.length > 600) throw new Error("한 번에 600줄까지 올릴 수 있어요.");
  let header = -1;
  let map: Record<string, number> = {};
  for (let i = 0; i < Math.min(10, raw.length); i += 1) {
    const found: Record<string, number> = {};
    (raw[i] || []).slice(0, 25).forEach((cell, index) => {
      const key = String(cell || "").replace(/\s|\(.*?\)|\*/g, "");
      if (/^담당자(연락|메일|이메일|전화|구글계정)/.test(key) || /연락|메일|전화|계정/.test(key)) {
        if (!("contact" in found)) found.contact = index;
        return;
      }
      for (const field of Object.keys(HEADERS)) {
        if (!(field in found) && HEADERS[field].test(key)) found[field] = index;
      }
    });
    if ("place" in found || "building" in found) {
      header = i;
      map = found;
      break;
    }
  }
  if (header < 0) throw new Error('머리글에서 "장소명" 또는 "구역/건물" 칸을 찾지 못했어요.');
  const items: PlaceRow[] = [];
  const skipped: PlaceDiff["skipped"] = [];
  const seen = new Set<string>();
  const get = (row: string[], field: string) => (field in map ? String(row[map[field]] || "").trim() : "");
  for (let index = header + 1; index < raw.length; index += 1) {
    const row = (raw[index] || []).map((cell) => String(cell || "").trim());
    const place = get(row, "place");
    const building = get(row, "building");
    if (!place && !building) continue;
    const outdoor = OUTDOOR.test(`${building} ${place}`);
    const item: PlaceRow = {
      line: index + 1,
      type: get(row, "type") === "교외" || outdoor ? "교외" : "교내",
      building,
      floor: get(row, "floor"),
      place: place || building,
      fields: get(row, "fields"),
      cycle: normCycle(get(row, "cycle")),
      owner: get(row, "owner"),
      contact: get(row, "contact"),
      note: get(row, "note"),
    };
    const key = placeKey(item.building, item.floor, item.place);
    if (seen.has(key)) {
      skipped.push({ line: item.line, name: item.place, why: "같은 장소가 두 번 있어요" });
      continue;
    }
    seen.add(key);
    items.push(item);
  }
  if (!items.length) throw new Error("올릴 장소가 없어요. 장소명 칸이 비어 있는지 확인해 주세요.");
  return { items, skipped, columns: map };
}

export function diffPlaces(items: PlaceRow[], locations: Location[], deactivate: boolean, skipped: PlaceDiff["skipped"] = []): PlaceDiff {
  const byKey = new Map(locations.map((loc) => [placeKey(loc.building, loc.floor, loc.place), loc]));
  const taken = new Set<string>();
  const add: PlaceDiff["add"] = [];
  const change: PlaceDiff["change"] = [];
  let same = 0;
  for (const item of items) {
    const name = [item.building, item.floor, item.place].filter(Boolean).join(" ");
    const current = byKey.get(placeKey(item.building, item.floor, item.place));
    if (!current) {
      add.push({ name, row: item });
      continue;
    }
    taken.add(current.id);
    const diffs: string[] = [];
    if (item.type !== current.type) diffs.push(`구분 ${current.type} → ${item.type}`);
    if (item.owner !== current.owner) diffs.push(`담당자 ${current.owner || "-"} → ${item.owner || "-"}`);
    if (item.contact.includes("@") && item.contact.toLowerCase() !== current.ownerEmail) {
      diffs.push(`구글 계정 ${current.ownerEmail || "-"} → ${item.contact}`);
    }
    if (item.fields !== current.fields) diffs.push(`분야 ${current.fields || "-"} → ${item.fields || "-"}`);
    if (item.cycle !== normCycle(current.cycle)) diffs.push(`주기 ${normCycle(current.cycle)} → ${item.cycle}`);
    if (item.note !== current.note) diffs.push(`비고 ${current.note || "-"} → ${item.note || "-"}`);
    if (!current.active) diffs.push("다시 사용");
    if (diffs.length) change.push({ name, id: current.id, diffs });
    else same += 1;
  }
  const off = deactivate
    ? locations
        .filter((loc) => loc.active && !taken.has(loc.id))
        .map((loc) => ({ id: loc.id, name: [loc.building, loc.floor, loc.place].filter(Boolean).join(" ") }))
    : [];
  return { add, change, off, same, skipped };
}

export function applyPlaceDiff(locations: Location[], parsed: PlaceRow[], diff: PlaceDiff, makeId: () => string) {
  const next = locations.map((loc) => ({ ...loc }));
  const byId = new Map(next.map((loc) => [loc.id, loc]));
  for (const item of parsed) {
    const current = next.find((loc) => placeKey(loc.building, loc.floor, loc.place) === placeKey(item.building, item.floor, item.place));
    if (!current) continue;
    current.type = item.type;
    current.owner = item.owner;
    if (item.contact.includes("@")) current.ownerEmail = item.contact.toLowerCase();
    current.fields = item.fields;
    current.cycle = item.cycle;
    current.note = item.note;
    current.active = true;
  }
  for (const item of diff.off) {
    const loc = byId.get(item.id);
    if (loc) loc.active = false;
  }
  for (const item of diff.add) {
    next.push({
      id: makeId(),
      type: item.row.type,
      building: item.row.building,
      floor: item.row.floor,
      place: item.row.place,
      owner: item.row.owner,
      ownerEmail: item.row.contact,
      fav: false,
      active: true,
      deputy: "",
      deputyEmail: "",
      deputyStart: "",
      deputyEnd: "",
      fields: item.row.fields,
      cycle: item.row.cycle,
      note: item.row.note,
      created: seoulDay(),
      guideArea: suggestGuideArea(`${item.row.building} ${item.row.place}`),
    });
  }
  return next;
}

export const PLACE_TEMPLATE = "구역/건물,층,장소명,점검분야,점검주기,담당자,담당자 구글 계정,비고\n본관,1층,교무실,소방·전기,월간,,,\n";
