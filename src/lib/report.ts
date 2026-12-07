import { addMonthsYmd, localDay, locText, pad, yearLabel } from "./format";
import { monthSnapshot } from "./month-result";
import type { Fault, Location, YearMode } from "./types";

export type ReportKind = "month" | "year";

export type BuiltReport = {
  html: string;
  filename: string;
  title: string;
  label: string;
  from: string;
  to: string;
};

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function monthEnd(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return `${ym}-${pad(last)}`;
}

function schoolYear(now: Date, mode: YearMode) {
  const year = now.getFullYear();
  if (mode === "cal") return year;
  return now.getMonth() + 1 >= 3 ? year : year - 1;
}

export function reportPeriod(kind: ReportKind, mode: YearMode, ym: string, today = new Date()) {
  if (kind === "month") {
    const year = Number(ym.slice(0, 4));
    const month = Number(ym.slice(5, 7));
    return { from: `${ym}-01`, to: monthEnd(ym), label: `${year}년 ${month}월` };
  }
  const start = schoolYear(today, mode);
  if (mode === "cal") return { from: `${start}-01-01`, to: `${start}-12-31`, label: `${start}년 연간` };
  const endDay = new Date(start + 1, 2, 0).getDate();
  return { from: `${start}-03-01`, to: `${start + 1}-02-${pad(endDay)}`, label: `${start}학년도 연간` };
}

export function recentMonths(today = new Date(), count = 12) {
  const months: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    months.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
  }
  return months;
}

function fileSafe(name: string) {
  return name.replace(/[\\/:*?"<>|]/g, " ").trim() || "학교";
}

export type ReportOptions = {
  school: string;
  yearMode: YearMode;
  locations: Location[];
  records: Fault[];
  kind: ReportKind;
  ym: string;
  today?: string;
  author?: string;
  fontBase?: string;
  includeTest?: boolean;
  signature?: boolean;
  photos?: boolean;
};

export function buildReport(input: ReportOptions): BuiltReport {
  if (input.kind === "month") return buildMonthResult(input);
  return buildYearReport(input);
}

function buildMonthResult(input: ReportOptions): BuiltReport {
  const today = input.today || localDay(new Date().toISOString());
  const school = input.school || "우리 학교";
  const snap = monthSnapshot({
    school,
    ym: input.ym,
    locations: input.locations,
    records: input.records,
    today,
    includeTest: input.includeTest,
  });
  const yl = yearLabel(input.yearMode, new Date(`${snap.from}T12:00:00`));
  const month = Number(input.ym.slice(5, 7));
  const byId = new Map(input.locations.map((loc) => [loc.id, loc]));
  const photos = input.photos !== false;
  const placeRows = snap.places
    .map((row, index) => {
      const loc = byId.get(row.locId);
      const result = row.result === "미점검" ? '<span class="no">미점검</span>' : row.result === "이상발견" ? `<span class="bad">이상발견 ${row.bad}</span>` : '<span class="ok">이상없음</span>';
      const note = row.openFaults ? `미조치 ${row.openFaults}` : "";
      return `<tr><td>${index + 1}</td><td>${esc(row.name)}</td><td>${esc(loc?.fields || "-")}</td><td>${esc(loc?.cycle || "월간")}</td><td>${esc(row.owner)}</td><td>${row.checks}</td><td>${esc(row.last || "-")}</td><td>${esc(row.checker || "")}</td><td>${result}</td><td>${esc(note)}</td></tr>`;
    })
    .join("");
  const people = new Map<string, { n: number; c: number }>();
  for (const loc of input.locations.filter((item) => item.active)) {
    const key = loc.owner || "(미지정)";
    const group = people.get(key) || { n: 0, c: 0 };
    group.n += 1;
    const row = snap.places.find((item) => item.locId === loc.id);
    if (row && row.checks > 0) group.c += 1;
    people.set(key, group);
  }
  const personRows = [...people.entries()]
    .map(([name, group]) => `<tr><td>${esc(name)}</td><td>${group.n}</td><td>${group.c}</td><td>${group.n ? Math.round((group.c * 100) / group.n) : 0}%</td></tr>`)
    .join("");
  const photoSlot = (label: string, id: string, url: string) => {
    if (url.startsWith("data:image/")) return `<div class="shot"><div class="cap">${esc(label)}</div><img src="${esc(url)}" alt="${esc(label)}"></div>`;
    return `<div class="shot"><div class="cap">${esc(label)}</div><div class="ph" data-photo-id="${esc(id)}" data-photo-url="${esc(url)}">사진 없음</div></div>`;
  };
  const faultBlocks = snap.faults
    .map((row) => {
      const duePast = row.due && row.due < today && row.status !== "완료";
      const cls = row.status === "완료" ? "ok" : duePast ? "no" : "bad";
      const status = row.status === "수리중" ? "조치중" : row.status;
      const content = `${esc(row.etc || row.item || "-")}${row.urgent ? " (긴급)" : ""}${row.memo ? `<br><span class="memo">${esc(row.memo)}</span>` : ""}`;
      const shots = photos ? `<div class="pair">${photoSlot("조치 전", row.beforeId, row.beforeUrl)}${photoSlot("조치 후", row.afterId, row.afterUrl)}</div>` : "";
      return `<section class="fault"><table>
<tr><th>발견일 / 장소 / 분야 / 긴급</th><td>${esc(localDay(row.at))} / ${esc(row.location)} / ${esc(row.field)} / ${row.urgent ? "긴급" : "-"}</td></tr>
<tr><th>내용</th><td>${content}</td></tr>
<tr><th>상태</th><td class="${cls}">${esc(status)}</td></tr>
<tr><th>조치 방법</th><td>${esc(row.method || "-")}</td></tr>
<tr><th>조치 내용</th><td>${esc(row.doneNote || "-")}</td></tr>
<tr><th>조치 담당 / 완료일</th><td>${esc(row.owner || "-")} / ${esc(row.doneAt ? localDay(row.doneAt) : "-")}</td></tr>
</table>${shots}</section>`;
    })
    .join("");
  const base = (input.fontBase || "").replace(/\/$/, "");
  const css = reportCss(base);
  const box = (value: number, label: string) => `<td><div class="box"><b>${value}</b>${esc(label)}</div></td>`;
  const title = `${yl} ${school} ${month}월 시설 안전점검 결과 보고`;
  const sign = input.signature === false ? "" : `<p class="sign">점검 책임자: ________________ (인)　　확인: ________________ (인)</p>`;
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body>
<h1>${esc(title)}</h1><p class="sub">${esc(snap.label)} (${snap.from} ~ ${snap.to}) · 작성일 ${esc(today)}${input.author ? ` · ${esc(input.author)}` : ""}</p>
<table class="kp"><tr>${box(snap.activePlaces, "점검 장소")}${box(snap.checkedPlaces, "점검한 장소")}${box(snap.okPlaces, "이상 없음")}${box(snap.badPlaces, "이상 발견")}${box(snap.doneFaults, "조치 완료")}${box(snap.openFaults, "미조치")}</tr></table>
<h2>장소별 점검 현황</h2><table><tr><th>No</th><th>장소</th><th>점검분야</th><th>주기</th><th>담당자</th><th>횟수</th><th>최근 점검</th><th>점검자</th><th>결과</th><th>비고</th></tr>${placeRows || '<tr><td colspan="10">등록된 장소가 없습니다.</td></tr>'}</table>
<h2>담당자별 점검 현황</h2><table><tr><th>담당자</th><th>담당 장소</th><th>점검한 장소</th><th>점검률</th></tr>${personRows || '<tr><td colspan="4">-</td></tr>'}</table>
<h2>이상 발견 · 조치 내역</h2>${faultBlocks || "<p>이상 발견 기록이 없습니다.</p>"}
${sign}
</body></html>`;
  const filename = `${yl}_${fileSafe(school)}_안전점검결과보고_${input.ym}_그록.pdf`;
  return { html, filename, title, label: snap.label, from: snap.from, to: snap.to };
}

function buildYearReport(input: ReportOptions): BuiltReport {
  const today = input.today || localDay(new Date().toISOString());
  const now = new Date(`${today}T12:00:00`);
  const period = reportPeriod("year", input.yearMode, input.ym, now);
  const yl = yearLabel(input.yearMode, new Date(`${period.from}T12:00:00`));
  const school = input.school || "우리 학교";
  const inPeriod = input.records.filter((row) => {
    if (!input.includeTest && row.test) return false;
    const day = localDay(row.at);
    return day >= period.from && day <= period.to;
  });
  const per = new Map<string, { n: number; bad: number; last: string; by: string }>();
  for (const row of inPeriod) {
    if (!row.locId) continue;
    const group = per.get(row.locId) || { n: 0, bad: 0, last: "", by: "" };
    group.n += 1;
    if (row.status !== "양호") group.bad += 1;
    const stamp = localDay(row.at);
    if (stamp >= group.last) {
      group.last = stamp;
      group.by = row.checker;
    }
    per.set(row.locId, group);
  }
  const active = input.locations.filter((loc) => loc.active || per.has(loc.id));
  const okN = inPeriod.filter((row) => row.status === "양호").length;
  const faults = inPeriod.filter((row) => row.status && row.status !== "양호");
  const doneN = faults.filter((row) => row.status === "완료").length;
  const checkedPlaces = active.filter((loc) => per.has(loc.id)).length;
  const stillOpen = inPeriod.filter((row) => row.status === "접수" || row.status === "수리중").length;
  const placeRows = active
    .map((loc, index) => {
      const group = per.get(loc.id);
      const result = !group ? '<span class="no">미점검</span>' : group.bad ? `<span class="bad">이상발견 ${group.bad}</span>` : '<span class="ok">이상없음</span>';
      return `<tr><td>${index + 1}</td><td>${esc(locText(loc))}</td><td>${esc(loc.fields || "-")}</td><td>${esc(loc.cycle || "월간")}</td><td>${esc(loc.owner || "-")}</td><td>${group ? group.n : 0}</td><td>${esc(group?.last || "-")}</td><td>${esc(group?.by || "")}</td><td>${result}</td></tr>`;
    })
    .join("");
  const faultRows = faults
    .map((row, index) => {
      const duePast = row.due && row.due < today && row.status !== "완료";
      const cls = row.status === "완료" ? "ok" : duePast ? "no" : "bad";
      const status = row.status === "수리중" ? "조치중" : row.status;
      return `<tr><td>${index + 1}</td><td>${esc(localDay(row.at))}</td><td>${esc(row.location)}</td><td>${esc(row.field)}</td><td>${esc(row.etc || row.item)}${row.urgent ? " (긴급)" : ""}</td><td class="${cls}">${esc(status)}</td><td>${esc(row.owner || "-")}</td><td>${esc(row.doneAt ? localDay(row.doneAt) : "-")}</td></tr>`;
    })
    .join("");
  let monthTable = "";
  if (input.kind === "year") {
    const byMonth = new Map<string, { ok: number; bad: number; places: Set<string> }>();
    for (const row of inPeriod) {
      const key = localDay(row.at).slice(0, 7);
      const group = byMonth.get(key) || { ok: 0, bad: 0, places: new Set<string>() };
      if (row.status === "양호") group.ok += 1;
      else group.bad += 1;
      if (row.locId) group.places.add(row.locId);
      byMonth.set(key, group);
    }
    const lines = [...byMonth.keys()]
      .sort()
      .map((key) => {
        const group = byMonth.get(key)!;
        return `<tr><td>${key}</td><td>${group.places.size}</td><td>${group.ok}</td><td>${group.bad}</td></tr>`;
      })
      .join("");
    monthTable = `<h2>월별 점검 현황</h2><table><tr><th>월</th><th>점검한 장소</th><th>이상 없음</th><th>이상 발견</th></tr>${lines || '<tr><td colspan="4">기록이 없습니다.</td></tr>'}</table>`;
  }
  const people = new Map<string, { n: number; c: number }>();
  for (const loc of active.filter((item) => item.active)) {
    const key = loc.owner || "(미지정)";
    const group = people.get(key) || { n: 0, c: 0 };
    group.n += 1;
    if (per.has(loc.id)) group.c += 1;
    people.set(key, group);
  }
  const personRows = [...people.entries()]
    .map(([name, group]) => `<tr><td>${esc(name)}</td><td>${group.n}</td><td>${group.c}</td><td>${group.n ? Math.round((group.c * 100) / group.n) : 0}%</td></tr>`)
    .join("");
  const css = reportCss((input.fontBase || "").replace(/\/$/, ""));
  const box = (value: number, label: string) => `<td><div class="box"><b>${value}</b>${esc(label)}</div></td>`;
  const title = `${yl} ${school} 시설 안전점검 보고서`;
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body>
<h1>${esc(title)}</h1><p class="sub">${esc(period.label)} (${period.from} ~ ${period.to}) · 작성일 ${esc(today)}${input.author ? ` · ${esc(input.author)}` : ""}</p>
<table class="kp"><tr>${box(active.length, "점검 장소")}${box(checkedPlaces, "점검한 장소")}${box(okN, "이상 없음")}${box(faults.length, "이상 발견")}${box(doneN, "조치 완료")}${box(stillOpen, "미조치")}</tr></table>
${monthTable}
<h2>장소별 점검 현황</h2><table><tr><th>No</th><th>장소</th><th>점검분야</th><th>주기</th><th>담당자</th><th>횟수</th><th>최근 점검</th><th>점검자</th><th>결과</th></tr>${placeRows || '<tr><td colspan="9">등록된 장소가 없습니다.</td></tr>'}</table>
<h2>담당자별 점검 현황</h2><table><tr><th>담당자</th><th>담당 장소</th><th>점검한 장소</th><th>점검률</th></tr>${personRows || '<tr><td colspan="4">-</td></tr>'}</table>
<h2>이상 발견 · 조치 내역</h2><table><tr><th>No</th><th>발견일</th><th>장소</th><th>분야</th><th>내용</th><th>상태</th><th>조치 담당</th><th>완료일</th></tr>${faultRows || '<tr><td colspan="8">이상 발견 기록이 없습니다.</td></tr>'}</table>
<p class="sign">점검 책임자: ________________ (인)　　확인: ________________ (인)</p>
</body></html>`;
  const filename = `${yl}_${fileSafe(school)}_안전점검보고서_${input.kind === "year" ? "연간" : input.ym}_그록.pdf`;
  return { html, filename, title, label: period.label, from: period.from, to: period.to };
}

function reportCss(base: string) {
  return [
    `/*__FONTS__*/@font-face{font-family:"Noto Sans KR";src:url("${base}/fonts/noto-sans-kr-400.woff2") format("woff2");font-weight:400;font-style:normal}`,
    `@font-face{font-family:"Noto Sans KR";src:url("${base}/fonts/noto-sans-kr-700.woff2") format("woff2");font-weight:700;font-style:normal}`,
    '@page{size:A4;margin:14mm}body{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;font-size:9.5pt;color:#1f2937;margin:0;background:#fff;width:794px;box-sizing:border-box;padding:36px}',
    "h1{font-size:17pt;margin:0 0 2px;color:#1e3a8a}.sub{color:#475569;margin:0 0 12px}h2{font-size:11.5pt;color:#1e3a8a;border-left:4px solid #3b82f6;padding-left:8px;margin:16px 0 6px}",
    "table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:4px 5px;font-size:8.5pt;text-align:left;vertical-align:top}th{background:#e8efff;color:#1e3a8a}",
    ".kp td{border:none;padding:0 6px 0 0;width:16.6%}.box{border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;text-align:center}.box b{display:block;font-size:15pt;color:#1e3a8a}",
    ".ok{color:#15803d;font-weight:700}.bad{color:#c2410c;font-weight:700}.no{color:#b91c1c;font-weight:700}.sign{margin-top:22px;text-align:right}",
    ".fault{margin:0 0 10px;break-inside:avoid}.pair{display:flex;gap:8px;margin-top:6px}.shot{flex:1;border:1px solid #cbd5e1;border-radius:6px;padding:6px;text-align:center}.shot .cap{font-size:8pt;color:#475569;margin-bottom:4px}.shot img{max-height:42mm;max-width:100%;object-fit:contain}.ph{color:#94a3b8;padding:14px 0}.memo{display:block;color:#475569;margin-top:2px}",
  ].join("");
}

export function nextEvidenceDate(done: string, months: number) {
  if (!months) return "";
  return addMonthsYmd(done, months);
}
