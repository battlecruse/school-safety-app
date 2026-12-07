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
  plan: "현지시정";
  when: string;
  photo: string;
  photoId: string;
  afterPhoto: string;
  afterPhotoId: string;
};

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
}): MonthResult {
  const school = input.school || "우리 학교";
  const snap = monthSnapshot({ school, ym: input.ym, locations: input.locations, records: input.records, today: input.today });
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
      findings.push({
        key: `${place.locId}:${line.item.id}`,
        place: place.name,
        area: place.area,
        title: line.item.title,
        mark: mark === "X" ? "✕" : "△",
        memo: line.answer?.memo.trim() || "",
        fixNote: actionNotes(fault?.fixNote.trim() || "", sheetNote, fault?.doneNote.trim() || ""),
        doneNote: fault?.doneNote.trim() || "",
        status: reportStatus(fault),
        plan: "현지시정",
        when: fault?.doneAt ? localDay(fault.doneAt) : "",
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
    findings.push({
      key: fault.id,
      place: loc ? locText(loc) : fault.location,
      area: loc?.guideArea || fault.field || "기타",
      title: fault.etc || fault.item || "이상",
      mark: "✕",
      memo: fault.memo.trim(),
      fixNote: actionNotes(fault.fixNote.trim(), sheetNote, fault.doneNote.trim()),
      doneNote: fault.doneNote.trim(),
      status: reportStatus(fault),
      plan: "현지시정",
      when: fault.doneAt ? localDay(fault.doneAt) : "",
      photo: fault.beforeUrl || "",
      photoId: fault.beforeId || "",
      afterPhoto: fault.afterUrl || "",
      afterPhotoId: fault.afterId || "",
    });
  }
  const checkers = [...new Set(input.checklists.filter((row) => row.ym === input.ym && row.status === "제출" && !row.test && row.checker.trim()).map((row) => row.checker.trim()))];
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
    author: input.author?.trim() || checkers.join(", ") || "담당 교원",
    written: input.today || localDay(new Date().toISOString()),
    open: findings.filter((row) => row.status !== "완료").length,
    docTitle: `${year}년 ${Number(month)}월 학교 안전점검 결과 총괄표`,
    findings,
    summaryFile: `${base}_점검총괄표_${input.ym}_그록.pdf`,
    gianFile: `${base}_기안문_${input.ym}_그록.pdf`,
  };
}

export function buildGian(result: MonthResult, office: string) {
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
    "",
    "3. 점검결과",
  ];
  if (result.submitted === 0) lines.push("  제출된 체크리스트가 없어요.");
  lines.push(`  가. 점검 총괄표: 제출 ${result.submitted}/${result.total}곳`);
  lines.push("  나. 안전등급: 전차 기록 없음, 금차 기록 없음");
  lines.push(`  다. 적합 ${result.marks.O}건, 부적합 ${result.marks.X}건, 관찰 ${result.marks.T}건`);
  lines.push("  세부 내용은 붙임 점검 총괄표 참조.");
  lines.push("", "4. 지적사항 및 조치계획");
  if (result.submitted === 0) lines.push("  제출된 체크리스트가 없어요.");
  else if (!result.findings.length) lines.push("  해당 없음.");
  else lines.push(`  지적 ${result.findings.length}건. 조치 구분은 현지시정. 조치일자·소요예산은 붙임 점검 총괄표 참조.`);
  lines.push("  세부 내용은 붙임 점검 총괄표 참조.");
  const next: string[] = [];
  if (result.submitted === 0) next.push("제출된 체크리스트가 없어요.");
  else if (result.open > 0) next.push("미조치 사항은 담당 교원이 기한 안에 조치하고 결과를 기록합니다.");
  else if (result.findings.length) next.push("발견된 사항의 조치는 마쳤습니다. 다음 점검에서 다시 확인합니다.");
  else next.push("이 달 지적사항은 없습니다. 다음 달에도 같은 항목으로 점검합니다.");
  if (result.missed.length) next.push(`미제출 ${result.missed.length}개 장소(${result.missed.join(", ")})는 담당자에게 안내해 점검을 마칩니다.`);
  next.push("재점검 일정과 예산 확보는 결재 후 정합니다. 홈페이지 공개 여부는 결재 후 정합니다.");
  lines.push("", "5. 향후계획", `  ${next.join(" ")}`, "", "붙임  1. 점검 총괄표 1부.  끝.", "", `${result.school}장`);
  return lines.join("\n");
}

const CSS = [
  `/*__FONTS__*/@font-face{font-family:"Noto Sans KR";src:url("__FONT__") format("woff2");font-weight:400;font-style:normal}`,
  `@font-face{font-family:"Noto Sans KR";src:url("__FONT__") format("woff2");font-weight:700;font-style:normal}`,
  `.report-pdf-sheet{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;font-size:10pt;color:#1f2937;background:#fff;width:794px;box-sizing:border-box;padding:26px 28px 16px}`,
  `.report-pdf-sheet h1{font-size:16pt;line-height:1.35;margin:0;color:#1e3a5f;letter-spacing:-.3px}`,
  `.report-pdf-sheet .kicker{margin:0 0 4px;font-size:9pt;font-weight:700;letter-spacing:.12em;color:#1e3a5f}`,
  `.report-pdf-sheet .meta{margin:6px 0 0;color:#334155;font-size:9.5pt;line-height:1.65}`,
  `.report-pdf-sheet h2{font-size:11.5pt;color:#1e3a5f;margin:16px 0 6px;padding-bottom:3px;border-bottom:2px solid #1e3a5f}`,
  `.report-pdf-sheet table{border-collapse:collapse;width:100%;margin:0 0 4px}`,
  `.report-pdf-sheet th,.report-pdf-sheet td{border:1px solid #d5deea;padding:4px 5px;font-size:8pt;text-align:left;vertical-align:top;word-break:keep-all}`,
  `.report-pdf-sheet th{background:#f3f6fb;color:#1e3a5f;font-weight:700;text-align:center}`,
  `.report-pdf-sheet .nw,.report-pdf-sheet .num{white-space:nowrap}`,
  `.report-pdf-sheet .num{text-align:center}`,
  `.report-pdf-sheet .cards{display:flex;gap:6px;margin:12px 0 2px}`,
  `.report-pdf-sheet .cards div{flex:1;border:1px solid #d5deea;border-top:3px solid #1e3a5f;border-radius:8px;text-align:center;padding:8px 2px}`,
  `.report-pdf-sheet .cards b{display:block;font-size:15pt;line-height:1.1;color:#1e3a5f}`,
  `.report-pdf-sheet .cards span{font-size:8pt;color:#475569}`,
  `.report-pdf-sheet .cards .ok{border-top-color:#15803d}.report-pdf-sheet .cards .ok b{color:#15803d}`,
  `.report-pdf-sheet .cards .watch{border-top-color:#c2410c}.report-pdf-sheet .cards .watch b{color:#c2410c}`,
  `.report-pdf-sheet .cards .bad{border-top-color:#b91c1c}.report-pdf-sheet .cards .bad b{color:#b91c1c}`,
  `.report-pdf-sheet .badge{display:inline-block;border-radius:999px;padding:1px 7px;font-weight:700;font-size:7.5pt;white-space:nowrap}`,
  `.report-pdf-sheet .badge.ok{color:#166534;background:#dcfce7}`,
  `.report-pdf-sheet .badge.watch{color:#9a3412;background:#ffedd5}`,
  `.report-pdf-sheet .badge.need{color:#991b1b;background:#fee2e2}`,
  `.report-pdf-sheet .badge.miss{color:#475569;background:#f1f5f9}`,
  `.report-pdf-sheet .mark{display:inline-block;min-width:1.6em;text-align:center;border-radius:999px;font-weight:700;padding:0 4px}`,
  `.report-pdf-sheet .mark.t{color:#9a3412;background:#ffedd5}`,
  `.report-pdf-sheet .mark.x{color:#991b1b;background:#fee2e2}`,
  `.report-pdf-sheet table.places{table-layout:fixed}`,
  `.report-pdf-sheet .glance{border:1px solid #d5deea;border-radius:8px;padding:6px 8px 2px;margin:0 0 6px}`,
  `.report-pdf-sheet .glabel{margin:0 0 4px;font-size:8.5pt}`,
  `.report-pdf-sheet .chiprow{line-height:1.45}`,
  `.report-pdf-sheet .chip{display:inline-block;margin:0 4px 4px 0;padding:2px 6px;border-radius:6px;border:1px solid #e2e8f0;background:#fff;font-size:8pt;line-height:1.35;vertical-align:top}`,
  `.report-pdf-sheet .chip.o{border-color:#86efac;background:#f0fdf4;color:#166534}`,
  `.report-pdf-sheet .chip.t{border-color:#fdba74;background:#fff7ed;color:#9a3412}`,
  `.report-pdf-sheet .chip.x{border-color:#fca5a5;background:#fef2f2;color:#991b1b}`,
  `.report-pdf-sheet .chip.b{color:#64748b;background:#f8fafc}`,
  `.report-pdf-sheet table.finds{table-layout:fixed}`,
  `.report-pdf-sheet table.finds td{font-size:7.5pt}`,
  `.report-pdf-sheet .pics{white-space:nowrap}`,
  `.report-pdf-sheet .pics figure{display:inline-block;margin:0 3px 0 0;text-align:center;font-size:7pt;color:#64748b}`,
  `.report-pdf-sheet .pics img{width:36px;height:36px;object-fit:cover;border-radius:3px;display:block}`,
  `.report-pdf-sheet .para{margin:0;font-size:9pt;line-height:1.55}`,
  `.report-pdf-sheet .legend{margin:4px 0 0;color:#475569;font-size:8pt;line-height:1.55}`,
  `.report-pdf-sheet .gian p{margin:0;font-size:11pt;line-height:1.55;min-height:1.55em}`,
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
  return `<span class="badge ${kind}">${result}</span>`;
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
  if (result.open > 0) return `미조치 ${result.open}건은 담당 교원이 확인하고 결과를 기록합니다. 재점검 일정·예산·홈페이지 공개는 결재 후 정합니다.`;
  if (result.findings.length) return "발견된 사항의 조치는 마쳤습니다. 다음 점검에서 다시 확인합니다.";
  return "이 달 지적사항은 없습니다. 다음 달에도 같은 항목으로 점검합니다.";
}

export function summaryHtml(result: MonthResult, options: { origin?: string; photos?: boolean; embedded?: Map<string, string> } = {}) {
  const origin = options.origin || "";
  const embedded = options.embedded || new Map<string, string>();
  const photos = options.photos !== false;
  const rate = result.total ? Math.round((result.submitted * 100) / result.total) : 0;
  const areaRows = result.areas
    .map((row) => `<tr data-pdf-block><td>${esc(row.area)}</td><td class="num">${row.places}</td><td class="num">${row.submitted}</td><td class="num">${row.O}</td><td class="num">${row.T}</td><td class="num">${row.X}</td></tr>`)
    .join("");
  const placeRows = result.places
    .map((row) => `<tr data-pdf-block><td>${esc(row.name)}</td><td class="nw">${esc(row.area)}</td><td class="nw">${esc(row.owner)}</td><td class="nw">${row.submitted ? "제출" : "미제출"}</td><td class="nw">${row.submittedAt ? esc(dotDate(row.submittedAt)) : ""}</td><td class="num">${row.O}</td><td class="num">${row.T}</td><td class="num">${row.X}</td><td class="nw">${resultBadge(row.result)}</td><td>${esc(row.fixNote)}</td></tr>`)
    .join("");
  const glance = result.places.filter((row) => row.submitted && row.items.length).map((row) => {
    const chips = row.items.map((item) => itemChip(item)).join("");
    return `<div class="glance" data-pdf-block><p class="glabel"><b>${esc(row.name)}</b> · ${esc(row.area)} · ${esc(row.owner)} · ◯ ${row.O} · △ ${row.T} · ✕ ${row.X}</p><div class="chiprow">${chips}</div></div>`;
  }).join("");
  const findingRows = result.findings.map((row, index) => {
    const before = embeddedSrc(`${row.key}:before`, row.photo, origin, embedded, photos) || embeddedSrc(row.key, row.photo, origin, embedded, photos);
    const after = embeddedSrc(`${row.key}:after`, row.afterPhoto, origin, embedded, photos);
    const pics = `${thumb(before, "전")}${thumb(after, "후")}` || "없음";
    const markClass = row.mark === "✕" ? "x" : "t";
    return `<tr data-pdf-block><td class="num">${index + 1}</td><td>${esc(row.place)}</td><td>${esc(row.title)}</td><td class="num"><span class="mark ${markClass}">${row.mark}</span></td><td>${esc(row.memo)}</td><td class="nw">${esc(row.plan)}</td><td>${esc(row.fixNote)}</td><td class="nw">${row.when ? esc(dotDate(row.when)) : ""}</td><td class="nw">${esc(row.status)}</td><td class="pics">${pics}</td></tr>`;
  }).join("");
  const emptyNote = result.submitted === 0 ? "제출된 체크리스트가 없어요." : "지적사항이 없습니다.";
  const missed = result.missed.length ? result.missed.map((name) => esc(name)).join(", ") : "없음";
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${CSS}</style></head><body>
<header data-pdf-block="head"><p class="kicker">점검 총괄표</p><h1>${esc(result.docTitle)}</h1><p class="meta"><span class="nw">학교명 ${esc(result.school)}</span><br><span class="nw">점검 기간 ${esc(dotDate(result.from))} ~ ${esc(dotDate(result.to))}</span><br><span class="nw">작성일 ${esc(dotDate(result.written))}</span> · 작성자 ${esc(result.author)}</p></header>
<div class="cards" data-pdf-block><div><b>${result.total}</b><span>점검 대상</span></div><div><b>${result.submitted}</b><span>제출 ${rate}%</span></div><div class="ok"><b>${result.marks.O}</b><span>◯ 적합</span></div><div class="watch"><b>${result.marks.T}</b><span>△ 관찰</span></div><div class="bad"><b>${result.marks.X}</b><span>✕ 부적합</span></div><div><b>${result.open}</b><span>미조치</span></div></div>
<h2 data-pdf-block="head">분야별 결과</h2><table><tr data-pdf-block="head"><th>분야</th><th>장소</th><th>제출</th><th>◯</th><th>△</th><th>✕</th></tr>${areaRows || '<tr data-pdf-block><td colspan="6">분야가 없습니다.</td></tr>'}</table>
<h2 data-pdf-block="head">장소별 결과</h2><table class="places"><colgroup><col style="width:16%"><col style="width:8%"><col style="width:8%"><col style="width:7%"><col style="width:11%"><col style="width:5%"><col style="width:5%"><col style="width:5%"><col style="width:10%"><col style="width:25%"></colgroup><tr data-pdf-block="head"><th>장소</th><th>분야</th><th>담당</th><th>제출</th><th>제출일</th><th>◯</th><th>△</th><th>✕</th><th>결과</th><th>조치 메모</th></tr>${placeRows || '<tr data-pdf-block><td colspan="10">장소가 없습니다.</td></tr>'}</table>
<h2 data-pdf-block="head">항목 판정</h2>${glance || '<p class="para" data-pdf-block>제출된 체크리스트가 없어요.</p>'}
<h2 data-pdf-block="head">지적사항 및 조치사항</h2><table class="finds"><colgroup><col style="width:4%"><col style="width:11%"><col style="width:14%"><col style="width:6%"><col style="width:13%"><col style="width:8%"><col style="width:14%"><col style="width:9%"><col style="width:8%"><col style="width:13%"></colgroup><tr data-pdf-block="head"><th>번호</th><th>장소</th><th>점검항목</th><th>판정</th><th>지적 내용</th><th>조치 구분</th><th>조치 내용</th><th>조치일자</th><th>상태</th><th>사진</th></tr>${findingRows || `<tr data-pdf-block><td colspan="10">${emptyNote}</td></tr>`}</table>
<h2 data-pdf-block="head">미제출 장소</h2><p class="para" data-pdf-block>${result.missed.length}곳. ${missed}</p>
<div data-pdf-block><h2>향후 조치계획</h2><p class="para">${esc(shortPlan(result))}</p><p class="legend">◯ 상태 좋음/이상 없음 · △ 보통/관리자 확인 필요 · ✕ 결함/이상 있음</p></div>
</body></html>`;
}

export function gianHtml(title: string, body: string) {
  const lines = body.split("\n").map((line) => {
    const head = /^(수신:|제목:|[1-5]\. |붙임)/.test(line);
    return `<p data-pdf-block${head ? '="head"' : ""}>${esc(line) || "&nbsp;"}</p>`;
  }).join("");
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${CSS}</style></head><body><h1 data-pdf-block="head">${esc(title)}</h1><div class="gian">${lines}</div></body></html>`;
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
