import { addMonthsYmd, localDay, locText, pad, yearLabel } from "./format";
import { checklistCovers, placeInspected, type InspectionSheet } from "./inspection-done";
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

export function buildReport(input: {
  school: string;
  yearMode: YearMode;
  locations: Location[];
  records: Fault[];
  kind: ReportKind;
  ym: string;
  today?: string;
  author?: string;
  fontBase?: string;
  checklists?: InspectionSheet[];
}): BuiltReport {
  const today = input.today || localDay(new Date().toISOString());
  const now = new Date(`${today}T12:00:00`);
  const period = reportPeriod(input.kind, input.yearMode, input.ym, now);
  const yl = yearLabel(input.yearMode, new Date(`${period.from}T12:00:00`));
  const school = input.school || "우리 학교";
  const inPeriod = input.records.filter((row) => {
    if (row.test) return false;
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
  const sheets = input.checklists || [];
  const seen = (locId: string) => placeInspected(sheets, locId, period.from, period.to);
  const active = input.locations.filter((loc) => loc.active || per.has(loc.id) || seen(loc.id));
  const okN = inPeriod.filter((row) => row.status === "양호").length;
  const faults = inPeriod.filter((row) => row.status && row.status !== "양호");
  const doneN = faults.filter((row) => row.status === "완료").length;
  const checkedPlaces = active.filter((loc) => seen(loc.id)).length;
  const stillOpen = input.records.filter((row) => !row.test && (row.status === "접수" || row.status === "수리중")).length;
  const placeRows = active
    .map((loc, index) => {
      const group = per.get(loc.id);
      const inspected = seen(loc.id);
      const result = !inspected ? '<span class="no">기록 없음</span>' : group?.bad ? `<span class="bad">이상발견 ${group.bad}</span>` : '<span class="ok">이상없음</span>';
      return `<tr data-pdf-block data-pdf-table="places"><td>${index + 1}</td><td>${esc(locText(loc))}</td><td>${esc(loc.fields || "-")}</td><td>${esc(loc.cycle || "월간")}</td><td>${esc(loc.owner || "-")}</td><td>${group ? group.n : 0}</td><td>${esc(group?.last || "-")}</td><td>${esc(group?.by || "")}</td><td>${result}</td></tr>`;
    })
    .join("");
  const faultRows = faults
    .map((row, index) => {
      const duePast = row.due && row.due < today && row.status !== "완료";
      const cls = row.status === "완료" ? "ok" : duePast ? "no" : "bad";
      const status = row.status === "수리중" ? "조치중" : row.status;
      return `<tr data-pdf-block data-pdf-table="faults"><td class="nw">${index + 1}</td><td class="nw">${esc(localDay(row.at))}</td><td>${esc(row.location)}</td><td class="nw">${esc(row.field)}</td><td>${esc(row.etc || row.item)}${row.urgent ? " (긴급)" : ""}</td><td class="nw ${cls}">${esc(status)}</td><td class="nw">${esc(row.owner || "-")}</td><td class="nw">${esc(row.doneAt ? localDay(row.doneAt) : "-")}</td></tr>`;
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
      byMonth.set(key, group);
    }
    for (const sheet of sheets) {
      if (!checklistCovers(sheet, period.from, period.to)) continue;
      const group = byMonth.get(sheet.ym) || { ok: 0, bad: 0, places: new Set<string>() };
      group.places.add(sheet.locId);
      byMonth.set(sheet.ym, group);
    }
    const lines = [...byMonth.keys()]
      .sort()
      .map((key) => {
        const group = byMonth.get(key)!;
        return `<tr data-pdf-block data-pdf-table="months"><td>${key}</td><td>${group.places.size}</td><td>${group.ok}</td><td>${group.bad}</td></tr>`;
      })
      .join("");
    monthTable = `<h2 data-pdf-block data-pdf-keep="1">월별 점검 현황</h2><table><tr data-pdf-block="head" data-pdf-table="months"><th>월</th><th>기록 있는 곳</th><th>양호 기록</th><th>고장 기록</th></tr>${lines || '<tr data-pdf-block data-pdf-table="months"><td colspan="4">기록이 없습니다.</td></tr>'}</table>`;
  }
  const people = new Map<string, { n: number; c: number }>();
  for (const loc of active.filter((item) => item.active)) {
    const key = loc.owner || "(미지정)";
    const group = people.get(key) || { n: 0, c: 0 };
    group.n += 1;
    if (seen(loc.id)) group.c += 1;
    people.set(key, group);
  }
  const personRows = [...people.entries()]
    .map(([name, group]) => `<tr data-pdf-block data-pdf-table="people"><td>${esc(name)}</td><td>${group.n}</td><td>${group.c}</td><td>${group.n ? Math.round((group.c * 100) / group.n) : 0}%</td></tr>`)
    .join("");
  const base = (input.fontBase || "").replace(/\/$/, "");
  const css = [
    `/*__FONTS__*/@font-face{font-family:"Noto Sans KR";src:url("${base}/fonts/noto-sans-kr-400.woff2") format("woff2");font-weight:400;font-style:normal}`,
    `@font-face{font-family:"Noto Sans KR";src:url("${base}/fonts/noto-sans-kr-700.woff2") format("woff2");font-weight:700;font-style:normal}`,
    '@page{size:A4;margin:16mm 14mm}body{margin:0;background:#fff}',
    '.month-report{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;font-size:10pt;color:#1c2430;margin:0;background:#fff;width:794px;box-sizing:border-box;padding:24px 28px 20px}',
    "h1{font-size:16pt;margin:0 0 4px;color:#1a334d;text-align:center}.sub{color:#3e4c5c;margin:0 0 12px;text-align:center}h2{font-size:12pt;color:#1a334d;border-left:3px solid #1f4b7a;padding-left:8px;margin:16px 0 6px;break-after:avoid;page-break-after:avoid}",
    "table{border-collapse:collapse;width:100%}th,td{border:1px solid #d5deea;padding:6px 6px 7px;font-size:9pt;text-align:left;vertical-align:top;line-height:1.5}th{background:#e6eef6;color:#1a334d;white-space:nowrap}.nw{white-space:nowrap}tr{break-inside:avoid;page-break-inside:avoid}",
    ".kp td{border:none;padding:0 6px 0 0;width:16.6%}.box{border:1px solid #d5deea;border-top:3px solid #1f4b7a;border-radius:8px;padding:8px 4px;text-align:center}.box b{display:block;font-size:15pt;color:#1a334d}.box span{display:block;font-size:8pt;line-height:1.35}",
    ".basis{margin:8px 0 0;color:#475569;font-size:8.5pt;line-height:1.5}",
    ".ok{color:#15803d;font-weight:700}.bad{color:#c2410c;font-weight:700}.no{color:#b91c1c;font-weight:700}",
    ".sign{margin:20px 0 0;padding:4px 12px 12px;line-height:2;text-align:right;white-space:nowrap}",
  ].join("");
  const box = (value: number, label: string) => `<td><div class="box"><b>${value}</b><span>${esc(label)}</span></div></td>`;
  const title = `${yl} ${school} 시설 안전점검 보고서`;
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body><div class="month-report">
<h1>${esc(title)}</h1><p class="sub">${esc(period.label)} (${period.from} ~ ${period.to}) · 작성일 ${esc(today)}${input.author ? ` · ${esc(input.author)}` : ""}</p>
<table class="kp"><tr data-pdf-block>${box(active.length, "등록 장소")}${box(checkedPlaces, "기록 있는 곳")}${box(okN, "양호 기록")}${box(faults.length, "고장 기록")}${box(doneN, "완료 고장")}${box(stillOpen, "미처리 고장")}</tr></table>
<p class="basis" data-pdf-block>기록 있는 곳은 그 기간에 체크리스트를 제출한 장소입니다. 고장 신고만으로는 완료가 되지 않습니다. 양호·고장 건수는 점검 기록 기준입니다.</p>
${monthTable}
<h2 data-pdf-block data-pdf-keep="1">장소별 점검 현황</h2><table><tr data-pdf-block="head" data-pdf-table="places"><th>No</th><th>장소</th><th>점검분야</th><th>주기</th><th>담당자</th><th>횟수</th><th>최근 점검</th><th>점검자</th><th>결과</th></tr>${placeRows || '<tr data-pdf-block data-pdf-table="places"><td colspan="9">등록된 장소가 없습니다.</td></tr>'}</table>
<h2 data-pdf-block data-pdf-keep="1">담당자별 점검 현황</h2><table><tr data-pdf-block="head" data-pdf-table="people"><th>담당자</th><th>담당 장소</th><th>기록 있는 곳</th><th>점검률</th></tr>${personRows || '<tr data-pdf-block data-pdf-table="people"><td colspan="4">-</td></tr>'}</table>
<h2 data-pdf-block data-pdf-keep="1">이상 발견 · 조치 내역</h2><table><tr data-pdf-block="head" data-pdf-table="faults"><th>No</th><th>발견일</th><th>장소</th><th>분야</th><th>내용</th><th>상태</th><th>조치 담당</th><th>완료일</th></tr>${faultRows || '<tr data-pdf-block data-pdf-table="faults"><td colspan="8">이상 발견 기록이 없습니다.</td></tr>'}</table>
<p class="sign" data-pdf-block>점검 책임자 __________ (인)&nbsp;&nbsp;&nbsp;확인 __________ (인)</p>
</div></body></html>`;
  const filename = `${yl}_${fileSafe(school)}_안전점검보고서_${input.kind === "year" ? "연간" : input.ym}.pdf`;
  return { html, filename, title, label: period.label, from: period.from, to: period.to };
}

export function nextEvidenceDate(done: string, months: number) {
  if (!months) return "";
  return addMonthsYmd(done, months);
}
