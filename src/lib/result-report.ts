import { withBase } from "./base-path";
import { checklistBoard } from "./checklist";
import { localDay, locText, monthKey } from "./format";
import { monthSnapshot } from "./month-result";
import { driveIdFromUrl } from "./photo-copy";
import type { Checklist, Fault, Location } from "./types";

export type ResultFinding = {
  key: string;
  place: string;
  area: string;
  title: string;
  mark: "△" | "✕";
  memo: string;
  fixNote: string;
  doneNote: string;
  status: "완료" | "조치 중" | "조치 예정";
  plan: ActionPlan;
  source: "check" | "other";
  spot: string;
  when: string;
  budget: string;
  photo: string;
  photoId: string;
  afterPhoto: string;
  afterPhotoId: string;
};

export type ActionPlan = "현지시정" | "보수보강" | "정밀안전진단";

export type MonthResult = {
  ym: string;
  label: string;
  from: string;
  to: string;
  term: string;
  title: string;
  school: string;
  places: { name: string; area: string; owner: string; submitted: boolean; submittedAt: string; O: number; T: number; X: number; fixNote: string; result: "이상없음" | "관찰" | "조치필요" | "미제출"; items: { title: string; mark: "O" | "T" | "X" | "" }[] }[];
  areas: { area: string; places: number; submitted: number; O: number; T: number; X: number }[];
  marks: { O: number; T: number; X: number };
  submitted: number;
  total: number;
  missed: string[];
  checkers: string[];
  author: string;
  /** 학교설정에 적은 담당자. 비어 있으면 기안문에 담당자 줄을 넣지 않습니다. */
  officer: string;
  written: string;
  open: number;
  docTitle: string;
  findings: ResultFinding[];
  summaryFile: string;
  gianFile: string;
};

function esc(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function fileSafe(name: string) {
  return name.replace(/[\\/:*?"<>|]/g, " ").trim() || "학교";
}

export function termLabel(ym: string) {
  const year = Number(ym.slice(0, 4));
  const month = Number(ym.slice(5, 7));
  const schoolYear = month >= 3 ? year : year - 1;
  const term = month >= 3 && month <= 8 ? "1학기" : "2학기";
  return `${schoolYear}년 ${term}`;
}

function reportStatus(fault?: Fault): ResultFinding["status"] {
  if (fault?.status === "완료") return "완료";
  if (fault?.status === "수리중") return "조치 중";
  return "조치 예정";
}

export function suggestPlan(input: { plan?: string; urgent?: boolean; status?: string; mark?: "△" | "✕" | ""; method?: string }): ActionPlan {
  if (input.plan === "현지시정" || input.plan === "보수보강" || input.plan === "정밀안전진단") return input.plan;
  const done = input.status === "완료";
  if (input.urgent && !done) return "정밀안전진단";
  if (input.mark === "△" || done) return "현지시정";
  const external = input.method === "업체 수리" || input.method === "예산 필요" || input.method === "교육청 요청";
  if ((input.mark === "✕" && !done) || external) return "보수보강";
  return "현지시정";
}

export function officerLabel(name?: string, title?: string) {
  const who = (name || "").replace(/\s+/g, " ").trim();
  const role = (title || "").replace(/\s+/g, " ").trim();
  if (!who) return "";
  return role ? `${role} ${who}` : who;
}

export function photoHeading(place: string, spot: string) {
  const where = place.trim();
  const part = spot.trim();
  if (!where) return part;
  if (!part || part === where) return where;
  return `${where} · ${part}`;
}

export function findingSpot(input: { entered?: string; building?: string; floor?: string; itemTitle?: string; place?: string }) {
  const entered = (input.entered || "").trim();
  if (entered && entered !== "-") return entered;
  const where = [input.building || "", input.floor || ""].map((part) => part.trim()).filter(Boolean).join(" ");
  if (where && where !== "-") return where;
  const place = (input.place || "").trim();
  if (place && place !== "-") return place;
  const short = (input.itemTitle || "").replace(/\s*\(.*$/, "").trim();
  if (short && short !== "-") return short;
  return "장소";
}

export function splitItemTitle(title: string) {
  const match = title.match(/^(.*?)\s*\((.*)\)\s*$/);
  if (!match) return { short: title.trim(), detail: "" };
  return { short: (match[1] || title).trim(), detail: (match[2] || "").trim() };
}

function actionWhen(fault?: Fault) {
  const raw = fault?.doneAt || fault?.due || "";
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return localDay(raw);
}

function actionNotes(record: string, sheet: string, done: string) {
  const parts: string[] = [];
  if (record) parts.push(record);
  if (sheet && sheet !== record) parts.push(sheet);
  if (done && !parts.includes(done)) parts.push(done);
  return parts.join(" / ");
}

function placeResult(submitted: boolean, t: number, x: number): MonthResult["places"][number]["result"] {
  if (!submitted) return "미제출";
  if (x > 0) return "조치필요";
  if (t > 0) return "관찰";
  return "이상없음";
}

export function dotDate(ymd: string) {
  if (!ymd) return "";
  const [year, month, day] = ymd.split("-");
  if (!year || !month || !day) return ymd;
  return `${year}.${Number(month)}.${Number(day)}.`;
}

export function placeFixNote(
  records: { locId: string; test?: boolean; at: string; fixNote: string }[],
  checklists: { locId: string; ym: string; status: string; test?: boolean; fixNote: string }[],
  locId: string,
  ym: string,
) {
  const notes = records.filter((row) => row.locId === locId && !row.test && monthKey(row.at) === ym && row.fixNote.trim());
  notes.sort((a, b) => a.at.localeCompare(b.at));
  if (notes.length) return notes[notes.length - 1]?.fixNote.trim() || "";
  const sheet = checklists.find((row) => row.locId === locId && row.ym === ym && row.status === "제출" && !row.test && row.fixNote.trim());
  return sheet?.fixNote.trim() || "";
}

export function findingAction(row: { doneNote: string; status: string; fixNote: string; when: string }) {
  const open = row.status !== "완료";
  const parts: string[] = [];
  if (row.doneNote && row.status === "완료") parts.push(`조치 완료: ${row.doneNote}`);
  else if (row.doneNote && open) parts.push(`${row.doneNote} · 조치 예정`);
  else if (row.doneNote) parts.push(row.doneNote);
  else if (row.status === "완료") parts.push("조치 완료");
  else parts.push("조치 예정");
  if (row.fixNote) parts.push(`조치 메모: ${row.fixNote}`);
  if (!open && row.when && row.when !== "미정") parts.push(`조치일자: ${row.when}`);
  else if (open && row.when && row.when !== "미정") parts.push(`기한: ${row.when}`);
  return parts.join(" · ");
}

function submittedSheet(checklists: Checklist[], locId: string, ym: string) {
  return checklists.find((row) => row.locId === locId && row.ym === ym && row.status === "제출" && !row.test);
}

export function buildMonthResult(input: {
  school: string;
  ym: string;
  locations: Location[];
  records: Fault[];
  checklists: Checklist[];
  today?: string;
  author?: string;
  officerName?: string;
  officerTitle?: string;
}): MonthResult {
  const school = input.school || "우리 학교";
  const snap = monthSnapshot({ school, ym: input.ym, locations: input.locations, records: input.records, checklists: input.checklists, today: input.today });
  const board = checklistBoard(input.locations, input.checklists, input.records, input.ym);
  const byArea = new Map<string, MonthResult["areas"][number]>();
  const places = board.places.map((row) => {
    const area = byArea.get(row.area) || { area: row.area, places: 0, submitted: 0, O: 0, T: 0, X: 0 };
    area.places += 1;
    if (row.submitted) area.submitted += 1;
    area.O += row.counts.O;
    area.T += row.counts.T;
    area.X += row.counts.X;
    byArea.set(row.area, area);
    const sheet = submittedSheet(input.checklists, row.locId, input.ym);
    return {
      name: row.name,
      area: row.area,
      owner: row.owner,
      submitted: row.submitted,
      submittedAt: sheet?.submittedAt ? localDay(sheet.submittedAt) : "",
      O: row.counts.O,
      T: row.counts.T,
      X: row.counts.X,
      fixNote: placeFixNote(input.records, input.checklists, row.locId, input.ym),
      result: placeResult(row.submitted, row.counts.T, row.counts.X),
      items: row.items.map((line) => ({
        title: line.item.title.replace(/\s*\(.*$/, "").trim() || line.item.title,
        mark: (line.answer?.mark === "O" || line.answer?.mark === "T" || line.answer?.mark === "X" ? line.answer.mark : "") as "" | "O" | "T" | "X",
      })),
    };
  });
  const used = new Set<string>();
  const findings: ResultFinding[] = [];
  for (const place of board.places) {
    if (!place.submitted) continue;
    for (const line of place.items) {
      const mark = line.answer?.mark;
      if (mark !== "T" && mark !== "X") continue;
      const fault = input.records.find((row) => row.locId === place.locId && row.guideItemId === line.item.id && !row.test && localDay(row.at).slice(0, 7) === input.ym && row.status !== "양호");
      if (fault) used.add(fault.id);
      const photo = line.answer?.photos.find((item) => item.url) || null;
      const sheetNote = submittedSheet(input.checklists, place.locId, input.ym)?.fixNote.trim() || "";
      const loc = input.locations.find((item) => item.id === place.locId);
      const marked = mark === "X" ? "✕" : "△";
      findings.push({
        key: `${place.locId}:${line.item.id}`,
        place: place.name,
        area: place.area,
        title: line.item.title,
        mark: marked,
        memo: line.answer?.memo.trim() || "",
        fixNote: actionNotes(fault?.fixNote.trim() || "", sheetNote, fault?.doneNote.trim() || ""),
        doneNote: fault?.doneNote.trim() || "",
        status: reportStatus(fault),
        plan: suggestPlan({ plan: fault?.plan, urgent: fault?.urgent, status: fault?.status || "접수", mark: marked, method: fault?.method }),
        source: "check",
        spot: findingSpot({ entered: line.answer?.spot, building: loc?.building, floor: loc?.floor, itemTitle: line.item.title, place: place.name }),
        when: actionWhen(fault),
        budget: "",
        photo: photo?.url || fault?.beforeUrl || "",
        photoId: photo?.id || fault?.beforeId || "",
        afterPhoto: fault?.afterUrl || "",
        afterPhotoId: fault?.afterId || "",
      });
    }
  }
  for (const fault of snap.faults) {
    if (used.has(fault.id)) continue;
    const loc = input.locations.find((item) => item.id === fault.locId);
    const sheetNote = submittedSheet(input.checklists, fault.locId, input.ym)?.fixNote.trim() || "";
    const title = fault.etc || fault.item || "이상";
    findings.push({
      key: fault.id,
      place: loc ? locText(loc) : fault.location,
      area: loc?.guideArea || fault.field || "기타",
      title,
      mark: "✕",
      memo: fault.memo.trim() || splitItemTitle(title).short,
      fixNote: actionNotes(fault.fixNote.trim(), sheetNote, fault.doneNote.trim()),
      doneNote: fault.doneNote.trim(),
      status: reportStatus(fault),
      plan: suggestPlan({ plan: fault.plan, urgent: fault.urgent, status: fault.status, mark: "✕", method: fault.method }),
      source: "other",
      spot: findingSpot({ building: loc?.building, floor: loc?.floor, itemTitle: fault.etc || fault.item, place: loc ? locText(loc) : fault.location }),
      when: actionWhen(fault),
      budget: "",
      photo: fault.beforeUrl || "",
      photoId: fault.beforeId || "",
      afterPhoto: fault.afterUrl || "",
      afterPhotoId: fault.afterId || "",
    });
  }
  const checkers = [...new Set(input.checklists.filter((row) => row.ym === input.ym && row.status === "제출" && !row.test && row.checker.trim()).map((row) => row.checker.trim()))];
  const officer = officerLabel(input.officerName, input.officerTitle);
  const base = fileSafe(school);
  const [year, month] = input.ym.split("-");
  return {
    ym: input.ym,
    label: snap.label,
    from: snap.from,
    to: snap.to,
    term: termLabel(input.ym),
    title: `${termLabel(input.ym)} 교육시설 안전점검 결과 보고`,
    school,
    places,
    areas: [...byArea.values()],
    marks: board.marks,
    submitted: board.submitted,
    total: board.total,
    missed: board.places.filter((row) => !row.submitted).map((row) => row.name),
    checkers,
    author: officer || input.author?.trim() || checkers.join(", ") || "담당 교원",
    officer,
    written: input.today || localDay(new Date().toISOString()),
    open: findings.filter((row) => row.status !== "완료").length,
    docTitle: `${year}년 ${Number(month)}월 학교 안전점검의 날 점검 총괄표`,
    findings,
    summaryFile: `${base}_점검총괄표_${input.ym}.pdf`,
    gianFile: `${base}_기안문_${input.ym}.pdf`,
  };
}

function referText(monthly: boolean) {
  return monthly ? "붙임 점검 총괄표와 월간보고서 참조" : "붙임 점검 총괄표 참조";
}

function planLine(result: MonthResult, monthly: boolean) {
  const repair = result.findings.filter((row) => row.plan === "보수보강").length;
  const detail = result.findings.filter((row) => row.plan === "정밀안전진단").length;
  const local = result.findings.length - repair - detail;
  const ref = referText(monthly);
  if (!repair && !detail) return `  지적 ${result.findings.length}건. 조치 구분은 현지시정. 조치일자·소요예산은 ${ref}.`;
  return `  지적 ${result.findings.length}건. 현지시정 ${local}건, 보수보강 ${repair}건, 정밀안전진단 ${detail}건. 조치일자·소요예산은 ${ref}.`;
}

export function buildGian(result: MonthResult, office: string, options?: { monthly?: boolean }) {
  const monthly = Boolean(options?.monthly);
  const officeName = office.trim();
  const law = "교육시설 등의 안전 및 유지관리 등에 관한 법률 제13조, 교육시설 안전점검 등에 관한 지침";
  const basis = officeName ? `${law}, ${officeName} 공문(문서번호)` : law;
  const lines = [
    "수신: 내부결재",
    "",
    `제목: ${result.title}`,
    "",
    `1. 근거: ${basis}`,
    "",
    "2. 점검개요",
    `  가. 점검일시: ${dotDate(result.from)} ~ ${dotDate(result.to)}`,
    `  나. 점검대상: ${result.school} 시설 ${result.total}개 장소`,
    "  다. 점검방법: 자체점검",
    `  라. 점검반: ${result.checkers.length ? result.checkers.join(", ") : "담당 교원"}`,
  ];
  if (result.officer) lines.push(`  마. 담당자: ${result.officer}`);
  lines.push("", "3. 점검결과");
  if (result.submitted === 0) lines.push("  제출된 체크리스트가 없어요.");
  lines.push(`  가. 점검 총괄표: 제출 ${result.submitted}/${result.total}곳`);
  lines.push("  나. 안전등급: 전차 기록 없음, 금차 기록 없음");
  lines.push(`  다. 적합 ${result.marks.O}건, 부적합 ${result.marks.X}건, 관찰 ${result.marks.T}건`);
  lines.push(`  세부 내용은 ${referText(monthly)}.`);
  lines.push("", "4. 지적사항 및 조치계획");
  if (result.submitted === 0) lines.push("  제출된 체크리스트가 없어요.");
  else if (!result.findings.length) lines.push("  해당 없음.");
  else lines.push(planLine(result, monthly));
  lines.push(`  세부 내용은 ${referText(monthly)}.`);
  const next: string[] = [];
  if (result.submitted === 0) next.push("제출된 체크리스트가 없어요.");
  else if (result.open > 0) next.push("조치 미완료 사항은 담당 교원이 기한 안에 조치하고 결과를 기록합니다.");
  else if (result.findings.length) next.push("발견된 사항의 조치는 마쳤습니다. 다음 점검에서 다시 확인합니다.");
  else next.push("이 달 지적사항은 없습니다. 다음 달에도 같은 항목으로 점검합니다.");
  if (result.missed.length) next.push(`미제출 ${result.missed.length}개 장소(${result.missed.join(", ")})는 담당자에게 안내해 점검을 마칩니다.`);
  next.push("재점검 일정과 예산 확보는 결재 후 정합니다. 홈페이지 공개 여부는 결재 후 정합니다.");
  const attach = monthly ? "붙임  1. 점검 총괄표 1부.\n      2. 월간보고서 1부.  끝." : "붙임  1. 점검 총괄표 1부.  끝.";
  lines.push("", "5. 향후계획", `  ${next.join(" ")}`, "", attach, "", `${result.school}장`);
  return lines.join("\n");
}

const SPARSE = [
  `.report-pdf-sheet{padding:6px 18px 2px}`,
  `.report-pdf-sheet h1{font-size:14.5pt;margin:1px 0 1px;line-height:1.45}`,
  `.report-pdf-sheet h2{margin:3px 0 1px}`,
  `.report-pdf-sheet .kicker{margin:0}`,
  `.report-pdf-sheet .school{margin:0 0 2px;padding:0 0 5px;line-height:1.65}`,
  `.report-pdf-sheet .meta{margin:2px 0 0;line-height:1.3}`,
  `.report-pdf-sheet th,.report-pdf-sheet td{padding:1px 3px 3px;line-height:1.25;font-size:7.5pt}`,
  `.report-pdf-sheet th{padding-top:5px;padding-bottom:3px}`,
  `.report-pdf-sheet table{margin:0}`,
  `.report-pdf-sheet .cards{margin:3px 0 0}`,
  `.report-pdf-sheet .cards div{padding:1px 2px}`,
  `.report-pdf-sheet .cards b{font-size:12pt}`,
  `.report-pdf-sheet .tally{margin:2px 0 0;padding:2px 8px;line-height:1.35}`,
  `.report-pdf-sheet .badge{padding:0 6px 5px;line-height:1.35;font-size:7pt}`,
  `.report-pdf-sheet .badge.need{padding:1px 6px 7px}`,
  `.report-pdf-sheet .para{line-height:1.35}`,
  `.report-pdf-sheet .legend{margin:1px 0 0}`,
].join("");

const CSS = [
  `/*__FONTS__*/@font-face{font-family:"Noto Sans KR";src:url("__FONT__") format("woff2");font-weight:400;font-style:normal}`,
  `@font-face{font-family:"Noto Sans KR";src:url("__FONT__") format("woff2");font-weight:700;font-style:normal}`,
  `@page{size:A4;margin:16mm 14mm}`,
  `.report-pdf-sheet{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;font-size:10pt;color:#1c2430;background:#fff;width:794px;box-sizing:border-box;padding:18px 22px 12px}`,
  `.report-pdf-sheet h1{font-size:16pt;line-height:1.45;margin:10px 0 8px;padding:0 0 2px;color:#1a334d;letter-spacing:-.3px;text-align:center}`,
  `.report-pdf-sheet .kicker{margin:8px 0 0;font-size:9pt;font-weight:700;letter-spacing:.08em;color:#1f4b7a;text-align:center;line-height:1.5}`,
  `.report-pdf-sheet .school{display:block;margin:0 0 8px;padding:2px 0 8px;line-height:1.8;text-align:center;font-size:11pt;font-weight:700;color:#1a334d}`,
  `.report-pdf-sheet .bar{height:2px;background:#1f4b7a;margin:0}`,
  `.report-pdf-sheet .meta{margin:8px 0 0;color:#3e4c5c;font-size:9.5pt;line-height:1.7;text-align:center}`,
  `.report-pdf-sheet h2{font-size:12pt;color:#1a334d;margin:14px 0 6px;padding:0;border:0;break-after:avoid;page-break-after:avoid}`,
  `.report-pdf-sheet h2 .sq{display:inline-block;width:8px;height:8px;border:1.5px solid #1b6f8a;margin:0 6px 1px 0;vertical-align:middle}`,
  `.report-pdf-sheet table{border-collapse:collapse;width:100%;margin:0 0 6px;border:1px solid #c5d2e0}`,
  `.report-pdf-sheet th,.report-pdf-sheet td{border:1px solid #d5deea;padding:6px 6px 7px;font-size:9pt;text-align:left;vertical-align:top;word-break:keep-all;line-height:1.5}`,
  `.report-pdf-sheet th{background:#e6eef6;color:#1a334d;font-weight:700;text-align:center;border-color:#c5d2e0;padding-top:7px}`,
  `.report-pdf-sheet tr,.report-pdf-sheet .glance,.report-pdf-sheet .sheetpic,.report-pdf-sheet .cards{break-inside:avoid;page-break-inside:avoid}`,
  `.report-pdf-sheet .nw,.report-pdf-sheet .num{white-space:nowrap}`,
  `.report-pdf-sheet .num{text-align:center}`,
  `.report-pdf-sheet .cards{display:flex;gap:6px;margin:10px 0 0}`,
  `.report-pdf-sheet .cards div{flex:1;border:1px solid #d5deea;border-top:3px solid #1f4b7a;border-radius:8px;text-align:center;padding:8px 2px;background:#fff}`,
  `.report-pdf-sheet .cards b{display:block;font-size:15pt;line-height:1.1;color:#1a334d}`,
  `.report-pdf-sheet .cards span{font-size:8pt;color:#475569}`,
  `.report-pdf-sheet .cards .ok{border-top-color:#15803d}.report-pdf-sheet .cards .ok b{color:#15803d}`,
  `.report-pdf-sheet .cards .watch{border-top-color:#c2410c}.report-pdf-sheet .cards .watch b{color:#c2410c}`,
  `.report-pdf-sheet .cards .bad{border-top-color:#b91c1c}.report-pdf-sheet .cards .bad b{color:#b91c1c}`,
  `.report-pdf-sheet .tally{margin:8px 0 2px;padding:8px 12px;background:#f4f7fb;border:1px solid #d5deea;border-radius:8px;font-size:9pt;line-height:1.6;color:#1a334d}`,
  `.report-pdf-sheet .badge{display:inline-block;vertical-align:middle;border-radius:999px;padding:1px 7px 7px;font-weight:700;font-size:7.5pt;line-height:1.45;white-space:nowrap;border:1px solid transparent}`,
  `.report-pdf-sheet .badge.ok{color:#166534;background:#dcfce7;border:1px solid #166534}`,
  `.report-pdf-sheet .badge.watch{color:#9a3412;background:#ffedd5;border:1px dashed #9a3412}`,
  `.report-pdf-sheet .badge.need{color:#991b1b;background:#fee2e2;border:3px double #991b1b;padding:2px 7px 9px}`,
  `.report-pdf-sheet .badge.miss{color:#475569;background:#f8fafc;border:1px dotted #475569}`,
  `.report-pdf-sheet .markimg{width:22px;height:22px;vertical-align:middle;display:inline-block}`,
  `.report-pdf-sheet tr.x td{background:#fff8f8}`,
  `.report-pdf-sheet table.places,.report-pdf-sheet table.finds,.report-pdf-sheet table.help{table-layout:fixed}`,
  `.report-pdf-sheet .glance{border:1px solid #d5deea;border-radius:8px;padding:8px 10px 4px;margin:0 0 8px;background:#fff}`,
  `.report-pdf-sheet .glabel{margin:0 0 5px;font-size:8.5pt}`,
  `.report-pdf-sheet .chiprow{line-height:1.5}`,
  `.report-pdf-sheet .chip{display:inline-block;margin:0 4px 4px 0;padding:2px 6px;border-radius:6px;border:1px solid #e2e8f0;background:#fff;font-size:8pt;line-height:1.35;vertical-align:top}`,
  `.report-pdf-sheet .chip.o{border-color:#15803d;background:#f0fdf4;color:#166534}`,
  `.report-pdf-sheet .chip.t{border-color:#c2410c;background:#fff7ed;color:#9a3412}`,
  `.report-pdf-sheet .chip.x{border-color:#b91c1c;background:#fef2f2;color:#991b1b}`,
  `.report-pdf-sheet .chip.b{color:#64748b;background:#f8fafc;border-color:#cbd5e1}`,
  `.report-pdf-sheet table.finds td,.report-pdf-sheet table.help td{font-size:8pt}`,
  `.report-pdf-sheet .pics{white-space:normal;line-height:1.1}`,
  `.report-pdf-sheet .pics figure{display:block;margin:0 0 2px;text-align:center;font-size:7pt;color:#64748b}`,
  `.report-pdf-sheet .pics img{width:28px;height:28px;object-fit:cover;border-radius:3px;border:1px solid #e2e8f0;display:block;margin:0 auto}`,
  `.report-pdf-sheet .sub{display:block;margin-top:2px;font-size:7pt;line-height:1.3;color:#64748b}`,
  `.report-pdf-sheet .para{margin:0;font-size:10pt;line-height:1.65}`,
  `.report-pdf-sheet .note{margin:0 0 3px;font-size:9pt;line-height:1.55}`,
  `.report-pdf-sheet .legend{margin:8px 0 0;color:#475569;font-size:8pt;line-height:1.55}`,
  `.report-pdf-sheet .sheetpic{border:1px solid #c5d2e0;margin:0 0 8px}`,
  `.report-pdf-sheet .sheetpic p{margin:0;padding:3px 8px;line-height:22px;background:#e4edf5;color:#16324f;font-size:8.5pt}`,
  `.report-pdf-sheet .pair{width:100%;border-collapse:collapse;margin:0;border:0}`,
  `.report-pdf-sheet .pair td{width:50%;text-align:center;vertical-align:middle;padding:8px;border:0;border-top:1px solid #d5deea;font-size:8pt;color:#475569}`,
  `.report-pdf-sheet .pair img{width:240px;height:150px;object-fit:cover;border:1px solid #e2e8f0;display:block;margin:0 auto 4px}`,
  `.report-pdf-sheet .ph{display:block;width:240px;height:150px;margin:0 auto 4px;border:1px dashed #cbd5e1;background:#f8fafc;line-height:150px;color:#94a3b8}`,
  `.report-pdf-sheet .gian{max-width:36em;margin:8px auto 0}`,
  `.report-pdf-sheet .gian p{margin:0;font-size:12pt;line-height:1.85;min-height:1.85em;white-space:pre-wrap}`,
  `.report-pdf-sheet .gian p[data-pdf-block="head"]{margin-top:.7em;font-weight:700}`,
  `.report-pdf-sheet .gian p[data-pdf-block="head"]:first-child{margin-top:0}`,
].join("");

export function reportPhotoSrc(url: string, origin: string) {
  if (!url) return "";
  if (url.startsWith("data:") || /^https?:\/\//.test(url)) return url;
  const path = url.startsWith("/") ? url : `/${url}`;
  return `${origin.replace(/\/$/, "")}${withBase(path)}`;
}

function embeddedSrc(key: string, url: string, origin: string, embedded: Map<string, string>, photos: boolean) {
  if (!photos || !url) return "";
  const data = embedded.get(key);
  if (data?.startsWith("data:")) return data;
  if (/^https?:\/\//.test(url)) return "";
  return reportPhotoSrc(url, origin);
}

function resultBadge(result: MonthResult["places"][number]["result"]) {
  const kind = result === "이상없음" ? "ok" : result === "관찰" ? "watch" : result === "조치필요" ? "need" : "miss";
  const label = result === "이상없음" ? "◯ 이상없음" : result === "관찰" ? "△ 관찰" : result === "조치필요" ? "✕ 조치필요" : "— 미제출";
  return `<span class="badge ${kind}">${label}</span>`;
}

const MARK_X = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACwAAAAsCAYAAAAehFoBAAABVElEQVR4nO3ZwRGCMBAF0A910AjcHSuxKitxvEMj9KEnnBA2gex+SBj8N4U1z0xMIgFOlip28dU0n6Mgbu7jGHSJF3JB/Ujw2n+jFCwgW6rYDbe+39sk5t11s9duT/96uBSs1LZrWwwJqSBHQoYamH+DErBTXMtkFHu45PzBe+c64GfbmhrW1qvAU2PaRi31yWC/kdRGrfXJ4McwrCJCke6TPi8W1ZDQoBlYwPCjS0GzsIBxWtuCZmIBwjwcQ7OxAGnh2Do8rFiAuNKtYRhYgLw0h1AsLEAGp8wS2tDAmnlYEwp46w+MgTaDY9g90Cbwlp5lo6n74ZRZIst+2I1mHs6yHw5hpDDQ5v1w6qJgrTfth7UrmKWeuh8+ov46f/Nz5Zxg94Gx/zA5Z1zLZBR7uAR0yPAD+wcgOdGxI4PFKU1JhzLAsiMXQyJ2RnZ0JMvpDhZPly9zO7BQ2t6q6AAAAABJRU5ErkJggg==";
const MARK_T = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACwAAAAsCAYAAAAehFoBAAABJklEQVR4nO2Zuw3CMBCGLxEl+1AFiYoFWIGpWIEFqJBIxT70UDly7N9W/LjY5vJ3fsVfPl3lI2osnW/xddp/1wLRc3x+nFxwoRSoGQTemxO1wBJhls63Ybi/uZlgxsthNtZNT4ZrgUV362xWSaADJeJi6Inmf1ADrIrOohih4ZqzAXOHDfh2Hli+ywKsYDmgswObkLmhZdewbvP6GOF8auQaRnY5LMs07Kpdc5zDsjzDPrtoPtWyLMNL7KL1FMtyDIfYRftiLcswHGMX7Y+x/P+GU+yic6GWd1E3Rl6WI0GGuQBDvttcDQeVRGzN5kxzhjdg7vRE8wdj8zG5ZHQWxQgN1wDtYpiAzQZISWhfy8Dq0tTUlCGyRVol4euRrR3E0lxjsbn8AEM2ekytkc8MAAAAAElFTkSuQmCC";

function markFace(mark: "✕" | "△") {
  const src = mark === "✕" ? MARK_X : MARK_T;
  return `<img class="markimg" alt="${mark}" src="${src}">`;
}

function itemChip(item: { title: string; mark: "O" | "T" | "X" | "" }) {
  const symbol = item.mark === "O" ? "◯" : item.mark === "T" ? "△" : item.mark === "X" ? "✕" : "—";
  const kind = item.mark === "O" ? "o" : item.mark === "T" ? "t" : item.mark === "X" ? "x" : "b";
  return `<span class="chip ${kind}">${symbol} ${esc(item.title)}</span>`;
}

function thumb(src: string, caption: string) {
  if (!src) return "";
  return `<figure><img src="${esc(src)}" alt=""><figcaption>${caption}</figcaption></figure>`;
}

function shortPlan(result: MonthResult) {
  if (result.submitted === 0) return "제출된 체크리스트가 없어요. 재점검 일정과 예산 확보는 결재 후 정합니다.";
  if (result.open > 0) return `조치 미완료 ${result.open}건은 담당 교원이 확인하고 결과를 기록합니다. 재점검 일정·예산·홈페이지 공개는 결재 후 정합니다.`;
  if (result.findings.length) return "발견된 사항의 조치는 마쳤습니다. 다음 점검에서 다시 확인합니다.";
  return "이 달 지적사항은 없습니다. 다음 달에도 같은 항목으로 점검합니다.";
}

function areaResult(row: MonthResult["areas"][number]): MonthResult["places"][number]["result"] {
  if (row.submitted === 0) return "미제출";
  if (row.X > 0) return "조치필요";
  if (row.T > 0) return "관찰";
  return "이상없음";
}

function heading(title: string) {
  return `<h2 data-pdf-block="head" data-pdf-keep="1"><span class="sq"></span>${title}</h2>`;
}

export function openBreakdown(result: MonthResult) {
  const open = result.findings.filter((row) => row.status !== "완료");
  const cross = open.filter((row) => row.source === "check" && row.mark === "✕").length;
  const watch = open.filter((row) => row.source === "check" && row.mark === "△").length;
  return { total: open.length, cross, watch, other: open.length - cross - watch };
}

function tallyLine(result: MonthResult) {
  const count = (plan: ActionPlan) => result.findings.filter((row) => row.plan === plan).length;
  const status = (name: ResultFinding["status"]) => result.findings.filter((row) => row.status === name).length;
  const budgets = result.findings.map((row) => row.budget.trim()).filter(Boolean);
  const budget = budgets.length ? ` · 소요예산 ${budgets.map((item) => esc(item)).join(", ")}` : "";
  const left = openBreakdown(result);
  return `조치 구분 현지시정 ${count("현지시정")} · 보수보강 ${count("보수보강")} · 정밀안전진단 ${count("정밀안전진단")} · 상태 완료 ${status("완료")} · 조치 중 ${status("조치 중")} · 조치 예정 ${status("조치 예정")} · 조치 미완료 ${left.total}건(✕ ${left.cross}·△ ${left.watch}·그 밖 고장 ${left.other})${budget}`;
}

export function summaryHtml(result: MonthResult, options: { origin?: string; photos?: boolean; embedded?: Map<string, string> } = {}) {
  const origin = options.origin || "";
  const embedded = options.embedded || new Map<string, string>();
  const photos = options.photos !== false;
  const rate = result.total ? Math.round((result.submitted * 100) / result.total) : 0;
  const areaRows = result.areas
    .map((row) => `<tr data-pdf-block data-pdf-table="areas"><td>${esc(row.area)}</td><td class="num">${row.places}</td><td class="num">${row.submitted}</td><td class="num">${row.O}</td><td class="num">${row.T}</td><td class="num">${row.X}</td><td class="nw">${resultBadge(areaResult(row))}</td></tr>`)
    .join("");
  const placeRows = result.places
    .map((row) => `<tr data-pdf-block data-pdf-table="places"><td>${esc(row.name)}</td><td class="nw">${esc(row.area)}</td><td class="nw">${esc(row.owner)}</td><td class="nw">${row.submitted ? "제출" : "미제출"}</td><td class="nw">${row.submittedAt ? esc(dotDate(row.submittedAt)) : ""}</td><td class="num">${row.O}</td><td class="num">${row.T}</td><td class="num">${row.X}</td><td class="nw">${resultBadge(row.result)}</td><td>${esc(row.fixNote)}</td></tr>`)
    .join("");
  const glance = result.places.filter((row) => row.submitted && row.items.length).map((row) => {
    const chips = row.items.map((item) => itemChip(item)).join("");
    return `<div class="glance" data-pdf-block><p class="glabel"><b>${esc(row.name)}</b> · ${esc(row.area)} · ${esc(row.owner)} · ◯ ${row.O} · △ ${row.T} · ✕ ${row.X}</p><div class="chiprow">${chips}</div></div>`;
  }).join("");
  const shots = result.findings.map((row) => {
    const before = embeddedSrc(`${row.key}:before`, row.photo, origin, embedded, photos) || embeddedSrc(row.key, row.photo, origin, embedded, photos);
    const after = embeddedSrc(`${row.key}:after`, row.afterPhoto, origin, embedded, photos);
    return { row, before, after };
  });
  const findingRows = shots.map(({ row, before, after }, index) => {
    const pics = `${thumb(before, "전")}${thumb(after, "후")}` || "없음";
    const parts = splitItemTitle(row.title);
    const detail = parts.detail ? `<small class="sub">${esc(parts.detail)}</small>` : "";
    const when = row.when ? `<br><span class="nw">${esc(dotDate(row.when))}</span>` : "";
    return `<tr class="${row.mark === "✕" ? "x" : ""}" data-pdf-block data-pdf-table="finds"><td class="num">${index + 1}</td><td>${esc(row.place)}</td><td>${esc(row.spot)}</td><td>${esc(parts.short)}</td><td class="num">${markFace(row.mark)}</td><td>${esc(row.memo)}${detail}</td><td class="nw">${esc(row.plan)}</td><td>${esc(row.fixNote)}</td><td>${esc(row.status)}${when}</td><td class="pics">${pics}</td></tr>`;
  }).join("");
  const helpRows = result.findings.filter((row) => row.plan === "보수보강" || row.plan === "정밀안전진단");
  const showBudget = helpRows.some((row) => row.budget.trim());
  const helpBody = helpRows.map((row, index) => `<tr data-pdf-block data-pdf-table="help"><td class="num">${index + 1}</td><td>${esc(row.place)}</td><td>${esc(row.spot)}</td><td>${esc(splitItemTitle(row.title).short)}</td><td class="nw">${esc(row.plan)}</td><td>${esc(row.fixNote || row.memo)}</td>${showBudget ? `<td class="nw">${esc(row.budget)}</td>` : ""}</tr>`).join("");
  const help = helpRows.length
    ? `${heading("교육지원청 협조 필요 사항")}<table class="help"><tr data-pdf-block="head" data-pdf-table="help"><th>번호</th><th>장소</th><th>위치·부위</th><th>내용</th><th>조치 구분</th><th>요청사항</th>${showBudget ? "<th>소요예산</th>" : ""}</tr>${helpBody}</table>`
    : "";
  const album = (photos ? shots : []).map(({ row, before, after }) => {
    const frame = (src: string, caption: string) => src ? `<img src="${esc(src)}" alt="">${caption}` : `<span class="ph">사진 없음</span>${caption}`;
    const parts = splitItemTitle(row.title);
    return `<div class="sheetpic" data-pdf-block><p><b>${esc(photoHeading(row.place, row.spot))}</b> · ${markFace(row.mark)} ${esc(parts.short)}</p><table class="pair"><tr><td>${frame(before, "조치 전")}</td><td>${frame(after, "조치 후")}</td></tr></table></div>`;
  }).join("");
  const notes = result.places.filter((row) => row.fixNote.trim()).map((row) => `<p class="note" data-pdf-block>${esc(row.name)}: ${esc(row.fixNote.trim())}</p>`).join("");
  const closing = notes ? `${heading("기타·총평")}${notes}` : "";
  const emptyFindings = result.submitted === 0 ? "제출된 체크리스트가 없어 지적사항이 없습니다." : "지적사항이 없습니다.";
  const missed = result.missed.length ? result.missed.map((name) => esc(name)).join(", ") : "없음";
  const css = result.findings.length ? CSS : `${CSS}${SPARSE}`;
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${css}</style></head><body>
<header data-pdf-block="head"><div class="bar"></div><p class="kicker">붙임 1 · 점검 총괄표</p><h1>${esc(result.docTitle)}</h1><p class="school">${esc(result.school)}</p><div class="bar"></div><p class="meta"><span class="nw">점검 기간 ${esc(dotDate(result.from))} ~ ${esc(dotDate(result.to))}</span> · <span class="nw">작성일 ${esc(dotDate(result.written))}</span> · 작성자 ${esc(result.author)}</p></header>
<div class="cards" data-pdf-block><div><b>${result.total}</b><span>점검 대상</span></div><div><b>${result.submitted}</b><span>제출 ${rate}%</span></div><div class="ok"><b>${result.marks.O}</b><span>◯ 적합</span></div><div class="watch"><b>${result.marks.T}</b><span>△ 관찰</span></div><div class="bad"><b>${result.marks.X}</b><span>✕ 부적합</span></div><div><b>${result.open}</b><span>조치 미완료</span></div></div>
<p class="tally" data-pdf-block>${tallyLine(result)}</p>
${heading("분야별 결과")}<table><tr data-pdf-block="head" data-pdf-table="areas"><th>분야</th><th>장소</th><th>제출</th><th>◯</th><th>△</th><th>✕</th><th>결과</th></tr>${areaRows || '<tr data-pdf-block data-pdf-table="areas"><td colspan="7">분야가 없습니다.</td></tr>'}</table>
${heading("장소별 결과")}<table class="places"><colgroup><col style="width:16%"><col style="width:8%"><col style="width:8%"><col style="width:7%"><col style="width:11%"><col style="width:5%"><col style="width:5%"><col style="width:5%"><col style="width:10%"><col style="width:25%"></colgroup><tr data-pdf-block="head" data-pdf-table="places"><th>장소</th><th>분야</th><th>담당</th><th>제출</th><th>제출일</th><th>◯</th><th>△</th><th>✕</th><th>결과</th><th>조치 메모</th></tr>${placeRows || '<tr data-pdf-block data-pdf-table="places"><td colspan="10">장소가 없습니다.</td></tr>'}</table>
${glance ? `${heading("항목 판정")}${glance}` : ""}
${findingRows ? `${heading("지적사항 및 조치사항")}<table class="finds"><colgroup><col style="width:4%"><col style="width:12%"><col style="width:11%"><col style="width:14%"><col style="width:6%"><col style="width:14%"><col style="width:9%"><col style="width:14%"><col style="width:8%"><col style="width:8%"></colgroup><tr data-pdf-block="head" data-pdf-table="finds"><th>번호</th><th>장소</th><th>위치·부위</th><th>점검항목</th><th>판정</th><th>지적 내용</th><th>조치 구분</th><th>조치 내용</th><th>상태</th><th>사진</th></tr>${findingRows}</table>` : `${heading("지적사항 및 조치사항")}<p class="para" data-pdf-block>${emptyFindings}</p>`}
${help}
${heading("미제출 장소")}<p class="para" data-pdf-block>${result.missed.length}곳. ${missed}</p>
<div data-pdf-block>${heading("향후 조치계획")}<p class="para">${esc(shortPlan(result))}</p></div>
${album ? `${heading("사진대지")}${album}` : ""}
${closing}
${heading("범례")}
<p class="legend" data-pdf-block>◯ 이상 없음 · △ 확인 필요 · ✕ 결함 있음</p>
</body></html>`;
}

export function gianHtml(title: string, body: string) {
  const lines = body.split("\n").map((line) => {
    const head = /^(수신:|제목:|[1-5]\. |붙임)/.test(line);
    return `<p data-pdf-block${head ? '="head"' : ""}>${esc(line) || "&nbsp;"}</p>`;
  }).join("");
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${CSS}</style></head><body><h1 data-pdf-block="head">${esc(title)}</h1><div class="gian">${lines}</div></body></html>`;
}

export function sheetPreviewHtml(html: string) {
  if (/<body[^>]*>\s*<div class="report-pdf-sheet">/.test(html)) return html;
  return html.replace(/<body([^>]*)>/, "<body$1><div class=\"report-pdf-sheet\">").replace("</body>", "</div></body>");
}

export function findingPhotoId(row: ResultFinding) {
  return row.photoId || driveIdFromUrl(row.photo);
}

export function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
