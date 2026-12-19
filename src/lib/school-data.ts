import { isPlaceGuideId, suggestGuideArea } from "@/data/inspectionGuide";
import { answersJson, parseAnswers, type Checklist } from "./checklist";
import { faultFieldName } from "./fault-field";
import { menuRows, sampleLegal, sampleLocations } from "./catalog";
import { hashPin, nid, publicPhotoUrl, seoulDay, seoulStamp } from "./format";
import { explainShareFailure, personHasEmail, splitAccountEmails } from "./accounts";
import { photoReaderEmails, sharePhotoReaders } from "./photo-access";
import { copySchoolFiles, type CopyFailure, type CopyOptions } from "./photo-copy";
import {
  driveCreate,
  GoogleApiError,
  driveGet,
  driveList,
  drivePermission,
  driveTrash,
  driveUpload,
  photoQuery,
  sheetQuery,
  sheetsBatchUpdate,
  sheetsGet,
  sheetsValuesAppend,
  sheetsValuesBatchUpdate,
  sheetsValuesGet,
  sheetsValuesUpdate,
  type Fetcher,
} from "./google-rest";
import {
  APP_MARKER,
  DATA_FOLDER_NAME,
  DATA_VERSION,
  EVIDENCE_FOLDER_NAME,
  PHOTO_FOLDER_NAME,
  REPORT_FOLDER_LEGACY,
  REPORT_FOLDER_NAME,
  SHEET_FILE_NAME,
  SHEET_AUDIT,
  SHEET_LEGAL,
  SHEET_LOCATIONS,
  SHEET_MENU,
  SHEET_MONTH,
  SHEET_PEOPLE,
  SHEET_CHECKS,
  SHEET_RECORDS,
  SHEET_SETTINGS,
  defaultSettings,
  type Connection,
  type Fault,
  type FoundSchool,
  type LegalItem,
  type Location,
  type MenuItem,
  type Person,
  type SchoolSnapshot,
  type Settings,
  type User,
} from "./types";

const FOLDER = "application/vnd.google-apps.folder";
const SPREADSHEET = "application/vnd.google-apps.spreadsheet";

const LOC_HEADERS = [
  "위치ID",
  "구분",
  "건물",
  "층",
  "장소명",
  "담당자",
  "담당자이메일",
  "즐겨찾기",
  "사용",
  "대리담당자",
  "대리이메일",
  "대리시작",
  "대리종료",
  "점검분야",
  "주기",
  "비고",
  "등록일",
  "안내분야",
  "제외항목",
];
const LOC_COL = "S";
const MENU_HEADERS = ["분야", "번호", "항목", "사용"];
const PEOPLE_HEADERS = ["이름", "이메일", "담당분야", "알림받기", "연락처", "공동관리자", "PIN해시", "다른이메일"];
const RECORD_HEADERS = [
  "기록ID",
  "등록일시",
  "점검자",
  "위치구분",
  "위치",
  "분야",
  "항목",
  "기타입력",
  "메모",
  "상태",
  "조치기한",
  "담당자",
  "담당자이메일",
  "조치전사진ID",
  "조치전URL",
  "조치후사진ID",
  "조치후URL",
  "조치완료일시",
  "조치메모",
  "위치ID",
  "긴급",
  "조치방법",
  "시험",
  "조치수정내용",
  "안내항목",
  "조치구분",
];
const RECORD_COL = "Z";
const CHECK_HEADERS = ["기록ID", "장소ID", "년월", "담당자", "결과", "조치수정내용", "제출시각", "상태", "시험"];
const CHECK_COL = "I";
const LEGAL_HEADERS = ["항목", "주기(개월)", "최근실시일", "다음예정일", "담당자", "담당자이메일", "증빙링크", "비고"];
const MONTH_HEADERS = ["월", "위치ID", "위치", "담당자", "담당자이메일", "결과", "점검자", "점검일시", "불량건수"];

const SETTING_HELP: Record<string, string> = {
  앱: "이 시트는 학교 시설 안전점검 앱 데이터입니다.",
  학교명: "화면 위쪽에 나옵니다.",
  관할교육지원청: "나중에 기안문 근거에 씁니다. 비워 둘 수 있습니다.",
  안전점검담당자: "총괄표 작성자와 기안문 담당자에 씁니다. 비어 있으면 로그인한 이름이나 점검자를 씁니다.",
  안전점검담당자직위: "담당자 이름 앞에 붙습니다. 이름이 없으면 쓰지 않습니다.",
  관리자: "소유자 구글 계정. 이 계정은 PIN 없이 관리자 모드로 들어옵니다.",
  안전점검의날: "매월 이 날까지 점검을 마칩니다. 기본 4일.",
  미점검독려: "점검일 이후 며칠 뒤 독려할지. 기본 2일.",
  기본조치기한: "고장 신고의 기본 조치 기한(일). 기본 7일.",
  알림시각: "0–23시. 앱이 열려 있을 때만 이 기기 알림을 띄웁니다.",
  미리보기방식: "셀이미지는 시트 안 비공개 그림입니다. 이 앱은 링크 사진만 지원합니다.",
  연도표시: "school=학년도(3월), cal=연도(1월).",
  본인확인: "phone4=연락처 뒤 4자리, pin=담당자별 PIN.",
  캘린더자동등록: "예전 값입니다. 앱은 사용하지 않습니다.",
  캘린더일정ID: "예전 값입니다. 앱은 사용하지 않습니다.",
};

function parseEventIds(raw: string): Record<string, string> {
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

export type Api = { token: string; fetchImpl?: Fetcher };

function f(api: Api): Fetcher {
  return api.fetchImpl ?? fetch;
}

function cell(row: string[] | undefined, index: number) {
  return (row?.[index] ?? "").trim();
}

function yn(value: boolean) {
  return value ? "Y" : "N";
}

function isYes(value: string) {
  return value === "Y" || value === "1" || value.toLowerCase() === "true";
}

function rangeFor(title: string, a1: string) {
  return `'${title}'!${a1}`;
}

function settingsRows(settings: Settings): string[][] {
  const pairs: [string, string][] = [
    ["앱", APP_MARKER],
    ["버전", settings.version || DATA_VERSION],
    ["학교명", settings.schoolName],
    ["관할교육지원청", settings.office || ""],
    ["안전점검담당자", settings.officerName || ""],
    ["안전점검담당자직위", settings.officerTitle || ""],
    ["관리자", settings.adminEmail],
    ["비밀번호해시", settings.pinHash],
    ["사진폴더ID", settings.photoFolderId],
    ["안전점검의날", String(settings.checkDay || 4)],
    ["미점검독려", String(settings.followDays || 2)],
    ["기본조치기한", String(settings.defaultDueDays || 7)],
    ["알림사용", yn(settings.notify)],
    ["알림시각", String(settings.notifyHour ?? 8)],
    ["주말알림", yn(settings.weekendNotify)],
    ["미리보기방식", settings.previewMode],
    ["기타승격기준", String(settings.etcPromote || 2)],
    ["연도표시", settings.yearMode],
    ["본인확인", settings.authMode],
    ["테스트모드", yn(settings.testMode)],
    ["사진품질", settings.photoQuality],
    ["사진정리년수", String(settings.cleanupYears || 0)],
    ["공동관리자메일", yn(settings.coMail)],
    ["사용설명서", settings.manualUrl || ""],
    ["캘린더자동등록", yn(settings.calendarSync)],
    ["캘린더일정ID", JSON.stringify(settings.calendarEventIds || {})],
  ];
  return [["항목", "값", "설명"], ...pairs.map(([key, value]) => [key, value, SETTING_HELP[key] || ""])];
}

function parseSettings(rows: string[][]): Settings {
  const map = new Map<string, string>();
  rows.forEach((row) => {
    const key = cell(row, 0);
    if (!key || key === "항목" || key === "키") return;
    map.set(key, cell(row, 1));
  });
  if (map.get("앱") !== APP_MARKER) {
    throw new Error("학교안전점검 시트가 아닙니다. 관리자가 만든 시트를 선택해 주세요.");
  }
  const hour = Number(map.get("알림시각") || "8");
  const checkDay = Number(map.get("안전점검의날") || "4");
  const years = Number(map.get("사진정리년수") || "0");
  return defaultSettings({
    schoolName: map.get("학교명") || "학교",
    office: map.get("관할교육지원청") || "",
    officerName: map.get("안전점검담당자") || "",
    officerTitle: map.get("안전점검담당자직위") || "",
    adminEmail: (map.get("관리자") || map.get("관리자이메일") || "").toLowerCase(),
    pinHash: map.get("비밀번호해시") || "",
    photoFolderId: map.get("사진폴더ID") || "",
    checkDay: Number.isFinite(checkDay) ? Math.min(28, Math.max(1, Math.round(checkDay))) : 4,
    followDays: Number(map.get("미점검독려") || "2") || 2,
    defaultDueDays: Number(map.get("기본조치기한") || "7") || 7,
    notify: map.get("알림사용") !== "N",
    notifyHour: Number.isFinite(hour) ? Math.min(23, Math.max(0, Math.round(hour))) : 8,
    weekendNotify: isYes(map.get("주말알림") || ""),
    previewMode: map.get("미리보기방식") === "링크" ? "링크" : "셀이미지",
    etcPromote: Number(map.get("기타승격기준") || "2") || 2,
    yearMode: map.get("연도표시") === "cal" ? "cal" : "school",
    authMode: map.get("본인확인") === "pin" ? "pin" : "phone4",
    testMode: isYes(map.get("테스트모드") || ""),
    photoQuality: map.get("사진품질") === "선명하게" ? "선명하게" : "기본",
    cleanupYears: Number.isFinite(years) && years > 0 ? Math.round(years) : 0,
    coMail: isYes(map.get("공동관리자메일") || ""),
    manualUrl: map.get("사용설명서") || "",
    calendarSync: isYes(map.get("캘린더자동등록") || ""),
    calendarEventIds: parseEventIds(map.get("캘린더일정ID") || ""),
    version: map.get("버전") || DATA_VERSION,
  });
}

function locRow(loc: Location): string[] {
  return [
    loc.id,
    loc.type,
    loc.building,
    loc.floor,
    loc.place,
    loc.owner,
    loc.ownerEmail,
    loc.fav ? "Y" : "",
    loc.active ? "Y" : "N",
    loc.deputy,
    loc.deputyEmail,
    loc.deputyStart,
    loc.deputyEnd,
    loc.fields,
    loc.cycle || "월간",
    loc.note,
    loc.created || "",
    isPlaceGuideId(loc.guideArea) ? loc.guideArea : "",
    loc.skipItems || "",
  ];
}

function parseLocations(rows: string[][]): Location[] {
  return rows
    .filter((row) => cell(row, 0) && cell(row, 0) !== "위치ID")
    .map((row) => ({
      id: cell(row, 0),
      type: (cell(row, 1) === "교외" ? "교외" : "교내") as Location["type"],
      building: cell(row, 2),
      floor: cell(row, 3),
      place: cell(row, 4),
      owner: cell(row, 5),
      ownerEmail: cell(row, 6).toLowerCase(),
      fav: isYes(cell(row, 7)),
      active: cell(row, 8) !== "N" && cell(row, 8) !== "0",
      deputy: cell(row, 9),
      deputyEmail: cell(row, 10).toLowerCase(),
      deputyStart: cell(row, 11),
      deputyEnd: cell(row, 12),
      fields: cell(row, 13),
      cycle: cell(row, 14) || "월간",
      note: cell(row, 15),
      created: /^\d{4}-\d{2}-\d{2}/.test(cell(row, 16)) ? cell(row, 16).slice(0, 10) : "",
      guideArea: locationGuideArea(cell(row, 17), cell(row, 2), cell(row, 4)),
      skipItems: cell(row, 18),
    }))
    .filter((loc) => loc.place || loc.building);
}

function menuRow(item: MenuItem): string[] {
  return [item.field, String(item.no), item.item, item.on ? "Y" : "N"];
}

function parseMenu(rows: string[][]): MenuItem[] {
  return rows
    .filter((row) => cell(row, 2) && cell(row, 0) !== "분야")
    .map((row) => ({
      field: cell(row, 0),
      no: Number(cell(row, 1)) || 0,
      item: cell(row, 2),
      on: cell(row, 3) !== "N",
    }));
}

function personRow(person: Person): string[] {
  return [
    person.name,
    person.email,
    person.fields,
    person.notify ? "Y" : "N",
    person.phone,
    person.coAdmin ? "Y" : "",
    person.pinHash,
    person.altEmail || "",
  ];
}

function parsePeople(rows: string[][]): Person[] {
  return rows
    .filter((row) => cell(row, 0) && cell(row, 0) !== "이름")
    .map((row) => ({
      name: cell(row, 0),
      email: cell(row, 1).toLowerCase(),
      fields: cell(row, 2),
      notify: cell(row, 3) !== "N",
      phone: cell(row, 4),
      coAdmin: isYes(cell(row, 5)),
      pinHash: cell(row, 6),
      altEmail: cell(row, 7).toLowerCase(),
    }));
}

function recordRow(record: Fault): string[] {
  return [
    record.id,
    record.at,
    record.checker,
    record.locType,
    record.location,
    record.field,
    record.item,
    record.etc,
    record.memo,
    record.status,
    record.due,
    record.owner,
    record.ownerEmail,
    record.beforeId,
    record.beforeUrl,
    record.afterId,
    record.afterUrl,
    record.doneAt,
    record.doneNote,
    record.locId,
    record.urgent ? "Y" : "",
    record.method,
    record.test ? "Y" : "",
    record.fixNote || "",
    record.guideItemId || "",
    record.plan || "",
  ];
}

function parseStatus(value: string): Fault["status"] {
  if (value === "수리중" || value === "완료" || value === "양호") return value;
  return "접수";
}

function parsePlan(value: string): Fault["plan"] {
  if (value === "현지시정" || value === "보수보강" || value === "정밀안전진단") return value;
  return "";
}

function parseRecords(rows: string[][]): Fault[] {
  return rows
    .filter((row) => cell(row, 0) && cell(row, 0) !== "기록ID")
    .map((row) => ({
      id: cell(row, 0),
      at: cell(row, 1),
      checker: cell(row, 2),
      locType: cell(row, 3),
      location: cell(row, 4),
      field: faultFieldName(cell(row, 5), cell(row, 24), parseStatus(cell(row, 9))),
      item: cell(row, 6),
      etc: cell(row, 7),
      memo: cell(row, 8),
      status: parseStatus(cell(row, 9)),
      due: cell(row, 10),
      owner: cell(row, 11),
      ownerEmail: cell(row, 12).toLowerCase(),
      beforeId: cell(row, 13),
      beforeUrl: cell(row, 14),
      afterId: cell(row, 15),
      afterUrl: cell(row, 16),
      doneAt: cell(row, 17),
      doneNote: cell(row, 18),
      locId: cell(row, 19),
      urgent: isYes(cell(row, 20)),
      method: cell(row, 21),
      test: isYes(cell(row, 22)),
      fixNote: cell(row, 23).slice(0, 300),
      guideItemId: cell(row, 24),
      plan: parsePlan(cell(row, 25)),
    }));
}

function legalRow(item: LegalItem): string[] {
  return [item.name, String(item.months), item.last, item.next, item.owner, item.ownerEmail, item.evidence, item.note];
}

function parseLegal(rows: string[][]): LegalItem[] {
  return rows
    .filter((row) => cell(row, 0) && cell(row, 0) !== "항목")
    .map((row) => ({
      name: cell(row, 0),
      months: Number(cell(row, 1)) || 12,
      last: cell(row, 2),
      next: cell(row, 3),
      owner: cell(row, 4),
      ownerEmail: cell(row, 5).toLowerCase(),
      evidence: cell(row, 6),
      note: cell(row, 7),
    }));
}

async function settle<T>(work: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown }> {
  try {
    return { ok: true, value: await work };
  } catch (error) {
    return { ok: false, error };
  }
}

export async function loadSchool(api: Api, spreadsheetId: string): Promise<SchoolSnapshot> {
  const [main, lists] = await Promise.all([
    settle(sheetsValuesGet(f(api), api.token, spreadsheetId, [
      rangeFor(SHEET_SETTINGS, "A:C"),
      rangeFor(SHEET_LOCATIONS, `A:${LOC_COL}`),
      rangeFor(SHEET_MENU, "A:D"),
      rangeFor(SHEET_PEOPLE, "A:H"),
      rangeFor(SHEET_RECORDS, `A:${RECORD_COL}`),
      rangeFor(SHEET_LEGAL, "A:H"),
    ])),
    settle(loadChecklists(api, spreadsheetId)),
  ]);
  if (!main.ok) throw main.error;
  if (!lists.ok) throw lists.error;
  const ranges = main.value.valueRanges ?? [];
  return {
    settings: parseSettings(ranges[0]?.values ?? []),
    locations: parseLocations(ranges[1]?.values ?? []),
    menu: parseMenu(ranges[2]?.values ?? []),
    people: parsePeople(ranges[3]?.values ?? []),
    records: parseRecords(ranges[4]?.values ?? []),
    legal: parseLegal(ranges[5]?.values ?? []),
    checklists: lists.value,
  };
}

/** 체크리스트 탭이 아직 없을 때만 빈 목록이다. 권한·일시 오류는 그대로 올린다. */
export function checklistTabMissing(error: unknown) {
  return error instanceof GoogleApiError && error.status === 400 && /Unable to parse range/i.test(error.message);
}

/** 잠깐의 시트 오류다. 학교 목록에서 빼지 않고 그대로 보여 준다. */
export function sheetOutage(error: unknown) {
  return error instanceof GoogleApiError && (error.status === 429 || error.status >= 500);
}

/** 이 파일만 학교 시트가 아닐 때 목록에서 빼니다. 로그인·시간 초과는 그대로 올립니다. */
export function keepDiscoverError(error: unknown) {
  if (error instanceof Error && error.message.startsWith("학교안전점검 시트가 아닙니다")) return false;
  if (error instanceof GoogleApiError && (error.status === 400 || error.status === 404)) return false;
  if (error instanceof GoogleApiError && error.status === 403 && !error.insufficientScope) return false;
  return true;
}

export function locationGuideArea(stored: string, building: string, place: string) {
  return isPlaceGuideId(stored) ? stored : suggestGuideArea(`${building} ${place}`);
}

export async function loadChecklists(api: Api, spreadsheetId: string): Promise<Checklist[]> {
  try {
    const got = await sheetsValuesGet(f(api), api.token, spreadsheetId, [rangeFor(SHEET_CHECKS, `A:${CHECK_COL}`)]);
    return parseChecklists(got.valueRanges?.[0]?.values ?? []);
  } catch (error) {
    if (checklistTabMissing(error)) return [];
    throw error;
  }
}

function checkRow(row: Checklist): string[] {
  return [row.id, row.locId, row.ym, row.checker, answersJson(row.answers), row.fixNote || "", row.submittedAt || "", row.status === "제출" ? "제출" : "임시", row.test ? "Y" : ""];
}

function parseChecklists(rows: string[][]): Checklist[] {
  return rows
    .filter((row) => cell(row, 0) && cell(row, 0) !== "기록ID")
    .map((row) => ({
      id: cell(row, 0),
      locId: cell(row, 1),
      ym: cell(row, 2),
      checker: cell(row, 3),
      answers: parseAnswers(row[4] || ""),
      fixNote: cell(row, 5).slice(0, 300),
      submittedAt: cell(row, 6),
      status: cell(row, 7) === "제출" ? "제출" : "임시",
      test: isYes(cell(row, 8)),
    }));
}

async function ensureChecklistSheet(api: Api, spreadsheetId: string) {
  const meta = await sheetsGet(f(api), api.token, spreadsheetId);
  const existing = (meta.sheets ?? []).find((sheet) => sheet.properties?.title === SHEET_CHECKS);
  if (existing) return;
  await sheetsBatchUpdate(f(api), api.token, spreadsheetId, [
    { addSheet: { properties: { title: SHEET_CHECKS, gridProperties: { frozenRowCount: 1 } } } },
  ]);
  await sheetsValuesUpdate(f(api), api.token, spreadsheetId, rangeFor(SHEET_CHECKS, `A1:${CHECK_COL}1`), [CHECK_HEADERS]);
}

export async function saveChecklists(api: Api, spreadsheetId: string, rows: Checklist[]) {
  await ensureChecklistSheet(api, spreadsheetId);
  await putChangedRows(api, spreadsheetId, SHEET_CHECKS, CHECK_COL, CHECK_HEADERS, rows.map(checkRow), (row) => row[0] || "");
}

export const STALE_MESSAGE = "다른 사람이 먼저 내용을 바꿨습니다. 최신 내용으로 다시 불러왔으니 확인한 뒤 저장해 주세요.";

export class ChecklistConflictError extends Error {
  constructor() {
    super(STALE_MESSAGE);
    this.name = "ChecklistConflictError";
  }
}

export function checklistSlotKey(row: { locId: string; ym: string; test?: boolean }) {
  return `${row.locId}\n${row.ym}\n${row.test ? "1" : "0"}`;
}

export function checklistFingerprint(row: Checklist) {
  return JSON.stringify(checkRow(row));
}

function sameIdSet(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  const seen = new Set(left);
  return right.every((id) => seen.has(id));
}

/** 이번 장소·달만 쓸지, 그 칸이 열린 뒤에 바뀌어 멈추지 정합니다. knownIds는 화면이 불러 둔 같은 칸의 기록ID입니다. */
export function checklistWriteDecision(
  baseline: Checklist | null,
  fresh: Checklist[],
  entry: Checklist,
  knownIds: string[] = baseline ? [baseline.id] : [],
): { action: "write"; row: Checklist } | { action: "conflict" } {
  const key = checklistSlotKey(entry);
  if (baseline && checklistSlotKey(baseline) !== key) return { action: "conflict" };
  const slot = fresh.filter((row) => checklistSlotKey(row) === key);
  const known = [...new Set(knownIds.filter(Boolean))];
  if (!sameIdSet(slot.map((row) => row.id), known)) return { action: "conflict" };
  if (!baseline) return { action: "write", row: entry };
  const same = slot.find((row) => row.id === baseline.id);
  if (!same) return { action: "conflict" };
  if (checklistFingerprint(same) !== checklistFingerprint(baseline)) return { action: "conflict" };
  return { action: "write", row: { ...entry, id: same.id } };
}

/** 저장 직전에 시트를 다시 읽고, 같은 장소·달이 바뀌었으면 아무것도 쓰지 않습니다. */
export async function assertChecklistCurrent(
  api: Api,
  spreadsheetId: string,
  slot: { locId: string; ym: string; test?: boolean },
  baseline: Checklist | null,
  knownIds: string[] = baseline ? [baseline.id] : [],
) {
  const fresh = await loadChecklists(api, spreadsheetId);
  const entry: Checklist = baseline ?? {
    id: "pending",
    locId: slot.locId,
    ym: slot.ym,
    checker: "",
    answers: [],
    fixNote: "",
    submittedAt: "",
    status: "임시",
    test: Boolean(slot.test),
  };
  if (checklistWriteDecision(baseline, fresh, { ...entry, locId: slot.locId, ym: slot.ym, test: Boolean(slot.test) }, knownIds).action === "conflict") {
    throw new ChecklistConflictError();
  }
}

/** 이번 장소·달 한 줄만 시트에 반영합니다. 판단과 쓰기는 같은 읽기를 씁니다. 다른 장소·달은 건드리지 않습니다. */
export async function saveChecklistEntry(
  api: Api,
  spreadsheetId: string,
  entry: Checklist,
  baseline: Checklist | null,
  knownIds: string[] = baseline ? [baseline.id] : [],
) {
  await ensureChecklistSheet(api, spreadsheetId);
  await ensureHeader(api, spreadsheetId, SHEET_CHECKS, CHECK_COL, CHECK_HEADERS);
  const grid = await readGrid(api, spreadsheetId, SHEET_CHECKS, `A:${CHECK_COL}`);
  const decision = checklistWriteDecision(baseline, parseChecklists(grid), entry, knownIds);
  if (decision.action === "conflict") throw new ChecklistConflictError();
  const cells = checkRow(decision.row);
  let rowNumber = 0;
  grid.forEach((row, index) => {
    if (index > 0 && row[0] === decision.row.id && !rowNumber) rowNumber = index + 1;
  });
  if (rowNumber) {
    await sheetsValuesUpdate(f(api), api.token, spreadsheetId, rangeFor(SHEET_CHECKS, `A${rowNumber}:${CHECK_COL}${rowNumber}`), [cells]);
  } else {
    await sheetsValuesAppend(f(api), api.token, spreadsheetId, rangeFor(SHEET_CHECKS, `A1:${CHECK_COL}1`), [cells]);
  }
  return decision.row;
}

export async function canAccess(api: Api, fileId: string) {
  try {
    await driveGet(f(api), api.token, fileId);
    return true;
  } catch {
    return false;
  }
}

async function discoverSchool(api: Api, file: { id: string; parents?: string[] }): Promise<FoundSchool | null> {
  try {
    const got = await sheetsValuesGet(f(api), api.token, file.id, [rangeFor(SHEET_SETTINGS, "A:C")]);
    const settings = parseSettings(got.valueRanges?.[0]?.values ?? []);
    const rootFolderId = file.parents?.[0] ?? "";
    let photoFolderId = settings.photoFolderId;
    if (!photoFolderId && rootFolderId) {
      const photos = await driveList(f(api), api.token, photoQuery(rootFolderId));
      photoFolderId = photos.files?.[0]?.id || "";
    }
    if (!photoFolderId) return null;
    return {
      connection: { spreadsheetId: file.id, rootFolderId, photoFolderId },
      schoolName: settings.schoolName,
      adminEmail: settings.adminEmail,
    };
  } catch (error) {
    if (keepDiscoverError(error)) throw error;
    return null;
  }
}

export async function findSchools(api: Api): Promise<FoundSchool[]> {
  const listed = await driveList(f(api), api.token, sheetQuery());
  const cards = await Promise.all((listed.files ?? []).map((file) => discoverSchool(api, file)));
  return cards.filter((card): card is FoundSchool => card !== null);
}

async function readGrid(api: Api, spreadsheetId: string, title: string, columns: string) {
  const got = await sheetsValuesGet(f(api), api.token, spreadsheetId, [rangeFor(title, columns)]);
  return got.valueRanges?.[0]?.values ?? [];
}

function sameCells(left: string[], right: string[]) {
  const width = Math.max(left.length, right.length);
  for (let index = 0; index < width; index += 1) {
    if ((left[index] || "") !== (right[index] || "")) return false;
  }
  return true;
}

async function ensureHeader(api: Api, spreadsheetId: string, title: string, columns: string, headers: string[]) {
  const grid = await readGrid(api, spreadsheetId, title, `A1:${columns}1`);
  const current = grid[0] || [];
  const missing = !current[0] || headers.some((header, index) => (current[index] || "") !== header);
  if (!missing) return;
  await sheetsValuesUpdate(f(api), api.token, spreadsheetId, rangeFor(title, `A1:${columns}1`), [headers]);
}

/** Read the key column immediately before writing, then change only rows whose cells differ. */
async function putChangedRows(
  api: Api,
  spreadsheetId: string,
  title: string,
  columns: string,
  headers: string[],
  incoming: string[][],
  keyOf: (row: string[]) => string,
) {
  await ensureHeader(api, spreadsheetId, title, columns, headers);
  const grid = await readGrid(api, spreadsheetId, title, `A:${columns}`);
  const found = new Map<string, { row: number; cells: string[] }>();
  grid.forEach((cells, index) => {
    if (index === 0) return;
    const key = keyOf(cells);
    if (key && !found.has(key)) found.set(key, { row: index + 1, cells });
  });
  const updates: { range: string; values: string[][] }[] = [];
  const appends: string[][] = [];
  for (const cells of incoming) {
    const key = keyOf(cells);
    if (!key) continue;
    const current = found.get(key);
    if (!current) appends.push(cells);
    else if (!sameCells(current.cells, cells)) updates.push({ range: rangeFor(title, `A${current.row}:${columns}${current.row}`), values: [cells] });
  }
  if (updates.length) await sheetsValuesBatchUpdate(f(api), api.token, spreadsheetId, updates);
  if (appends.length) await sheetsValuesAppend(f(api), api.token, spreadsheetId, rangeFor(title, `A1:${columns}1`), appends);
}

export async function saveSettings(api: Api, spreadsheetId: string, settings: Settings) {
  const rows = settingsRows(settings).slice(1);
  await putChangedRows(api, spreadsheetId, SHEET_SETTINGS, "C", ["항목", "값", "설명"], rows, (row) => row[0] || "");
}

export async function saveLocations(api: Api, spreadsheetId: string, locations: Location[]) {
  await putChangedRows(api, spreadsheetId, SHEET_LOCATIONS, LOC_COL, LOC_HEADERS, locations.map(locRow), (row) => row[0] || "");
}

function peopleEmailKey(row: string[]) {
  return (row[1] || "").trim().toLowerCase();
}

function peopleNameKey(row: string[]) {
  return (row[0] || "").trim().toLowerCase();
}

function peoplePhoneKey(row: string[]) {
  return (row[4] || "").replace(/\D/g, "");
}

function peopleCoAdminKey(row: string[]) {
  return isYes(row[5] || "");
}

function peopleAltKey(row: string[]) {
  return splitAccountEmails(row[7] || "").join(", ");
}

function samePeopleRole(left: string[], right: string[]) {
  return peopleNameKey(left) === peopleNameKey(right)
    && peoplePhoneKey(left) === peoplePhoneKey(right)
    && peopleCoAdminKey(left) === peopleCoAdminKey(right);
}

function sameIndexPeopleRow(
  sheetRows: { row: number; cells: string[] }[],
  used: Set<number>,
  index: number,
  cells: string[],
) {
  const current = sheetRows[index];
  if (!current || used.has(current.row)) return undefined;
  if (peopleNameKey(current.cells) !== peopleNameKey(cells)) return undefined;
  const sheetEmail = peopleEmailKey(current.cells);
  const incomingEmail = peopleEmailKey(cells);
  if (sheetEmail && incomingEmail && sheetEmail !== incomingEmail) return undefined;
  return current;
}

function mergeAltEmails(sheetAlt: string, incomingAlt: string) {
  const merged = [...splitAccountEmails(sheetAlt), ...splitAccountEmails(incomingAlt)];
  return [...new Set(merged)].join(", ");
}

/** 다른 기기가 방금 붙인 계정은, 늦게 도착한 빈 이메일 저장이 지우지 않게 합니다. */
function keepSheetLogin(incoming: string[], sheet: string[]) {
  if (peopleEmailKey(incoming) || (!peopleEmailKey(sheet) && !peopleAltKey(sheet))) return incoming;
  const next = incoming.slice();
  if (peopleEmailKey(sheet)) next[1] = sheet[1] || "";
  next[7] = mergeAltEmails(sheet[7] || "", incoming[7] || "");
  return next;
}

export async function savePeople(api: Api, spreadsheetId: string, people: Person[]) {
  await ensureHeader(api, spreadsheetId, SHEET_PEOPLE, "H", PEOPLE_HEADERS);
  const grid = await readGrid(api, spreadsheetId, SHEET_PEOPLE, "A:H");
  const sheetRows = grid.flatMap((cells, index) => (index === 0 ? [] : [{ row: index + 1, cells }]));
  const namedRows = sheetRows.filter((row) => peopleNameKey(row.cells));
  const incoming = people.map(personRow);
  const used = new Set<number>();
  const matched = new Map<number, { row: number; cells: string[] }>();
  const aligned = incoming.length === namedRows.length;

  incoming.forEach((cells, index) => {
    const email = peopleEmailKey(cells);
    if (!email) return;
    const hit = sheetRows.find((row) => !used.has(row.row) && peopleEmailKey(row.cells) === email);
    if (!hit) return;
    used.add(hit.row);
    matched.set(index, hit);
  });
  incoming.forEach((cells, index) => {
    if (!aligned || matched.has(index)) return;
    const hit = sameIndexPeopleRow(namedRows, used, index, cells);
    if (!hit) return;
    used.add(hit.row);
    matched.set(index, hit);
  });
  namedRows.forEach((sheetRow) => {
    if (used.has(sheetRow.row) || peopleEmailKey(sheetRow.cells)) return;
    const index = incoming.findIndex((cells, row) => !matched.has(row) && samePeopleRole(cells, sheetRow.cells));
    if (index < 0) return;
    used.add(sheetRow.row);
    matched.set(index, sheetRow);
  });

  const updates: { range: string; values: string[][] }[] = [];
  const appends: string[][] = [];
  incoming.forEach((cells, index) => {
    if (!peopleNameKey(cells) && !peopleEmailKey(cells)) return;
    const current = matched.get(index);
    if (!current) {
      appends.push(cells);
      return;
    }
    const next = keepSheetLogin(cells, current.cells);
    if (!sameCells(current.cells, next)) updates.push({ range: rangeFor(SHEET_PEOPLE, `A${current.row}:H${current.row}`), values: [next] });
  });
  if (updates.length) await sheetsValuesBatchUpdate(f(api), api.token, spreadsheetId, updates);
  if (appends.length) await sheetsValuesAppend(f(api), api.token, spreadsheetId, rangeFor(SHEET_PEOPLE, "A1:H1"), appends);
}

export async function saveRecords(api: Api, spreadsheetId: string, records: Fault[]) {
  await ensureHeader(api, spreadsheetId, SHEET_RECORDS, RECORD_COL, RECORD_HEADERS);
  const grid = await readGrid(api, spreadsheetId, SHEET_RECORDS, `A:${RECORD_COL}`);
  const found = new Map<string, { row: number; cells: string[] }>();
  grid.forEach((cells, index) => {
    if (index === 0 || !cells[0] || cells[0] === "기록ID") return;
    found.set(cells[0], { row: index + 1, cells });
  });
  const pending = records.filter((record) => {
    const current = found.get(record.id);
    return !current || !sameCells(current.cells, recordRow(record));
  });
  if (pending.length) {
    const fresh = await readGrid(api, spreadsheetId, SHEET_RECORDS, "A:A");
    const rowOf = new Map<string, number>();
    fresh.forEach((cells, index) => {
      if (index > 0 && cells[0]) rowOf.set(cells[0], index + 1);
    });
    const updates: { range: string; values: string[][] }[] = [];
    const appends: Fault[] = [];
    for (const record of pending) {
      const row = rowOf.get(record.id);
      if (!row) appends.push(record);
      else updates.push({ range: rangeFor(SHEET_RECORDS, `A${row}:${RECORD_COL}${row}`), values: [recordRow(record)] });
    }
    if (updates.length) await sheetsValuesBatchUpdate(f(api), api.token, spreadsheetId, updates);
    for (const record of appends) await appendRecord(api, spreadsheetId, record);
  }
  await writeMonth(api, spreadsheetId);
}

export async function saveLegal(api: Api, spreadsheetId: string, legal: LegalItem[]) {
  await putChangedRows(api, spreadsheetId, SHEET_LEGAL, "H", LEGAL_HEADERS, legal.map(legalRow), (row) => row[0] || "");
}

export async function saveMenu(api: Api, spreadsheetId: string, menu: MenuItem[]) {
  await putChangedRows(api, spreadsheetId, SHEET_MENU, "D", MENU_HEADERS, menu.map(menuRow), (row) => `${row[0]}|${row[2]}`);
}

const AUDIT_HEADERS = ["일시", "변경자", "작업", "내용"];

function clipText(value: string, max: number) {
  return String(value || "").slice(0, max);
}

export function auditCells(who: string, action: string, detail: string, now = new Date()) {
  const text = String(detail || "").replace(/^[=+\-@]/, "'").slice(0, 400);
  return [seoulStamp(now), clipText(who || "알 수 없음", 60), clipText(action, 40), text];
}

export async function appendAdminLog(api: Api, spreadsheetId: string, who: string, action: string, detail: string, now = new Date()) {
  const fetchImpl = f(api);
  const meta = await sheetsGet(fetchImpl, api.token, spreadsheetId);
  const existing = (meta.sheets ?? []).find((sheet) => sheet.properties?.title === SHEET_AUDIT);
  if (!existing) {
    const added = await sheetsBatchUpdate(fetchImpl, api.token, spreadsheetId, [
      { addSheet: { properties: { title: SHEET_AUDIT, gridProperties: { frozenRowCount: 1 } } } },
    ]);
    const sheetId = (added as { replies?: { addSheet?: { properties?: { sheetId?: number } } }[] }).replies?.[0]?.addSheet?.properties?.sheetId;
    if (sheetId != null) {
      await sheetsBatchUpdate(fetchImpl, api.token, spreadsheetId, [
        {
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 4 },
            cell: { userEnteredFormat: { textFormat: { bold: true } } },
            fields: "userEnteredFormat.textFormat.bold",
          },
        },
      ]);
    }
    await sheetsValuesUpdate(fetchImpl, api.token, spreadsheetId, rangeFor(SHEET_AUDIT, "A1:D1"), [AUDIT_HEADERS]);
  }
  await sheetsValuesAppend(fetchImpl, api.token, spreadsheetId, rangeFor(SHEET_AUDIT, "A1:D1"), [auditCells(who, action, detail, now)]);
}

export async function appendRecord(api: Api, spreadsheetId: string, record: Fault) {
  await ensureHeader(api, spreadsheetId, SHEET_RECORDS, RECORD_COL, RECORD_HEADERS);
  await sheetsValuesAppend(f(api), api.token, spreadsheetId, rangeFor(SHEET_RECORDS, `A1:${RECORD_COL}1`), [recordRow(record)]);
}

async function writeMonth(api: Api, spreadsheetId: string) {
  const records = parseRecords(await readGrid(api, spreadsheetId, SHEET_RECORDS, `A:${RECORD_COL}`));
  const byKey = new Map<string, string[]>();
  for (const record of records) {
    if (!record.locId || record.test) continue;
    const month = record.at.slice(0, 7);
    const key = `${month}|${record.locId}`;
    const bad = record.status !== "양호" ? 1 : 0;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, [
        month,
        record.locId,
        record.location,
        record.owner,
        record.ownerEmail,
        record.status === "양호" ? "이상없음" : "이상발견",
        record.checker,
        record.at,
        String(bad),
      ]);
    } else {
      if (record.status !== "양호") prev[5] = "이상발견";
      prev[6] = record.checker;
      prev[7] = record.at;
      prev[8] = String(Number(prev[8] || 0) + bad);
    }
  }
  await putChangedRows(api, spreadsheetId, SHEET_MONTH, "I", MONTH_HEADERS, [...byKey.values()], (row) => `${row[0]}|${row[1]}`);
}

export async function rememberStaff(api: Api, spreadsheetId: string, person: Person) {
  const snapshot = await loadSchool(api, spreadsheetId);
  const email = person.email.toLowerCase();
  const exists = snapshot.people.some((row) => personHasEmail(row, email));
  const next = exists
    ? snapshot.people.map((row) => (personHasEmail(row, email) ? { ...row, name: person.name || row.name } : row))
    : [...snapshot.people, { ...person, email, coAdmin: false, pinHash: "" }];
  await savePeople(api, spreadsheetId, next);
  return next;
}

export async function createSchoolBundle(
  api: Api,
  input: { schoolName: string; admin: User; pin: string; office?: string },
  options?: { seedLists?: boolean },
): Promise<Connection> {
  const fetchImpl = f(api);
  const root = await driveCreate(fetchImpl, api.token, {
    name: DATA_FOLDER_NAME,
    mimeType: FOLDER,
    appProperties: { app: APP_MARKER, role: "root" },
  });
  let photosId = "";
  let sheetId = "";
  try {
    const photos = await driveCreate(fetchImpl, api.token, {
      name: PHOTO_FOLDER_NAME,
      mimeType: FOLDER,
      parents: [root.id],
      appProperties: { app: APP_MARKER, role: "photos" },
    });
    photosId = photos.id;
    const sheet = await driveCreate(fetchImpl, api.token, {
      name: SHEET_FILE_NAME,
      mimeType: SPREADSHEET,
      parents: [root.id],
      appProperties: { app: APP_MARKER, role: "sheet" },
    });
    sheetId = sheet.id;
    await sheetsBatchUpdate(fetchImpl, api.token, sheet.id, [
      { updateSheetProperties: { properties: { sheetId: 0, title: SHEET_SETTINGS }, fields: "title" } },
      { addSheet: { properties: { title: SHEET_LOCATIONS } } },
      { addSheet: { properties: { title: SHEET_MENU } } },
      { addSheet: { properties: { title: SHEET_PEOPLE } } },
      { addSheet: { properties: { title: SHEET_RECORDS } } },
      { addSheet: { properties: { title: SHEET_MONTH } } },
      { addSheet: { properties: { title: SHEET_LEGAL } } },
      { addSheet: { properties: { title: SHEET_CHECKS } } },
    ]);
    const settings = defaultSettings({
      schoolName: input.schoolName.trim(),
      adminEmail: input.admin.email.toLowerCase(),
      pinHash: await hashPin(input.pin, sheet.id),
      photoFolderId: photos.id,
      office: (input.office || "").trim().slice(0, 60),
    });
    const people: Person[] = [
      {
        name: input.admin.name,
        email: settings.adminEmail,
        fields: "전체",
        notify: true,
        phone: "",
        coAdmin: false,
        pinHash: "",
      },
    ];
    const seedLists = options?.seedLists !== false;
    const locations = seedLists ? sampleLocations().map((loc) => ({ ...loc, created: loc.created || seoulDay() })) : [];
    const menu = menuRows();
    const legal = seedLists ? sampleLegal() : [];
    const batches: { range: string; values: string[][] }[] = [
      { range: rangeFor(SHEET_SETTINGS, `A1:C${settingsRows(settings).length}`), values: settingsRows(settings) },
      { range: rangeFor(SHEET_LOCATIONS, `A1:${LOC_COL}${locations.length + 1}`), values: [LOC_HEADERS, ...locations.map(locRow)] },
      { range: rangeFor(SHEET_MENU, `A1:D${menu.length + 1}`), values: [MENU_HEADERS, ...menu.map(menuRow)] },
      { range: rangeFor(SHEET_PEOPLE, "A1:H2"), values: [PEOPLE_HEADERS, ...people.map(personRow)] },
      { range: rangeFor(SHEET_RECORDS, `A1:${RECORD_COL}1`), values: [RECORD_HEADERS] },
      { range: rangeFor(SHEET_MONTH, "A1:I1"), values: [MONTH_HEADERS] },
      { range: rangeFor(SHEET_LEGAL, `A1:H${legal.length + 1}`), values: [LEGAL_HEADERS, ...legal.map(legalRow)] },
      { range: rangeFor(SHEET_CHECKS, `A1:${CHECK_COL}1`), values: [CHECK_HEADERS] },
    ];
    await sheetsValuesBatchUpdate(fetchImpl, api.token, sheet.id, batches);
    return { spreadsheetId: sheet.id, rootFolderId: root.id, photoFolderId: photos.id };
  } catch (error) {
    if (sheetId) await driveTrash(fetchImpl, api.token, sheetId).catch(() => undefined);
    if (photosId) await driveTrash(fetchImpl, api.token, photosId).catch(() => undefined);
    await driveTrash(fetchImpl, api.token, root.id).catch(() => undefined);
    throw error;
  }
}

export async function uploadPhoto(api: Api, photoFolderId: string, bytes: Blob, filename: string, readers: string[] = []) {
  const created = await driveUpload(
    f(api),
    api.token,
    {
      name: filename,
      parents: [photoFolderId],
      mimeType: "image/jpeg",
      appProperties: { app: APP_MARKER, role: "photo" },
    },
    bytes,
  );
  await sharePhotoReaders(api, created.id, readers);
  return { id: created.id, url: publicPhotoUrl(created.id) };
}

/**
 * drive.file can use a folder this app created for the signed-in user, or a folder they picked.
 * Sharing the admin photo folder does not give another teacher's token access to it, so staff keep their own folder.
 */
export async function ensureOwnPhotoFolder(api: Api, preferred?: string) {
  if (preferred && (await canAccess(api, preferred))) return preferred;
  const listed = await driveList(
    f(api),
    api.token,
    "trashed = false and appProperties has { key='role' and value='photos' }",
  );
  const own = listed.files?.find((file) => file.appProperties?.role === "photos");
  if (own) return own.id;
  const created = await driveCreate(f(api), api.token, {
    name: PHOTO_FOLDER_NAME,
    mimeType: FOLDER,
    appProperties: { app: APP_MARKER, role: "photos" },
  });
  return created.id;
}

async function shareOne(api: Api, fileId: string, body: Record<string, unknown>, notify: boolean) {
  await drivePermission(f(api), api.token, fileId, body, notify);
}

export async function shareWithEmails(api: Api, connection: Connection, emails: string[]) {
  const ids = [connection.spreadsheetId, connection.rootFolderId, connection.photoFolderId].filter(Boolean);
  const errors: string[] = [];
  for (const email of emails) {
    for (const id of ids) {
      try {
        await shareOne(api, id, { type: "user", role: "writer", emailAddress: email }, true);
      } catch (error) {
        const message = error instanceof Error ? error.message : "공유 실패";
        errors.push(explainShareFailure(email, error instanceof Error ? error : new Error(message)));
      }
    }
  }
  return errors;
}

export async function shareWithDomain(api: Api, connection: Connection, domain: string) {
  const ids = [connection.spreadsheetId, connection.rootFolderId, connection.photoFolderId].filter(Boolean);
  for (const id of ids) {
    await shareOne(api, id, { type: "domain", role: "writer", domain, allowFileDiscovery: true }, false);
  }
}

export async function ensureChildFolder(api: Api, parentId: string, name: string) {
  const safe = name.replace(/'/g, "").replace(/[\\/]/g, "·").slice(0, 80) || "항목";
  const listed = await driveList(
    f(api),
    api.token,
    `name = '${safe}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  const found = listed.files?.find((file) => file.name === safe);
  if (found) return found.id;
  const created = await driveCreate(f(api), api.token, {
    name: safe,
    mimeType: FOLDER,
    parents: [parentId],
    appProperties: { app: APP_MARKER, role: "subfolder" },
  });
  return created.id;
}

export async function uploadDriveFile(api: Api, folderId: string, bytes: Blob, filename: string, mime: string) {
  const typed = bytes.type === mime ? bytes : new Blob([bytes], { type: mime });
  const created = await driveUpload(
    f(api),
    api.token,
    {
      name: filename,
      parents: [folderId],
      mimeType: mime,
      appProperties: { app: APP_MARKER, role: "file" },
    },
    typed,
  );
  return { id: created.id, url: `https://drive.google.com/file/d/${created.id}/view` };
}

async function findNamedFolder(api: Api, parentId: string, name: string) {
  const listed = await driveList(
    f(api),
    api.token,
    `name = '${name}' and '${parentId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
  );
  return listed.files?.find((file) => file.name === name)?.id || "";
}

export async function lookupReportFolderName(api: Api, parentId: string) {
  if (await findNamedFolder(api, parentId, REPORT_FOLDER_NAME)) return REPORT_FOLDER_NAME;
  if (await findNamedFolder(api, parentId, REPORT_FOLDER_LEGACY)) return REPORT_FOLDER_LEGACY;
  return REPORT_FOLDER_NAME;
}

export async function resolveReportFolder(api: Api, parentId: string) {
  const current = await findNamedFolder(api, parentId, REPORT_FOLDER_NAME);
  if (current) return { id: current, name: REPORT_FOLDER_NAME };
  const legacy = await findNamedFolder(api, parentId, REPORT_FOLDER_LEGACY);
  if (legacy) return { id: legacy, name: REPORT_FOLDER_LEGACY };
  return { id: await ensureChildFolder(api, parentId, REPORT_FOLDER_NAME), name: REPORT_FOLDER_NAME };
}

export async function saveReportPdf(api: Api, rootId: string, bytes: Blob, filename: string) {
  const folder = await resolveReportFolder(api, rootId);
  const file = await uploadDriveFile(api, folder.id, bytes, filename, "application/pdf");
  return { ...file, folderName: folder.name };
}

export async function uploadEvidenceFile(api: Api, rootId: string, itemName: string, bytes: Blob, filename: string, mime: string) {
  const parent = await ensureChildFolder(api, rootId, EVIDENCE_FOLDER_NAME);
  const folderId = await ensureChildFolder(api, parent, itemName);
  const file = await uploadDriveFile(api, folderId, bytes, filename, mime);
  return { ...file, folderUrl: `https://drive.google.com/drive/folders/${folderId}` };
}

export async function trashOldPhotos(api: Api, spreadsheetId: string, years: number) {
  const snapshot = await loadSchool(api, spreadsheetId);
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - years);
  let trashed = 0;
  let failed = 0;
  const next = snapshot.records.map((record) => ({ ...record }));
  for (const record of next) {
    if (new Date(record.at).getTime() >= cutoff.getTime()) continue;
    for (const key of ["beforeId", "afterId"] as const) {
      const id = record[key];
      if (!id) continue;
      try {
        await driveTrash(f(api), api.token, id);
        trashed += 1;
        record[key] = "";
        record[key === "beforeId" ? "beforeUrl" : "afterUrl"] = "";
      } catch {
        failed += 1;
      }
    }
  }
  const changed = next.filter((record, index) => record.beforeId !== snapshot.records[index]?.beforeId || record.afterId !== snapshot.records[index]?.afterId);
  if (changed.length) await saveRecords(api, spreadsheetId, changed);
  return { trashed, failed };
}

export type HandoverResult = {
  connection: Connection;
  records: number;
  photosCopied: number;
  photosLinked: number;
  failed: CopyFailure[];
};

export async function copySchool(
  api: Api,
  oldSpreadsheetId: string,
  admin: User,
  pin: string,
  options?: CopyOptions & { destination?: Connection; onDestination?: (connection: Connection) => void },
): Promise<HandoverResult> {
  const old = await loadSchool(api, oldSpreadsheetId);
  const sourceFile = await driveGet(f(api), api.token, oldSpreadsheetId).catch(() => null);
  const sourceRootId = sourceFile?.parents?.[0] || "";
  const connection = options?.destination ?? (await createSchoolBundle(api, { schoolName: old.settings.schoolName, admin, pin }, { seedLists: false }));
  options?.onDestination?.(connection);
  await saveLocations(api, connection.spreadsheetId, old.locations);
  await savePeople(api, connection.spreadsheetId, [
    {
      name: admin.name,
      email: admin.email.toLowerCase(),
      fields: "전체",
      notify: true,
      phone: "",
      coAdmin: false,
      pinHash: "",
    },
    ...old.people.filter((row) => !personHasEmail(row, admin.email)),
  ]);
  const readers = photoReaderEmails({
    adminEmail: old.settings.adminEmail,
    extraEmails: [admin.email],
    people: old.people,
    uploaderEmail: admin.email,
  });
  const migrated = await copySchoolFiles(
    api,
    { spreadsheetId: oldSpreadsheetId, rootFolderId: sourceRootId, snapshot: old },
    connection,
    { ...options, readers },
  );
  await saveRecords(api, connection.spreadsheetId, migrated.records);
  await saveLegal(api, connection.spreadsheetId, migrated.legal);
  await saveChecklists(api, connection.spreadsheetId, migrated.checklists);
  const settings: Settings = {
    ...old.settings,
    adminEmail: admin.email.toLowerCase(),
    pinHash: await hashPin(pin, connection.spreadsheetId),
    photoFolderId: migrated.photoFolderId || connection.photoFolderId,
    calendarSync: false,
    calendarEventIds: {},
    version: DATA_VERSION,
  };
  await saveSettings(api, connection.spreadsheetId, settings);
  return {
    connection: { ...connection, photoFolderId: settings.photoFolderId },
    records: migrated.records.length,
    photosCopied: migrated.photosCopied,
    photosLinked: migrated.photosLinked,
    failed: migrated.failed,
  };
}

export async function recopySchoolFiles(api: Api, connection: Connection, options?: CopyOptions): Promise<HandoverResult> {
  const current = await loadSchool(api, connection.spreadsheetId);
  const sourceFile = await driveGet(f(api), api.token, connection.spreadsheetId).catch(() => null);
  const readers = photoReaderEmails({
    adminEmail: current.settings.adminEmail,
    people: current.people,
  });
  const migrated = await copySchoolFiles(
    api,
    { spreadsheetId: "", rootFolderId: "", snapshot: current },
    { ...connection, rootFolderId: connection.rootFolderId || sourceFile?.parents?.[0] || "" },
    { ...options, readers },
  );
  await saveRecords(api, connection.spreadsheetId, migrated.records);
  await saveLegal(api, connection.spreadsheetId, migrated.legal);
  await saveChecklists(api, connection.spreadsheetId, migrated.checklists);
  return {
    connection,
    records: migrated.records.length,
    photosCopied: migrated.photosCopied,
    photosLinked: migrated.photosLinked,
    failed: migrated.failed,
  };
}

export async function resolvePhotoFolder(api: Api, spreadsheetId: string) {
  const file = await driveGet(f(api), api.token, spreadsheetId);
  const rootFolderId = file.parents?.[0] ?? "";
  if (!rootFolderId) return { rootFolderId: "", photoFolderId: "" };
  const photos = await driveList(f(api), api.token, photoQuery(rootFolderId));
  return { rootFolderId, photoFolderId: photos.files?.[0]?.id ?? "" };
}

export function blankLocation(partial: Partial<Location> & { place: string }): Location {
  return {
    id: partial.id || nid("L"),
    type: partial.type === "교외" ? "교외" : "교내",
    building: partial.building?.trim() || "",
    floor: partial.floor?.trim() || "",
    place: partial.place.trim(),
    owner: partial.owner?.trim() || "",
    ownerEmail: partial.ownerEmail?.trim().toLowerCase() || "",
    fav: Boolean(partial.fav),
    active: partial.active !== false,
    deputy: partial.deputy?.trim() || "",
    deputyEmail: partial.deputyEmail?.trim().toLowerCase() || "",
    deputyStart: partial.deputyStart || "",
    deputyEnd: partial.deputyEnd || "",
    fields: partial.fields || "",
    cycle: partial.cycle || "월간",
    note: partial.note || "",
    created: partial.created || seoulDay(),
    guideArea: isPlaceGuideId(partial.guideArea || "") ? partial.guideArea || "" : suggestGuideArea(partial.place),
    skipItems: partial.skipItems || "",
  };
}
