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
  status: string;
  plan: "현지시정" | "보수보강" | "정밀안전진단";
  when: string;
  photo: string;
  photoId: string;
};

export type MonthResult = {
  ym: string;
  label: string;
  from: string;
  to: string;
  term: string;
  title: string;
  school: string;
  places: { name: string; area: string; owner: string; submitted: boolean; O: number; T: number; X: number; fixNote: string }[];
  areas: { area: string; places: number; submitted: number; O: number; T: number; X: number }[];
  marks: { O: number; T: number; X: number };
  submitted: number;
  total: number;
  missed: string[];
  checkers: string[];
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

function planOf(mark: "T" | "X", fault?: Fault): ResultFinding["plan"] {
  if (fault?.urgent) return "정밀안전진단";
  if (mark === "T" || fault?.status === "완료") return "현지시정";
  return "보수보강";
}

function statusText(fault?: Fault) {
  if (!fault) return "기록 없음";
  if (fault.status === "수리중") return "조치중";
  return fault.status;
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

export function findingAction(row: Pick<ResultFinding, "doneNote" | "status" | "fixNote" | "when">) {
  const open = row.status === "접수" || row.status === "조치중" || row.status === "기록 없음" || !row.status;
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

export function buildMonthResult(input: {
  school: string;
  ym: string;
  locations: Location[];
  records: Fault[];
  checklists: Checklist[];
  today?: string;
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
    return {
      name: row.name,
      area: row.area,
      owner: row.owner,
      submitted: row.submitted,
      O: row.counts.O,
      T: row.counts.T,
      X: row.counts.X,
      fixNote: placeFixNote(input.records, input.checklists, row.locId, input.ym),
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
      findings.push({
        key: `${place.locId}:${line.item.id}`,
        place: place.name,
        area: place.area,
        title: line.item.title,
        mark: mark === "X" ? "✕" : "△",
        memo: line.answer?.memo.trim() || "",
        fixNote: fault?.fixNote.trim() || placeFixNote(input.records, input.checklists, place.locId, input.ym),
        doneNote: fault?.doneNote.trim() || "",
        status: statusText(fault),
        plan: planOf(mark, fault),
        when: fault?.doneAt ? localDay(fault.doneAt) : fault?.due || "미정",
        photo: photo?.url || fault?.beforeUrl || "",
        photoId: photo?.id || fault?.beforeId || "",
      });
    }
  }
  for (const fault of snap.faults) {
    if (used.has(fault.id)) continue;
    const loc = input.locations.find((item) => item.id === fault.locId);
    findings.push({
      key: fault.id,
      place: loc ? locText(loc) : fault.location,
      area: loc?.guideArea || fault.field || "기타",
      title: fault.etc || fault.item || "이상",
      mark: "✕",
      memo: fault.memo.trim(),
      fixNote: fault.fixNote.trim(),
      doneNote: fault.doneNote.trim(),
      status: statusText(fault),
      plan: planOf("X", fault),
      when: fault.doneAt ? localDay(fault.doneAt) : fault.due || "미정",
      photo: fault.beforeUrl || fault.afterUrl || "",
      photoId: fault.beforeId || fault.afterId || "",
    });
  }
  const checkers = [...new Set(input.checklists.filter((row) => row.ym === input.ym && row.status === "제출" && !row.test && row.checker.trim()).map((row) => row.checker.trim()))];
  const base = fileSafe(school);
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
    findings,
    summaryFile: `${base}_점검총괄표_${input.ym}_그록.pdf`,
    gianFile: `${base}_기안문_${input.ym}_그록.pdf`,
  };
}

export function buildGian(result: MonthResult, office: string) {
  const receiver = office.trim() || "내부결재";
  const basisOffice = office.trim() || "관할 교육지원청";
  const lines = [
    `수신: ${receiver}`,
    "",
    `제목: ${result.title}`,
    "",
    `1. 근거: 교육시설 등의 안전 및 유지관리 등에 관한 법률 제13조, 교육시설 안전점검 등에 관한 지침, ${basisOffice} 공문`,
    "",
    "2. 점검개요",
    `  가. 점검일시: ${result.from} ~ ${result.to}`,
    `  나. 점검대상: ${result.school} 시설 ${result.total}개 장소`,
    "  다. 점검방법: 자체점검",
    `  라. 점검반: ${result.checkers.length ? result.checkers.join(", ") : "담당 교원"}`,
    "",
    "3. 점검결과",
    `  가. 점검 총괄표: 제출 ${result.submitted}/${result.total}곳, ◯ ${result.marks.O}, △ ${result.marks.T}, ✕ ${result.marks.X}`,
    `  나. 판정 결과: 적합(◯) ${result.marks.O}건, 관찰(△) ${result.marks.T}건, 부적합(✕) ${result.marks.X}건`,
    `  다. 지적사항 ${result.findings.length}건 (체크리스트 부적합 ✕ ${result.marks.X}건, 관찰 △ ${result.marks.T}건${result.findings.length > result.marks.X + result.marks.T ? `, 그 밖 고장 ${result.findings.length - result.marks.X - result.marks.T}건` : ""})`,
    "",
    "4. 지적사항 및 조치계획",
  ];
  const shown = result.findings.slice(0, 12);
  if (result.submitted === 0) lines.push("  제출된 체크리스트가 없어요.");
  else if (!shown.length) lines.push("  해당 없음.");
  shown.forEach((row, index) => {
    lines.push(`  ${index + 1}) ${row.place} ${row.title} (${row.mark}) — ${row.plan}`);
    if (row.memo) lines.push(`     내용: ${row.memo}`);
    lines.push(`     ${findingAction(row)}`);
  });
  if (result.findings.length > shown.length) lines.push(`  외 ${result.findings.length - shown.length}건은 붙임 총괄표 참조.`);
  const next: string[] = [];
  if (result.submitted === 0) next.push("제출된 체크리스트가 없어요.");
  else if (result.findings.some((row) => row.status === "접수" || row.status === "조치중" || row.status === "기록 없음")) {
    next.push("미조치 사항은 담당 교원이 기한 안에 조치하고 결과를 기록합니다.");
  } else if (result.findings.length) {
    next.push("발견된 사항의 조치는 마쳤습니다. 다음 점검에서 다시 확인합니다.");
  } else {
    next.push("이 달 지적사항은 없습니다. 다음 달에도 같은 항목으로 점검합니다.");
  }
  if (result.missed.length) next.push(`미제출 ${result.missed.length}개 장소(${result.missed.join(", ")})는 담당자에게 안내해 점검을 마칩니다.`);
  next.push("점검 결과의 홈페이지 공개 여부는 결재 후 정합니다.");
  lines.push("", "5. 향후계획", `  ${next.join(" ")}`, "", "붙임  1. 점검 총괄표 1부.  끝.", "", `${result.school}장`);
  return lines.join("\n");
}

const CSS = [
  `/*__FONTS__*/@font-face{font-family:"Noto Sans KR";src:url("__FONT__") format("woff2");font-weight:400;font-style:normal}`,
  `@font-face{font-family:"Noto Sans KR";src:url("__FONT__") format("woff2");font-weight:700;font-style:normal}`,
  '@page{size:A4;margin:14mm}body{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;font-size:10pt;color:#1f2937;margin:0;background:#fff;width:794px;box-sizing:border-box;padding:36px}',
  "h1{font-size:16pt;margin:0 0 4px;color:#1e3a8a}.sub{color:#475569;margin:0 0 12px}h2{font-size:12pt;color:#1e3a8a;margin:16px 0 6px}",
  "table{border-collapse:collapse;width:100%;margin-bottom:8px}th,td{border:1px solid #cbd5e1;padding:4px 6px;font-size:9pt;text-align:left;vertical-align:top;word-break:keep-all}th{background:#e8efff;color:#1e3a8a}.nw{white-space:nowrap}",
  ".box{display:inline-block;border:1px solid #cbd5e1;border-radius:6px;padding:8px 10px;margin:0 6px 6px 0;min-width:72px;text-align:center}.box b{display:block;font-size:14pt;color:#1e3a8a}",
  ".find{border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;margin:0 0 8px}.find img{max-width:180px;max-height:42mm;object-fit:contain;display:block;margin-top:6px}",
  ".gian p{margin:0;font-size:11pt;line-height:1.55;min-height:1.55em}",
].join("");

export function reportPhotoSrc(url: string, origin: string) {
  if (!url) return "";
  if (url.startsWith("data:") || /^https?:\/\//.test(url)) return url;
  const path = url.startsWith("/") ? url : `/${url}`;
  return `${origin.replace(/\/$/, "")}${withBase(path)}`;
}

function photoFor(row: ResultFinding, origin: string, embedded: Map<string, string>, photos: boolean) {
  if (!photos) return "";
  const data = embedded.get(row.key);
  if (data?.startsWith("data:")) return data;
  if (!row.photo || /^https?:\/\//.test(row.photo)) return "";
  return reportPhotoSrc(row.photo, origin);
}

export function summaryHtml(result: MonthResult, options: { origin?: string; photos?: boolean; embedded?: Map<string, string> } = {}) {
  const origin = options.origin || "";
  const embedded = options.embedded || new Map<string, string>();
  const photos = options.photos !== false;
  const placeRows = result.places
    .map((row) => `<tr data-pdf-block><td>${esc(row.name)}</td><td class="nw">${esc(row.area)}</td><td class="nw">${esc(row.owner)}</td><td class="nw">${row.submitted ? "제출" : "미제출"}</td><td class="nw">${row.O}</td><td class="nw">${row.T}</td><td class="nw">${row.X}</td><td>${esc(row.fixNote || "")}</td></tr>`)
    .join("");
  const areaRows = result.areas
    .map((row) => `<tr data-pdf-block><td>${esc(row.area)}</td><td class="nw">${row.places}</td><td class="nw">${row.submitted}</td><td class="nw">${row.O}</td><td class="nw">${row.T}</td><td class="nw">${row.X}</td></tr>`)
    .join("");
  const blocks = result.findings
    .map((row) => {
      const src = photoFor(row, origin, embedded, photos);
      return `<div class="find" data-pdf-block><b>${esc(row.place)}</b> · ${esc(row.area)} · ${esc(row.title)} (${row.mark}) · ${esc(row.plan)}${row.memo ? `<br>내용: ${esc(row.memo)}` : ""}<br>${esc(findingAction(row))}${src ? `<img src="${esc(src)}" alt="">` : "<br>사진 없음"}</div>`;
    })
    .join("");
  const emptyNote = result.submitted === 0 ? "제출된 체크리스트가 없어요." : "지적사항이 없습니다.";
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><style>${CSS}</style></head><body>
<h1 data-pdf-block="head">점검 총괄표</h1><p class="sub" data-pdf-block="head">${esc(result.school)} · ${esc(result.title)}<br>${esc(result.label)} (${esc(result.from)} ~ ${esc(result.to)})</p>
<div data-pdf-block="head"><div class="box"><b>${result.submitted}/${result.total}</b>제출</div><div class="box"><b>${result.marks.O}</b>◯</div><div class="box"><b>${result.marks.T}</b>△</div><div class="box"><b>${result.marks.X}</b>✕</div></div>
<h2 data-pdf-block="head">장소별</h2><table><tr data-pdf-block="head"><th>장소</th><th>분야</th><th>담당</th><th>제출</th><th>◯</th><th>△</th><th>✕</th><th>조치 메모</th></tr>${placeRows || '<tr data-pdf-block><td colspan="8">장소가 없습니다.</td></tr>'}</table>
<h2 data-pdf-block="head">분야별</h2><table><tr data-pdf-block="head"><th>분야</th><th>장소</th><th>제출</th><th>◯</th><th>△</th><th>✕</th></tr>${areaRows || '<tr data-pdf-block><td colspan="6">분야가 없습니다.</td></tr>'}</table>
<h2 data-pdf-block="head">지적사항과 조치</h2>${blocks || `<p data-pdf-block>${emptyNote}</p>`}
</body></html>`;
}

export function gianHtml(title: string, body: string) {
  const lines = body.split("\n").map((line) => {
    const head = /^(제목:|[1-5]\. |붙임)/.test(line);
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
