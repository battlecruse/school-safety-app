import { addMonthsYmd, localDay, locText, pad, yearLabel } from "./format";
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
  const active = input.locations.filter((loc) => loc.active || per.has(loc.id));
  const okN = inPeriod.filter((row) => row.status === "양호").length;
  const faults = inPeriod.filter((row) => row.status && row.status !== "양호");
  const doneN = faults.filter((row) => row.status === "완료").length;
  const checkedPlaces = active.filter((loc) => per.has(loc.id)).length;
  const stillOpen = input.records.filter((row) => !row.test && (row.status === "접수" || row.status === "수리중")).length;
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
  const base = (input.fontBase || "").replace(/\/$/, "");
  const css = [
    `/*__FONTS__*/@font-face{font-family:"Noto Sans KR";src:url("${base}/fonts/noto-sans-kr-400.woff2") format("woff2");font-weight:400;font-style:normal}`,
    `@font-face{font-family:"Noto Sans KR";src:url("${base}/fonts/noto-sans-kr-700.woff2") format("woff2");font-weight:700;font-style:normal}`,
    '@page{size:A4;margin:14mm}body{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;font-size:9.5pt;color:#1f2937;margin:0;background:#fff;width:794px;box-sizing:border-box;padding:36px}',
    "h1{font-size:17pt;margin:0 0 2px;color:#1e3a8a}.sub{color:#475569;margin:0 0 12px}h2{font-size:11.5pt;color:#1e3a8a;border-left:4px solid #3b82f6;padding-left:8px;margin:16px 0 6px}",
    "table{border-collapse:collapse;width:100%}th,td{border:1px solid #cbd5e1;padding:4px 5px;font-size:8.5pt;text-align:left;vertical-align:top}th{background:#e8efff;color:#1e3a8a}",
    ".kp td{border:none;padding:0 6px 0 0;width:16.6%}.box{border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;text-align:center}.box b{display:block;font-size:15pt;color:#1e3a8a}",
    ".ok{color:#15803d;font-weight:700}.bad{color:#c2410c;font-weight:700}.no{color:#b91c1c;font-weight:700}.sign{margin-top:22px;text-align:right}",
  ].join("");
  const box = (value: number, label: string) => `<td><div class="box"><b>${value}</b>${esc(label)}</div></td>`;
  const title = `${yl} ${school} 시설 안전점검 보고서`;
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body>
<h1>${esc(title)}</h1><p class="sub">${esc(period.label)} (${period.from} ~ ${period.to}) · 작성일 ${esc(today)}${input.author ? ` · ${esc(input.author)}` : ""}</p>
<table class="kp"><tr>${box(active.length, "점검 장소")}${box(checkedPlaces, "점검한 장소")}${box(okN, "이상 없음")}${box(faults.length, "이상 발견")}${box(doneN, "조치 완료")}${box(stillOpen, "현재 미조치")}</tr></table>
${monthTable}
<h2>장소별 점검 현황</h2><table><tr><th>No</th><th>장소</th><th>점검분야</th><th>주기</th><th>담당자</th><th>횟수</th><th>최근 점검</th><th>점검자</th><th>결과</th></tr>${placeRows || '<tr><td colspan="9">등록된 장소가 없습니다.</td></tr>'}</table>
<h2>담당자별 점검 현황</h2><table><tr><th>담당자</th><th>담당 장소</th><th>점검한 장소</th><th>점검률</th></tr>${personRows || '<tr><td colspan="4">-</td></tr>'}</table>
<h2>이상 발견 · 조치 내역</h2><table><tr><th>No</th><th>발견일</th><th>장소</th><th>분야</th><th>내용</th><th>상태</th><th>조치 담당</th><th>완료일</th></tr>${faultRows || '<tr><td colspan="8">이상 발견 기록이 없습니다.</td></tr>'}</table>
<p class="sign">점검 책임자: ________________ (인)　　확인: ________________ (인)</p>
</body></html>`;
  const filename = `${yl}_${fileSafe(school)}_안전점검보고서_${input.kind === "year" ? "연간" : input.ym}_그록.pdf`;
  return { html, filename, title, label: period.label, from: period.from, to: period.to };
}

export function nextEvidenceDate(done: string, months: number) {
  if (!months) return "";
  return addMonthsYmd(done, months);
}
