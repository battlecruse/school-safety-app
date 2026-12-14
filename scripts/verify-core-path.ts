import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { adminSessionActive, canOpenAdminTab, isSchoolOwner } from "../src/lib/access";
import { hasRemoteUpdate } from "../src/lib/app-version";
import { DEVELOPER_EMAIL, DEVELOPER_NAME, developerContact, shortVersion } from "../src/lib/appInfo";
import { withBase } from "../src/lib/base-path";
import { buildCalendarItems, CALENDAR_DENIED, CALENDAR_EVENTS_SCOPE, CALENDAR_FAIL, calendarErrorText, calendarTemplateUrl, disableCalendarSync, googleCalendarClient, isCalendarAuthError, isCalendarAuthFailure, monthlyRule, nextCheckDate, reconcileCalendar, saveCalendarIds, withCalendarEventIds, type CalendarApi, type CalendarBody } from "../src/lib/calendar";
import { clampCount, hashPin, normCycle, periodOf, placeCycle, placeDialogTitle, seoulStamp } from "../src/lib/format";
import { appendAdminLog, auditCells } from "../src/lib/school-data";
import { createLatestSchedule, legalCalendarDate, legalDateDraft, legalDateVerdict } from "../src/lib/legal-date";
import { runBusyTask } from "../src/lib/busy-guard";
import { faultStatusLog } from "../src/lib/fault-log";
import { diffPlaces, parsePlaceRows } from "../src/lib/places-import";
import { absorbGuideJson, allGuideItems, browseGuideGroups, guideItemById, INSPECTION_GUIDE, suggestGuideArea } from "../src/data/inspectionGuide";
import { addItemPhotos, applicableItems, checklistBoard, keepSubmittedDraft, planChecklistFaults, resumeSubmittedDraft, sameChecklistMonth, spreadFixNote, swipeStep } from "../src/lib/checklist";
import { assignedPlaceIds, bannedPlaceNames, CHECKER_MEMORY_MS, checklistMark, dutyGroups, dutyOwner, faultsForStatusView, methodChipCounts, savedCheckerName, sortFaultQueue } from "../src/lib/duty";
import { checklistCovers, monthBounds, placeInspected } from "../src/lib/inspection-done";
import { chartField, faultFieldName, fieldChartCounts } from "../src/lib/fault-field";
import { FIELDS } from "../src/lib/types";
import { monthSnapshot, reminderText } from "../src/lib/month-result";
import { buildGian, buildMonthResult, findingAction, findingSpot, gianHtml, officerLabel, openBreakdown, photoHeading, placeFixNote, sheetPreviewHtml, suggestPlan, summaryHtml, termLabel } from "../src/lib/result-report";
import { readDemoChecklists, writeDemoChecklists } from "../src/lib/demo-store";
import { mergeLocations } from "../src/lib/place-edit";
import { commitStack, historyRecord, type AppScreen } from "../src/lib/screen-history";
import { chunkHeights, layoutPages, pageBreaks, repeatedHeader, shrinkStep, splitFittedText, splitPassLimit, takeFit } from "../src/lib/pdf";
import { buildReport, nextEvidenceDate } from "../src/lib/report";
import { driveDownload, driveGet, driveList, driveUpdateMedia, driveUpload, explainGoogleError, GoogleApiError, needsDriveConsent, retryDelay, setApiTokenRefresher, setRetryWait, type Fetcher } from "../src/lib/google-rest";
import {
  browserDisconnectPlan,
  calendarAuthSteps,
  clearLoginHint,
  CONNECTION_KEY,
  calendarSyncActive,
  demoUserForQuery,
  DRIVE_FILE_SCOPE,
  LOGIN_HINT_KEY,
  mergeStoredAccess,
  parseStoredAccess,
  readLoginHint,
  retryInteractiveOn401,
  sessionEntryPlan,
  shouldApplyTokenResult,
  SILENT_AUTH_MS,
  tokenRequestPlan,
  TOKEN_STORE_KEY,
  usableStoredAccess,
  withDeadline,
  writeLoginHint,
  EMAIL_SCOPE,
  isSchoolGoogleAccount,
  listingFailureAction,
  LOGIN_SCOPES,
  profileFromUserInfo,
  nextLoginScreen,
  PROFILE_SCOPE,
  requiredScopeStatus,
} from "../src/lib/auth";
import {
  appendRecord,
  checklistTabMissing,
  copySchool,
  createSchoolBundle,
  findSchools,
  loadChecklists,
  loadSchool,
  locationGuideArea,
  sheetOutage,
  rememberStaff,
  saveChecklists,
  saveLegal,
  saveLocations,
  ensureChildFolder,
  saveRecords,
  saveReportPdf,
  recopySchoolFiles,
  shareWithEmails,
  uploadEvidenceFile,
  uploadPhoto,
} from "../src/lib/school-data";
import { applyCopiedChecklists, applyCopiedFiles, grantedRetryId, readHandoverResume, writeHandoverResume } from "../src/lib/photo-copy";
import { blankLocation } from "../src/lib/school-data";
import type { Checklist, Fault, Location } from "../src/lib/types";

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  parents: string[];
  trashed: boolean;
  appProperties: Record<string, string>;
  bytes?: Uint8Array;
};

const files = new Map<string, DriveFile>();
const books = new Map<string, Map<string, string[][]>>();
const permissions: { fileId: string; body: Record<string, unknown> }[] = [];
let seq = 1;

function nextId() {
  seq += 1;
  return `file${seq}`;
}

function bookOf(id: string) {
  const book = books.get(id);
  if (!book) throw new Error(`없는 시트 ${id}`);
  return book;
}

function parseRange(range: string) {
  const decoded = decodeURIComponent(range);
  const matched = decoded.match(/^(?:'([^']+)'|([^!]+))!([A-Z]+)(\d+)?(?::([A-Z]+)(\d+)?)?$/);
  if (!matched) throw new Error(`범위 해석 실패 ${decoded}`);
  return {
    title: matched[1] || matched[2],
    c1: matched[3].charCodeAt(0) - 65,
    r1: matched[4] ? Number(matched[4]) - 1 : 0,
    c2: (matched[5] || matched[3]).charCodeAt(0) - 65,
    r2: matched[6] ? Number(matched[6]) - 1 : null,
  };
}

function writeCells(rows: string[][], r1: number, c1: number, values: string[][]) {
  values.forEach((line, r) => {
    const row = rows[r1 + r] ?? [];
    line.forEach((value, c) => {
      row[c1 + c] = value;
    });
    rows[r1 + r] = row;
  });
}

function usedRows(rows: string[][]) {
  let last = -1;
  rows.forEach((row, index) => {
    if (row.some((cell) => cell)) last = index;
  });
  return rows.slice(0, last + 1).map((row) => row.map((cell) => cell ?? ""));
}

const fetchImpl: Fetcher = async (input, init) => {
  const url = new URL(input);
  if (url.hostname === "drive.google.com") {
    throw new TypeError("Failed to fetch");
  }
  const token = new Headers(init?.headers).get("Authorization");
  if (token !== "Bearer test-token") {
    return json(401, { error: { message: "unauthorized" } });
  }
  const method = init?.method ?? "GET";
  if (url.pathname === "/drive/v3/files" && method === "POST") {
    const body = JSON.parse(String(init?.body)) as DriveFile;
    const file: DriveFile = {
      id: nextId(),
      name: body.name,
      mimeType: body.mimeType,
      parents: body.parents ?? [],
      trashed: false,
      appProperties: body.appProperties ?? {},
    };
    files.set(file.id, file);
    if (body.mimeType === "application/vnd.google-apps.spreadsheet") {
      books.set(file.id, new Map([["Sheet1", []]]));
    }
    return json(200, file);
  }
  if (url.pathname === "/drive/v3/files" && method === "GET") {
    const q = url.searchParams.get("q") ?? "";
    const listed = [...files.values()].filter((file) => matches(file, q));
    return json(200, { files: listed });
  }
  const mediaUpdate = url.pathname.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/);
  if (mediaUpdate && method === "PATCH") {
    const file = files.get(decodeURIComponent(mediaUpdate[1]));
    if (!file) return json(404, { error: { message: "not found" } });
    const blob = init?.body as Blob;
    file.bytes = new TextEncoder().encode(await blob.text());
    return json(200, { id: file.id, name: file.name });
  }
  if (url.pathname === "/upload/drive/v3/files" && method === "POST") {
    const blob = init?.body as Blob;
    const text = await blob.text();
    const marker = text.indexOf("\r\n\r\n");
    const jsonPart = text.slice(marker + 4);
    const body = JSON.parse(jsonPart.slice(0, jsonPart.indexOf("\r\n--"))) as {
      name: string;
      parents: string[];
      mimeType: string;
      appProperties?: Record<string, string>;
    };
    const file: DriveFile = {
      id: nextId(),
      name: body.name,
      mimeType: body.mimeType,
      parents: body.parents ?? [],
      trashed: false,
      appProperties: body.appProperties ?? {},
      bytes: new Uint8Array([1, 2, 3, 4]),
    };
    const jsonBody = text.match(/Content-Type: application\/json\r\n\r\n([\s\S]*?)\r\n--/);
    if (body.mimeType === "application/json" && jsonBody) file.bytes = new TextEncoder().encode(jsonBody[1]);
    else file.bytes = new Uint8Array([1, 2, 3, 4]);
    files.set(file.id, file);
    assert.ok(text.includes("image/jpeg") || text.includes("application/pdf") || text.includes("application/json"));
    assert.ok(blob.size > 20);
    return json(200, { id: file.id, name: file.name });
  }

  const fileMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
  if (fileMatch && method === "GET" && url.searchParams.get("alt") === "media") {
    const file = files.get(decodeURIComponent(fileMatch[1]));
    if (!file || file.appProperties.blockRead === "1" || file.appProperties.blockApi === "1") {
      return json(403, { error: { message: "drive.file cannot read this file" } });
    }
    if (!file.bytes) return json(404, { error: { message: "not found" } });
    return new Response(new Blob([file.bytes]), { status: 200, headers: { "Content-Type": file.mimeType || "application/octet-stream" } });
  }
  if (fileMatch && method === "GET") {
    const file = files.get(decodeURIComponent(fileMatch[1]));
    if (!file || file.trashed) return json(404, { error: { message: "not found" } });
    return json(200, file);
  }
  if (fileMatch && method === "PATCH") {
    const file = files.get(decodeURIComponent(fileMatch[1]));
    if (!file) return json(404, { error: { message: "not found" } });
    const body = JSON.parse(String(init?.body)) as { trashed?: boolean };
    file.trashed = Boolean(body.trashed);
    return json(200, file);
  }
  const copyMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)\/copy$/);
  if (copyMatch && method === "POST") {
    const source = files.get(decodeURIComponent(copyMatch[1]));
    if (!source || source.trashed) return json(404, { error: { message: "not found" } });
    if (source.appProperties.blockCopy === "1" || source.appProperties.blockRead === "1") {
      return json(403, { error: { message: "drive.file cannot copy another owner's photo" } });
    }
    const body = JSON.parse(String(init?.body)) as { name?: string; parents?: string[]; appProperties?: Record<string, string> };
    const copied: DriveFile = {
      id: nextId(),
      name: body.name || source.name,
      mimeType: source.mimeType,
      parents: body.parents ?? [],
      trashed: false,
      appProperties: body.appProperties ?? {},
      bytes: source.bytes,
    };
    files.set(copied.id, copied);
    return json(200, { id: copied.id, name: copied.name, mimeType: copied.mimeType });
  }
  const permMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)\/permissions$/);
  if (permMatch && method === "POST") {
    permissions.push({ fileId: decodeURIComponent(permMatch[1]), body: JSON.parse(String(init?.body)) });
    return json(200, { id: "perm" });
  }

  const batch = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+):batchUpdate$/);
  if (batch && method === "POST") {
    const id = decodeURIComponent(batch[1]);
    const body = JSON.parse(String(init?.body)) as { requests: Record<string, { properties?: { title?: string } }>[] };
    const grid = bookOf(id);
    for (const request of body.requests) {
      if (request.updateSheetProperties?.properties?.title) {
        const title = request.updateSheetProperties.properties.title;
        grid.set(title, grid.get("Sheet1") ?? []);
        grid.delete("Sheet1");
      }
      if (request.addSheet) {
        const title = (request.addSheet as { properties: { title: string } }).properties.title;
        grid.set(title, []);
      }
    }
    return json(200, {});
  }
  const valuesBatch = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+)\/values:batchUpdate$/);
  if (valuesBatch) {
    const id = decodeURIComponent(valuesBatch[1]);
    const body = JSON.parse(String(init?.body)) as { data: { range: string; values: string[][] }[] };
    for (const item of body.data) {
      const range = parseRange(item.range);
      const rows = bookOf(id).get(range.title);
      if (!rows) return json(400, { error: { message: `없는 탭 ${range.title}` } });
      writeCells(rows, range.r1, range.c1, item.values);
    }
    return json(200, {});
  }
  const batchGet = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+)\/values:batchGet$/);
  if (batchGet) {
    const id = decodeURIComponent(batchGet[1]);
    const ranges = url.searchParams.getAll("ranges");
    return json(200, {
      valueRanges: ranges.map((rangeText) => {
        const range = parseRange(rangeText);
        return { range: rangeText, values: usedRows(bookOf(id).get(range.title) ?? []) };
      }),
    });
  }
  const valueWrite = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+)\/values\/([^:]+)$/);
  if (valueWrite && method === "PUT") {
    const id = decodeURIComponent(valueWrite[1]);
    const range = parseRange(valueWrite[2]);
    const body = JSON.parse(String(init?.body)) as { values: string[][] };
    const rows = bookOf(id).get(range.title);
    if (!rows) return json(400, { error: { message: "없는 탭" } });
    writeCells(rows, range.r1, range.c1, body.values);
    return json(200, {});
  }
  const valueAppend = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+)\/values\/([^:]+):append$/);
  if (valueAppend) {
    const id = decodeURIComponent(valueAppend[1]);
    const range = parseRange(valueAppend[2]);
    const body = JSON.parse(String(init?.body)) as { values: string[][] };
    const rows = bookOf(id).get(range.title);
    if (!rows) return json(400, { error: { message: "없는 탭" } });
    const start = Math.max(usedRows(rows).length, 1);
    writeCells(rows, start, 0, body.values);
    return json(200, {});
  }
  const valueClear = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+)\/values\/([^:]+):clear$/);
  if (valueClear) {
    const id = decodeURIComponent(valueClear[1]);
    const range = parseRange(valueClear[2]);
    const rows = bookOf(id).get(range.title);
    if (!rows) return json(400, { error: { message: "없는 탭" } });
    for (let r = range.r1; r < rows.length; r += 1) {
      for (let c = range.c1; c <= range.c2; c += 1) rows[r][c] = "";
    }
    return json(200, {});
  }
  const meta = url.pathname.match(/^\/v4\/spreadsheets\/([^/]+)$/);
  if (meta && method === "GET") {
    const id = decodeURIComponent(meta[1]);
    const sheets = [...bookOf(id).keys()].map((title, index) => ({ properties: { sheetId: index + 1, title } }));
    return json(200, { sheets });
  }
  return json(404, { error: { message: `가짜 구글 API에 없는 주소 ${method} ${url.pathname}` } });
};

function matches(file: DriveFile, q: string) {
  if (file.trashed) return false;
  if (q.includes("value='sheet'")) return file.appProperties.role === "sheet";
  if (q.includes("value='photos'")) {
    const parent = q.match(/'([^']+)' in parents/)?.[1];
    if (file.appProperties.role !== "photos" || file.name !== "안전점검사진") return false;
    if (parent && !file.parents.includes(parent)) return false;
    return true;
  }
  if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
    const name = q.match(/name = '([^']+)'/)?.[1];
    const parent = q.match(/'([^']+)' in parents/)?.[1];
    if (file.mimeType !== "application/vnd.google-apps.folder") return false;
    if (name && file.name !== name) return false;
    if (parent && !file.parents.includes(parent)) return false;
    return true;
  }
  const parent = q.match(/'([^']+)' in parents/)?.[1];
  const name = q.match(/name = '([^']+)'/)?.[1];
  const sourceId = q.match(/key='sourceId' and value='([^']*)'/)?.[1];
  if (!parent && !name && sourceId === undefined) return false;
  if (parent && !file.parents.includes(parent)) return false;
  if (name && file.name !== name) return false;
  if (sourceId !== undefined && file.appProperties.sourceId !== sourceId) return false;
  return true;
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("공개 파일 경로는 비어 있는 base path를 그대로 두고 값이 있으면 붙인다", () => {
  const previous = process.env.NEXT_PUBLIC_BASE_PATH;
  delete process.env.NEXT_PUBLIC_BASE_PATH;
  assert.equal(withBase("/config.js"), "/config.js");
  assert.equal(withBase("/"), "/");
  process.env.NEXT_PUBLIC_BASE_PATH = "/school-safety-app";
  assert.equal(withBase("/fonts/noto-sans-kr-400.woff2"), "/school-safety-app/fonts/noto-sans-kr-400.woff2");
  assert.equal(withBase("/sw.js"), "/school-safety-app/sw.js");
  assert.equal(withBase("/"), "/school-safety-app/");
  if (previous === undefined) delete process.env.NEXT_PUBLIC_BASE_PATH;
  else process.env.NEXT_PUBLIC_BASE_PATH = previous;
});

test("드라이브에 폴더와 시트를 만들고 기록을 쓰고 다시 읽는다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "현덕초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "2468",
  });
  const root = files.get(connection.rootFolderId);
  const photos = files.get(connection.photoFolderId);
  const sheet = files.get(connection.spreadsheetId);
  assert.equal(root?.name, "학교안전점검_데이터");
  assert.equal(root?.mimeType, "application/vnd.google-apps.folder");
  assert.equal(photos?.parents[0], connection.rootFolderId);
  assert.equal(sheet?.mimeType, "application/vnd.google-apps.spreadsheet");
  assert.equal(sheet?.parents[0], connection.rootFolderId);

  const loaded = await loadSchool(api, connection.spreadsheetId);
  assert.equal(loaded.settings.schoolName, "현덕초등학교");
  assert.equal(loaded.settings.adminEmail, "safety.admin@gmail.com");
  assert.equal(loaded.settings.pinHash, await hashPin("2468", connection.spreadsheetId));
  assert.ok(loaded.locations.some((loc) => loc.place === "교무실"));
  assert.ok(loaded.menu.length > 50);
  assert.equal(loaded.people[0]?.name, "김민지");

  const place = blankLocation({ id: "L100", place: "1층 현관", building: "본관", owner: "김민지", ownerEmail: "safety.admin@gmail.com" });
  await saveLocations(api, connection.spreadsheetId, [place]);
  const uploaded = await uploadPhoto(api, connection.photoFolderId, new Blob([new Uint8Array(32)], { type: "image/jpeg" }), "현관.jpg");
  assert.equal(files.get(uploaded.id)?.parents[0], connection.photoFolderId);
  assert.ok(permissions.some((item) => item.fileId === uploaded.id && item.body.type === "anyone"));

  const record: Fault = {
    id: "r1",
    at: "2026-12-04T08:05:00.000Z",
    checker: "김민지",
    locType: "교내",
    location: "본관 1층 현관",
    field: "전체",
    item: "이상 없음",
    etc: "",
    memo: "이상 없음",
    status: "양호",
    due: "",
    owner: "김민지",
    ownerEmail: "safety.admin@gmail.com",
    beforeId: uploaded.id,
    beforeUrl: uploaded.url,
    afterId: "missing-photo",
    afterUrl: "https://example.test/old.jpg",
    doneAt: "",
    doneNote: "",
    fixNote: "",
    locId: place.id,
    urgent: false,
    method: "",
    test: false,
  };
  await appendRecord(api, connection.spreadsheetId, record);
  const again = await loadSchool(api, connection.spreadsheetId);
  assert.ok(again.locations.some((loc) => loc.place === "1층 현관"));
  assert.ok(again.locations.some((loc) => loc.place === "교무실"));
  assert.equal(again.records[0]?.memo, "이상 없음");
  assert.equal(again.records[0]?.beforeId, uploaded.id);
  assert.equal(again.records[0]?.afterId, "missing-photo");

  const found = await findSchools(api);
  assert.equal(found.length, 1);
  assert.equal(found[0]?.schoolName, "현덕초등학교");

  const shareErrors = await shareWithEmails(api, connection, ["park@happy.school.kr"]);
  assert.equal(shareErrors.length, 0);
  const sharedFiles = new Set(
    permissions.filter((item) => item.body.emailAddress === "park@happy.school.kr").map((item) => item.fileId),
  );
  assert.equal(sharedFiles.size, 3);

  const handover = await copySchool(api, connection.spreadsheetId, { email: "kim@happy.school.kr", name: "김민지" }, "1357");
  assert.equal(handover.records, 1);
  assert.equal(handover.photosCopied, 1);
  assert.equal(handover.photosLinked, 1);
  assert.notEqual(handover.connection.spreadsheetId, connection.spreadsheetId);
  const copied = await loadSchool(api, handover.connection.spreadsheetId);
  assert.equal(copied.settings.adminEmail, "kim@happy.school.kr");
  assert.equal(copied.settings.pinHash, await hashPin("1357", handover.connection.spreadsheetId));
  assert.ok(copied.locations.some((loc) => loc.place === "1층 현관"));
  assert.ok(copied.locations.some((loc) => loc.place === "교무실"));
  assert.equal(copied.records[0]?.memo, "이상 없음");
  assert.ok(copied.records[0]?.beforeId);
  assert.equal(copied.records[0]?.afterUrl, "https://example.test/old.jpg");

  const pdf = new Blob([new TextEncoder().encode("%PDF-1.4 demo")], { type: "application/pdf" });
  const saved = await saveReportPdf(api, connection.rootFolderId, pdf, "2026학년도_현덕초등학교_안전점검보고서_2026-12.pdf");
  assert.equal(saved.folderName, "안전점검보고서PDF");
  const reportFolder = [...files.values()].find((file) => file.name === "안전점검보고서PDF" && !file.trashed);
  assert.equal(reportFolder?.parents[0], connection.rootFolderId);
  assert.equal(files.get(saved.id)?.parents[0], reportFolder?.id);
  assert.equal(files.get(saved.id)?.mimeType, "application/pdf");
  await saveReportPdf(api, connection.rootFolderId, pdf, "다시.pdf");
  assert.equal([...files.values()].filter((file) => file.name === "안전점검보고서PDF" && !file.trashed).length, 1);

  const evidence = await uploadEvidenceFile(api, connection.rootFolderId, "소방시설 작동점검", pdf, "2026-12-04_점검.pdf", "application/pdf");
  const evidenceRoot = [...files.values()].find((file) => file.name === "증빙서류" && file.parents[0] === connection.rootFolderId);
  const evidenceItem = [...files.values()].find((file) => file.name === "소방시설 작동점검" && file.parents[0] === evidenceRoot?.id);
  assert.ok(evidenceRoot);
  assert.equal(files.get(evidence.id)?.parents[0], evidenceItem?.id);
  assert.equal(evidence.folderUrl, `https://drive.google.com/drive/folders/${evidenceItem?.id}`);
  await uploadEvidenceFile(api, connection.rootFolderId, "소방시설 작동점검", pdf, "2026-12-05_점검.pdf", "application/pdf");
  assert.equal([...files.values()].filter((file) => file.name === "증빙서류" && !file.trashed).length, 1);
});

test("넘겨받기는 사진·증빙·보고서를 복사하고, 실패는 예전 링크를 남기며, 다시 실행해도 중복되지 않는다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "복사초등학교",
    admin: { email: "old@school.kr", name: "이전" },
    pin: "1111",
  });
  const photo = await uploadPhoto(api, connection.photoFolderId, new Blob([new Uint8Array(32)], { type: "image/jpeg" }), "교무실-전.jpg");
  const blocked = await uploadPhoto(api, connection.photoFolderId, new Blob([new Uint8Array(32)], { type: "image/jpeg" }), "보건실-후.jpg");
  const sharedOnly = await uploadPhoto(api, connection.photoFolderId, new Blob([new Uint8Array(32)], { type: "image/jpeg" }), "급식실-전.jpg");
  const urlOnly = await uploadPhoto(api, connection.photoFolderId, new Blob([new Uint8Array(32)], { type: "image/jpeg" }), "운동장-전.jpg");
  const blockedFile = files.get(blocked.id);
  const sharedFile = files.get(sharedOnly.id);
  if (!blockedFile || !sharedFile) throw new Error("사진이 없습니다");
  blockedFile.appProperties.blockRead = "1";
  sharedFile.appProperties.blockCopy = "1";
  sharedFile.appProperties.blockApi = "1";
  const pdf = new Blob([new TextEncoder().encode("%PDF-1.4 copy")], { type: "application/pdf" });
  const legacyFolder = await ensureChildFolder(api, connection.rootFolderId, "안전점검보고서PDF_그록");
  const report = await saveReportPdf(api, connection.rootFolderId, pdf, "2026학년도_복사초등학교_안전점검보고서_연간.pdf");
  assert.equal(files.get(report.id)?.parents[0], legacyFolder);
  assert.equal(report.folderName, "안전점검보고서PDF_그록");
  const evidence = await uploadEvidenceFile(api, connection.rootFolderId, "소방시설 작동점검", pdf, "2026-12-04_점검.pdf", "application/pdf");
  const sourcePhoto = JSON.stringify(files.get(photo.id));
  const loaded = await loadSchool(api, connection.spreadsheetId);
  await saveLegal(
    api,
    connection.spreadsheetId,
    loaded.legal.map((item) => (item.name === "소방시설 작동점검" ? { ...item, evidence: evidence.folderUrl } : item)),
  );
  const record = (id: string, beforeId: string, beforeUrl: string, afterId = "", afterUrl = ""): Fault => ({
    ...sampleFault(id),
    beforeId,
    beforeUrl,
    afterId,
    afterUrl,
    location: "본관 1층 교무실",
  });
  await saveRecords(api, connection.spreadsheetId, [
    record("copy-1", photo.id, photo.url, blocked.id, "https://drive.google.com/thumbnail?id=blocked&sz=w1280"),
    record("copy-2", sharedOnly.id, sharedOnly.url),
    record("copy-3", "", urlOnly.url),
  ]);
  await assert.rejects(() => fetchImpl("https://drive.google.com/uc?export=download&id=blocked"), TypeError);
  await assert.rejects(() => fetchImpl("https://drive.google.com/thumbnail?id=blocked&sz=w1280"), (error: unknown) => {
    assert.ok(error instanceof TypeError);
    assert.match(error.message, /Failed to fetch/);
    return true;
  });
  const progress: string[] = [];
  const handover = await copySchool(api, connection.spreadsheetId, { email: "new@school.kr", name: "새관리" }, "2468", {
    onProgress: (text) => progress.push(text),
  });
  assert.equal(handover.photosCopied, 4);
  assert.equal(handover.photosLinked, 2);
  assert.equal(handover.failed.length, 2);
  assert.equal(handover.failed[0]?.name, "본관 1층 교무실-후.jpg");
  assert.ok(progress.some((text) => text === "사진 복사 중 1/6"));
  assert.equal(progress.at(-1), "사진 복사 중 6/6");
  const copied = await loadSchool(api, handover.connection.spreadsheetId);
  const first = copied.records.find((row) => row.id === "copy-1");
  const second = copied.records.find((row) => row.id === "copy-2");
  const third = copied.records.find((row) => row.id === "copy-3");
  assert.ok(first?.beforeId && first.beforeId !== photo.id);
  assert.equal(first?.afterId, blocked.id);
  assert.equal(first?.afterUrl, "https://drive.google.com/thumbnail?id=blocked&sz=w1280");
  assert.equal(second?.beforeId, sharedOnly.id);
  assert.equal(second?.beforeUrl, sharedOnly.url);
  assert.ok(third?.beforeId && third.beforeId !== urlOnly.id);
  assert.notEqual(third?.beforeUrl, urlOnly.url);
  assert.equal(files.get(third?.beforeId)?.appProperties.sourceId, urlOnly.id);
  assert.equal(files.get(photo.id)?.trashed, false);
  assert.equal(JSON.stringify(files.get(photo.id)), sourcePhoto);
  assert.equal(files.get(first.beforeId)?.parents[0], handover.connection.photoFolderId);
  assert.equal(files.get(first.beforeId)?.appProperties.sourceId, photo.id);
  const evidenceCopy = [...files.values()].find((file) => file.appProperties.sourceId === evidence.id && !file.trashed);
  assert.ok(evidenceCopy);
  assert.notEqual(evidenceCopy?.parents[0], files.get(evidence.id)?.parents[0]);
  const legal = copied.legal.find((item) => item.name === "소방시설 작동점검");
  assert.ok(legal?.evidence.startsWith("https://drive.google.com/drive/folders/"));
  assert.notEqual(legal?.evidence, evidence.folderUrl);
  const rewrittenEvidence = legal?.evidence || "";
  const reportCopy = [...files.values()].find((file) => file.appProperties.sourceId === report.id && !file.trashed);
  assert.equal(reportCopy?.name, "2026학년도_복사초등학교_안전점검보고서_연간.pdf");
  assert.equal([...files.values()].filter((file) => file.appProperties.sourceId === photo.id && !file.trashed).length, 1);

  const again = await recopySchoolFiles(api, handover.connection);
  assert.equal(again.failed.length, 2);
  assert.ok(again.photosCopied >= 2);
  assert.equal([...files.values()].filter((file) => file.appProperties.sourceId === photo.id && !file.trashed).length, 1);
  assert.equal(files.get(blocked.id)?.trashed, false);

  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
  writeHandoverResume(storage, {
    sourceId: connection.spreadsheetId,
    email: "New@School.kr",
    connection: handover.connection,
    progress: "사진 복사 중 3/6",
  });
  const remembered = readHandoverResume(storage, connection.spreadsheetId, "new@school.kr");
  assert.equal(remembered?.connection.spreadsheetId, handover.connection.spreadsheetId);
  assert.equal(remembered?.progress, "사진 복사 중 3/6");
  assert.equal(readHandoverResume(storage, connection.spreadsheetId, "other@school.kr"), null);
  assert.equal(readHandoverResume(storage, "other-sheet", "new@school.kr"), null);
  const sheetsBefore = [...files.values()].filter((file) => file.mimeType === "application/vnd.google-apps.spreadsheet" && !file.trashed).length;
  let pickerAsks = 0;
  const resumed = await copySchool(api, connection.spreadsheetId, { email: "new@school.kr", name: "새관리" }, "2468", {
    destination: remembered?.connection,
    requestFolderAccess: async () => {
      pickerAsks += 1;
      delete blockedFile.appProperties.blockRead;
      delete sharedFile.appProperties.blockCopy;
      delete sharedFile.appProperties.blockApi;
      return ["old-photo-folder"];
    },
  });
  const sheetsAfter = [...files.values()].filter((file) => file.mimeType === "application/vnd.google-apps.spreadsheet" && !file.trashed).length;
  assert.equal(sheetsBefore, sheetsAfter);
  assert.equal(pickerAsks, 1);
  assert.equal(resumed.failed.length, 0);
  assert.equal([...files.values()].filter((file) => file.appProperties.sourceId === blocked.id && !file.trashed).length, 1);
  assert.equal([...files.values()].filter((file) => file.appProperties.sourceId === sharedOnly.id && !file.trashed).length, 1);
  assert.equal(files.get(blocked.id)?.trashed, false);
  assert.equal(files.get(sharedOnly.id)?.trashed, false);
  const afterResume = await loadSchool(api, handover.connection.spreadsheetId);
  const rewritten = afterResume.records.find((row) => row.id === "copy-1");
  const sharedRewritten = afterResume.records.find((row) => row.id === "copy-2");
  assert.ok(rewritten?.afterId && rewritten.afterId !== blocked.id);
  assert.ok(sharedRewritten?.beforeId && sharedRewritten.beforeId !== sharedOnly.id);
  assert.equal(afterResume.legal.find((item) => item.name === "소방시설 작동점검")?.evidence, rewrittenEvidence);
  const urlOnlyRecord = {
    ...sampleFault("url-only"),
    beforeId: "",
    beforeUrl: "https://drive.google.com/thumbnail?id=src-photo&sz=w1280",
  };
  const relinked = applyCopiedFiles(
    [urlOnlyRecord],
    [],
    {
      sourceSpreadsheetId: "s",
      sourceRootId: "r",
      copied: { "src-photo": { id: "copy-photo", url: "https://drive.google.com/thumbnail?id=copy-photo&sz=w1280", name: "a.jpg" } },
    },
    new Map(),
  );
  assert.equal(grantedRetryId({ sourceId: "old", name: "a.jpg" }, [{ id: "new", name: "a.jpg" }]), "new");
  assert.equal(grantedRetryId({ sourceId: "old", name: "a.jpg" }, [{ id: "old", name: "other.jpg" }]), "old");
  assert.equal(grantedRetryId({ sourceId: "old", name: "a.jpg" }, []), "");
  assert.equal(grantedRetryId({ sourceId: "missing", name: "본관 1층 교무실-전.jpg" }, [{ id: "shot", name: "본관 1층 교무실-2026-12-07-1.jpg" }]), "shot");
  const taken = new Set<string>();
  const before = grantedRetryId({ sourceId: "x", name: "과학실-전.jpg" }, [{ id: "p1", name: "과학실-2026-12-01-1.jpg" }, { id: "p2", name: "과학실-2026-12-02-1.jpg" }], taken);
  taken.add(before);
  const after = grantedRetryId({ sourceId: "y", name: "과학실-후.jpg" }, [{ id: "p1", name: "과학실-2026-12-01-1.jpg" }, { id: "p2", name: "과학실-2026-12-02-1.jpg" }], taken);
  assert.equal(before, "p1");
  assert.equal(after, "p2");
  assert.equal(relinked.records[0]?.beforeId, "copy-photo");
  assert.equal(relinked.records[0]?.beforeUrl, "https://drive.google.com/thumbnail?id=copy-photo&sz=w1280");
});

function sampleFault(id: string, status: Fault["status"] = "접수"): Fault {
  return {
    id,
    at: "2026-12-04T08:05:00.000Z",
    checker: "김민지",
    locType: "교내",
    location: "교무실",
    field: "전체",
    item: "전등",
    etc: "",
    memo: id,
    status,
    due: "",
    owner: "김민지",
    ownerEmail: "safety.admin@gmail.com",
    beforeId: "",
    beforeUrl: "",
    afterId: "",
    afterUrl: "",
    doneAt: "",
    doneNote: "",
    fixNote: "",
    locId: "L001",
    urgent: false,
    method: "",
    test: false,
  };
}

test("이미 있는 점검 기록은 지우지 않고 해당 행만 고친다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "함께초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "2468",
  });
  await appendRecord(api, connection.spreadsheetId, sampleFault("keep-me"));
  await saveRecords(api, connection.spreadsheetId, [sampleFault("new-one")]);
  const both = await loadSchool(api, connection.spreadsheetId);
  assert.ok(both.records.some((row) => row.id === "keep-me"));
  assert.ok(both.records.some((row) => row.id === "new-one"));
  await saveRecords(api, connection.spreadsheetId, [sampleFault("keep-me", "수리중")]);
  const updated = await loadSchool(api, connection.spreadsheetId);
  assert.equal(updated.records.find((row) => row.id === "keep-me")?.status, "수리중");
  assert.equal(updated.records.find((row) => row.id === "new-one")?.status, "접수");
});

test("시트가 바쁘거나 로그인이 끊기면 잠깐 기다렸다가 다시 요청한다", async () => {
  setRetryWait(async () => undefined);
  const first = retryDelay(0);
  assert.ok(first >= 100 && first <= 300);
  let calls = 0;
  const busy: Fetcher = async () => {
    calls += 1;
    if (calls < 3) return json(429, { error: { message: "rate" } });
    return json(200, { id: "ok", name: "n", parents: [], mimeType: "text/plain" });
  };
  assert.equal((await driveGet(busy, "first", "abc")).id, "ok");
  assert.equal(calls, 3);

  calls = 0;
  const down: Fetcher = async () => {
    calls += 1;
    return json(503, { error: { message: "down" } });
  };
  await assert.rejects(() => driveGet(down, "first", "abc"));
  assert.equal(calls, 5);

  calls = 0;
  let refreshed = 0;
  setApiTokenRefresher(async () => {
    refreshed += 1;
    return "second";
  });
  try {
    const expired: Fetcher = async (_url, init) => {
      calls += 1;
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer second") return json(200, { id: "fresh", name: "n", parents: [], mimeType: "text/plain" });
      return json(401, { error: { message: "expired" } });
    };
    assert.equal((await driveGet(expired, "first", "abc")).id, "fresh");
    assert.equal(refreshed, 1);
    assert.equal(calls, 2);

    calls = 0;
    refreshed = 0;
    const stuck: Fetcher = async () => json(401, { error: { message: "expired" } });
    const counting: Fetcher = async (url, init) => {
      calls += 1;
      return stuck(url, init);
    };
    await assert.rejects(() => driveGet(counting, "first", "abc"));
    assert.equal(refreshed, 1);
    assert.equal(calls, 2);
  } finally {
    setApiTokenRefresher(null);
  }

  calls = 0;
  const downloadBusy: Fetcher = async () => {
    calls += 1;
    if (calls < 3) return json(503, { error: { message: "down" } });
    return new Response(new Blob(["jpeg-bytes"]), { status: 200, headers: { "Content-Type": "image/jpeg" } });
  };
  assert.equal(await (await driveDownload(downloadBusy, "tok", "abc")).text(), "jpeg-bytes");
  assert.equal(calls, 3);

  calls = 0;
  const uploadBusy: Fetcher = async () => {
    calls += 1;
    if (calls < 3) return json(429, { error: { message: "rate" } });
    return json(200, { id: "uploaded", name: "a.jpg" });
  };
  assert.equal(
    (await driveUpload(uploadBusy, "tok", { name: "a.jpg", parents: ["p"], mimeType: "image/jpeg" }, new Blob(["x"], { type: "image/jpeg" }))).id,
    "uploaded",
  );
  assert.equal(calls, 3);

  calls = 0;
  const patchBusy: Fetcher = async () => {
    calls += 1;
    if (calls < 3) return json(500, { error: { message: "oops" } });
    return json(200, { id: "map", name: "사진복사기록.json" });
  };
  assert.equal((await driveUpdateMedia(patchBusy, "tok", "map", new Blob(["{}"], { type: "application/json" }))).id, "map");
  assert.equal(calls, 3);

  calls = 0;
  const downloadDown: Fetcher = async () => {
    calls += 1;
    return json(429, { error: { message: "rate" } });
  };
  await assert.rejects(() => driveDownload(downloadDown, "tok", "abc"));
  assert.equal(calls, 5);
});

test("초대받은 선생님은 관리자가 아니고, 새 버전만 업데이트로 알린다", async () => {
  assert.equal(isSchoolOwner("lee@happy.school.kr", "safety.admin@gmail.com"), false);
  assert.equal(isSchoolOwner("Safety.Admin@gmail.com", "safety.admin@gmail.com"), true);
  assert.equal(isSchoolOwner("", ""), false);
  assert.equal(canOpenAdminTab(false), false);
  assert.equal(canOpenAdminTab(true), true);
  assert.equal(hasRemoteUpdate("abc", "abc"), false);
  assert.equal(hasRemoteUpdate("abc", "def"), true);
  assert.equal(hasRemoteUpdate("abc", ""), false);
  assert.equal(DEVELOPER_NAME, "");
  assert.equal(developerContact(), DEVELOPER_EMAIL);
  assert.equal(developerContact("홍길동", DEVELOPER_EMAIL), `홍길동 · ${DEVELOPER_EMAIL}`);
  assert.equal(shortVersion("0f2c8b75c8fbe549d1a7f445a6a2aa7b9cfe1610"), "0f2c8b7");
  assert.equal(shortVersion("dev"), "dev");
  const worker = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(worker, /SKIP_WAITING/);
  assert.doesNotMatch(worker, /then\(\(\) => self\.skipWaiting\(\)\)/);
  assert.match(worker, /version\.json/);

  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "참여초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "2468",
  });
  const joined = await rememberStaff(api, connection.spreadsheetId, {
    name: "이하은",
    email: "lee@happy.school.kr",
    fields: "",
    notify: true,
    phone: "",
    coAdmin: true,
    pinHash: "should-not-stick",
  });
  const teacher = joined.find((person) => person.email === "lee@happy.school.kr");
  assert.equal(teacher?.coAdmin, false);
  assert.equal(teacher?.pinHash, "");
  const again = await rememberStaff(api, connection.spreadsheetId, {
    name: "김민지",
    email: "safety.admin@gmail.com",
    fields: "",
    notify: true,
    phone: "",
    coAdmin: false,
    pinHash: "",
  });
  assert.equal(again.find((person) => person.email === "safety.admin@gmail.com")?.name, "김민지");
});

test("월간 보고서 문구와 증빙 다음 예정일을 계산한다", () => {
  const loc: Location = {
    id: "L1",
    type: "교내",
    building: "본관",
    floor: "1층",
    place: "현관",
    owner: "김민지",
    ownerEmail: "",
    fav: false,
    active: true,
    deputy: "",
    deputyEmail: "",
    deputyStart: "",
    deputyEnd: "",
    fields: "전기",
    cycle: "월간",
    note: "",
    created: "",
    guideArea: "",
  };
  const ok: Fault = {
    id: "a",
    at: "2026-12-04T01:00:00.000Z",
    checker: "김민지",
    locType: "교내",
    location: "본관 1층 현관",
    field: "전체",
    item: "이상 없음",
    etc: "",
    memo: "",
    status: "양호",
    due: "",
    owner: "김민지",
    ownerEmail: "",
    beforeId: "",
    beforeUrl: "",
    afterId: "",
    afterUrl: "",
    doneAt: "",
    doneNote: "",
    fixNote: "",
    locId: "L1",
    urgent: false,
    method: "",
    test: false,
  };
  const bad: Fault = { ...ok, id: "b", status: "수리중", field: "전기", item: "콘센트 파손", urgent: true };
  const hidden: Fault = { ...ok, id: "c", test: true, status: "접수" };
  const built = buildReport({
    school: "현덕초등학교",
    yearMode: "school",
    locations: [loc],
    records: [ok, bad, hidden],
    checklists: [{ locId: "L1", ym: "2026-12", status: "제출" }],
    kind: "month",
    ym: "2026-12",
    today: "2026-12-04",
    author: "safety.admin@gmail.com",
  });
  assert.match(built.html, /2026학년도 현덕초등학교 시설 안전점검 보고서/);
  assert.match(built.html, /등록 장소/);
  assert.match(built.html, /기록 있는 곳/);
  assert.match(built.html, /양호 기록/);
  assert.match(built.html, /고장 기록/);
  assert.match(built.html, /완료 고장/);
  assert.match(built.html, /미처리 고장/);
  assert.match(built.html, /체크리스트를 제출한 장소입니다/);
  assert.match(built.html, /고장 신고만으로는 완료가 되지 않습니다/);
  assert.match(built.html, /양호·고장 건수는 점검 기록 기준입니다/);
  assert.match(built.html, /data-pdf-keep="1">이상 발견 · 조치 내역/);
  assert.match(built.html, /break-after:avoid/);
  assert.match(built.html, /page-break-after:avoid/);
  assert.match(built.html, /<b>1<\/b><span>기록 있는 곳<\/span>/);
  assert.match(built.html, /class="sign" data-pdf-block/);
  assert.match(built.html, /data-pdf-block="head" data-pdf-table="faults"/);
  assert.match(built.html, /data-pdf-block data-pdf-table="places"/);
  assert.equal(built.html.includes("현재 미조치"), false);
  assert.match(built.html, /담당자별 점검 현황/);
  assert.match(built.html, /2026년 12월 \(2026-12-01 ~ 2026-12-31\)/);
  assert.match(built.html, /장소별 점검 현황/);
  assert.match(built.html, /이상발견 1/);
  assert.match(built.html, /조치중/);
  assert.match(built.html, /콘센트 파손 \(긴급\)/);
  assert.equal(built.html.includes(">접수<"), false);
  assert.equal(built.filename, "2026학년도_현덕초등학교_안전점검보고서_2026-12.pdf");
  const bare = buildReport({
    school: "현덕초등학교",
    yearMode: "school",
    locations: [loc],
    records: [ok, bad, hidden],
    kind: "month",
    ym: "2026-12",
    today: "2026-12-04",
  });
  assert.match(bare.html, /<b>0<\/b><span>기록 있는 곳<\/span>/);
  assert.match(bare.html, /기록 없음/);
  assert.match(bare.html, /콘센트 파손 \(긴급\)/);
  const year = buildReport({
    school: "현덕초등학교",
    yearMode: "school",
    locations: [loc],
    records: [ok],
    kind: "year",
    ym: "2026-12",
    today: "2026-12-04",
  });
  assert.match(year.html, /월별 점검 현황/);
  assert.match(year.filename, /연간\.pdf$/);
  assert.equal(nextEvidenceDate("2026-01-31", 1), "2026-02-28");
  assert.equal(nextEvidenceDate("2026-12-04", 12), "2027-12-04");
  assert.equal(nextEvidenceDate("2026-12-04", 0), "");
});

test("드라이브 범위가 없으면 편집 권한 안내 대신 권한 화면으로 가고, 새 관리자는 처음 설정으로 간다", async () => {
  const denied: Fetcher = async () =>
    json(403, {
      error: {
        message: "Request had insufficient authentication scopes.",
        status: "PERMISSION_DENIED",
        errors: [{ reason: "insufficientPermissions", message: "Insufficient Permission" }],
      },
    });
  await assert.rejects(driveList(denied, "token", "trashed = false"), (error: unknown) => {
    assert.equal(needsDriveConsent(error), true);
    assert.match(explainGoogleError(error), /드라이브 사용 권한이 필요해요/);
    assert.equal(explainGoogleError(error).includes("편집자"), false);
    return true;
  });

  const sharing = new GoogleApiError(403, "The user does not have sufficient permissions for this file.");
  assert.equal(needsDriveConsent(sharing), false);
  assert.match(explainGoogleError(sharing), /편집자/);

  const granted = [EMAIL_SCOPE, PROFILE_SCOPE, DRIVE_FILE_SCOPE].join(" ");
  const hasGrantedAllScopes = (_response: { scope?: string }, first: string, ...rest: string[]) =>
    [first, ...rest].every((scope) => scope !== DRIVE_FILE_SCOPE);
  assert.equal(requiredScopeStatus({ scope: granted }, hasGrantedAllScopes), "drive");
  assert.equal(requiredScopeStatus({ scope: granted }), "ok");
  assert.equal(requiredScopeStatus({ scope: "" }), "unknown");
  assert.equal(requiredScopeStatus({ scope: EMAIL_SCOPE }), "drive");

  assert.equal(listingFailureAction({ driveScopeGranted: false, freshAdmin: true, insufficientScope: true }), "consent");
  assert.equal(listingFailureAction({ driveScopeGranted: true, freshAdmin: true, insufficientScope: true }), "empty");
  assert.equal(listingFailureAction({ driveScopeGranted: true, freshAdmin: false, insufficientScope: true }), "consent");
  assert.equal(nextLoginScreen(0, null, true), "setup");
  assert.equal(nextLoginScreen(2, null, true), "choose");
  assert.equal(nextLoginScreen(0, "join", true), "join");
  assert.equal(nextLoginScreen(1, null, true), "ready");
});

test("place cycle follows each place period", () => {
  const loc = {
    id: "L1",
    type: "교내" as const,
    building: "본관",
    floor: "1층",
    place: "교무실",
    owner: "",
    ownerEmail: "",
    fav: false,
    active: true,
    deputy: "",
    deputyEmail: "",
    deputyStart: "",
    deputyEnd: "",
    fields: "",
    cycle: "월간",
    note: "",
    created: "",
    guideArea: "",
  };
  const friday = new Date(2026, 11, 4);
  assert.equal(normCycle("매주"), "주간");
  assert.equal(periodOf("매일", "2026-12-04", 4).due, "2026-12-04");
  assert.equal(periodOf("주간", "2026-12-04", 4).start, "2026-11-30");
  assert.equal(periodOf("주간", "2026-12-04", 4).due, "2026-12-04");
  assert.equal(periodOf("월간", "2026-12-04", 4).due, "2026-12-04");
  assert.equal(periodOf("분기", "2026-12-04", 4).start, "2026-10-01");
  assert.equal(periodOf("연간", "2026-12-04", 4).start, "2026-03-01");
  assert.equal(placeCycle({ ...loc, cycle: "매일" }, [], 4, friday).state, "soon");
  const dailyRecord = [{ id: "r", at: "2026-12-04T01:00:00.000Z", checker: "김", locType: "교내" as const, location: "교무실", field: "전체", item: "이상 없음", etc: "", memo: "", status: "양호" as const, due: "", owner: "", ownerEmail: "", beforeId: "", beforeUrl: "", afterId: "", afterUrl: "", doneAt: "", doneNote: "", fixNote: "", locId: "L1", urgent: false, method: "", test: false }];
  const recordOnly = placeCycle({ ...loc, cycle: "매일" }, dailyRecord, 4, friday);
  assert.equal(recordOnly.state, "soon");
  const checked = placeCycle({ ...loc, cycle: "매일" }, dailyRecord, 4, friday, [{ locId: "L1", ym: "2026-12", status: "제출" }]);
  assert.equal(checked.state, "done");
  assert.equal(placeCycle({ ...loc, cycle: "매일" }, dailyRecord, 4, friday, [{ locId: "L1", ym: "2026-11", status: "제출" }]).state, "soon");
  assert.equal(placeCycle({ ...loc, cycle: "매일" }, dailyRecord, 4, friday, [{ locId: "L1", ym: "2026-12", status: "임시" }]).state, "soon");
  assert.equal(placeCycle({ ...loc, cycle: "매일" }, dailyRecord, 4, friday, [{ locId: "L1", ym: "2026-12", status: "제출", test: true }]).state, "soon");
  assert.equal(placeCycle({ ...loc, cycle: "주간" }, [], 4, friday, [{ locId: "L1", ym: "2026-11", status: "제출" }]).state, "soon");
  assert.equal(placeCycle({ ...loc, cycle: "주간" }, [], 4, friday, [{ locId: "L1", ym: "2026-12", status: "제출" }]).state, "done");
  assert.equal(placeCycle({ ...loc, cycle: "주간" }, [], 4, new Date(2026, 10, 27), [{ locId: "L1", ym: "2026-11", status: "제출" }]).state, "done");
  const hidden = placeCycle(
    { ...loc, cycle: "매일" },
    [{ id: "t", at: "2026-12-04T01:00:00.000Z", checker: "김", locType: "교내", location: "교무실", field: "전체", item: "이상 없음", etc: "", memo: "", status: "양호", due: "", owner: "", ownerEmail: "", beforeId: "", beforeUrl: "", afterId: "", afterUrl: "", doneAt: "", doneNote: "", fixNote: "", locId: "L1", urgent: false, method: "", test: true }],
    4,
    friday,
  );
  assert.equal(hidden.state, "soon");
  const parsed = parsePlaceRows([["구역/건물", "층", "장소명", "점검주기"], ["본관", "2층", "음악실", "주간"]]);
  const diff = diffPlaces(parsed.items, [{ ...loc, place: "교무실" }], true, parsed.skipped);
  assert.equal(diff.add.length, 1);
  assert.equal(diff.off.length, 1);
  const later = new Date(2026, 11, 12);
  const late = placeCycle({ ...loc, created: "2026-12-10" }, [], 4, later);
  assert.equal(late.due, "2026-12-17");
  assert.equal(late.state, "todo");
  const missed = placeCycle({ ...loc, created: "" }, [], 4, later);
  assert.equal(missed.state, "over");
  const finished = placeCycle(
    { ...loc, created: "2026-12-10" },
    [{ id: "ok", at: "2026-12-11T01:00:00.000Z", checker: "김", locType: "교내", location: "교무실", field: "전체", item: "이상 없음", etc: "", memo: "", status: "양호", due: "", owner: "", ownerEmail: "", beforeId: "", beforeUrl: "", afterId: "", afterUrl: "", doneAt: "", doneNote: "", fixNote: "", locId: "L1", urgent: false, method: "", test: false }],
    4,
    later,
    [{ locId: "L1", ym: "2026-12", status: "제출" }],
  );
  assert.equal(finished.state, "done");
  assert.equal(finished.due, "2026-12-04");
});

test("관리기록 탭이 없으면 원본 머리글로 만들고 같은 칸에 한 줄을 붙인다", async () => {
  const when = new Date("2026-12-04T15:00:00.000Z");
  const row = auditCells("소유자 admin@school.kr", "학교 설정", "=수식", when);
  assert.equal(seoulStamp(when), "2026-12-05 00:00:00");
  assert.deepEqual(row, ["2026-12-05 00:00:00", "소유자 admin@school.kr", "학교 설정", "'수식"]);
  assert.equal(auditCells("가".repeat(80), "작".repeat(50), "내용", when)[1].length, 60);
  assert.equal(auditCells("가", "작".repeat(50), "내용", when)[2].length, 40);

  const calls: { url: string; body: string }[] = [];
  let created = false;
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, body: String(init?.body || "") });
    if (url.includes("fields=sheets.properties") && !created) {
      return new Response(JSON.stringify({ sheets: [{ properties: { sheetId: 0, title: "설정" } }] }), { status: 200 });
    }
    if (url.endsWith(":batchUpdate") && !created) {
      created = true;
      return new Response(JSON.stringify({ replies: [{ addSheet: { properties: { sheetId: 9, title: "관리기록" } } }] }), { status: 200 });
    }
    if (url.endsWith(":batchUpdate")) return new Response(JSON.stringify({ replies: [{}] }), { status: 200 });
    return new Response(JSON.stringify({}), { status: 200 });
  };
  await appendAdminLog({ token: "tok", fetchImpl }, "sheet-1", "소유자 admin@school.kr", "학교 설정", "본문", when);
  assert.equal(calls.some((call) => call.body.includes('"title":"관리기록"') && call.body.includes('"frozenRowCount":1')), true);
  assert.equal(calls.some((call) => call.body.includes('"bold":true')), true);
  assert.equal(calls.some((call) => call.body.includes("일시") && call.body.includes("변경자") && call.body.includes("작업") && call.body.includes("내용")), true);
  const appended = calls.find((call) => call.url.includes(":append"));
  assert.ok(appended);
  assert.match(appended.body, /학교 설정/);
  assert.match(decodeURIComponent(appended.url), /관리기록/);
});

test("월별 결과 현황은 고른 달의 장소와 미조치만 센다", () => {
  const place = (id: string, name: string, owner: string, active = true): Location => ({
    id,
    type: "교내",
    building: "본관",
    floor: "1층",
    place: name,
    owner,
    ownerEmail: `${owner}@school.kr`,
    fav: false,
    active,
    deputy: "",
    deputyEmail: "",
    deputyStart: "",
    deputyEnd: "",
    fields: "전기",
    cycle: "월간",
    note: "",
    created: "2026-03-01",
    guideArea: "",
  });
  const locations = [place("A", "장소A", "김"), place("B", "장소B", "박"), place("C", "장소C", "최"), place("D", "장소D", "이"), place("E", "장소E", "정"), place("F", "장소F", "한", false)];
  const row = (partial: Partial<Fault> & Pick<Fault, "id" | "locId" | "status" | "at">): Fault => ({
    checker: "김",
    locType: "교내",
    location: locations.find((item) => item.id === partial.locId)?.place || partial.locId,
    field: "전기",
    item: "이상",
    etc: "",
    memo: "",
    due: "",
    owner: "김",
    ownerEmail: "",
    beforeId: "",
    beforeUrl: "",
    afterId: "",
    afterUrl: "",
    doneAt: "",
    doneNote: "",
    fixNote: "",
    urgent: false,
    method: "",
    test: false,
    ...partial,
  });
  const records = [
    row({ id: "a", locId: "A", status: "양호", at: "2026-12-10T12:00:00.000Z" }),
    row({ id: "b", locId: "B", status: "접수", at: "2026-12-11T12:00:00.000Z" }),
    row({ id: "d", locId: "D", status: "수리중", at: "2026-12-12T12:00:00.000Z", doneNote: "교체함" }),
    row({ id: "e", locId: "E", status: "완료", at: "2026-12-09T12:00:00.000Z", doneAt: "2026-12-13T12:00:00.000Z" }),
    row({ id: "c-test", locId: "C", status: "접수", at: "2026-12-08T12:00:00.000Z", test: true }),
    row({ id: "nov", locId: "A", status: "양호", at: "2026-11-15T12:00:00.000Z" }),
  ];
  const submitted = (locId: string, ym: string) => ({ locId, ym, status: "제출" as const });
  const decemberSheets = ["A", "B", "D", "E"].map((id) => submitted(id, "2026-12"));
  const december = monthSnapshot({ school: "현덕초등학교", ym: "2026-12", locations, records, checklists: decemberSheets });
  assert.equal(december.checkedPlaces, 4);
  assert.equal(december.missedPlaces, 1);
  assert.equal(december.badPlaces, 3);
  assert.equal(december.okPlaces, 1);
  assert.equal(december.openFaults, 2);
  assert.equal(december.doneFaults, 1);
  assert.equal(december.completionPct, 80);
  assert.deepEqual(december.places.map((item) => item.locId), ["B", "D", "E", "C", "A"]);
  assert.equal(december.faults.some((item) => item.test), false);
  const november = monthSnapshot({ school: "현덕초등학교", ym: "2026-11", locations, records, checklists: [submitted("A", "2026-11")] });
  assert.equal(november.checkedPlaces, 1);
  assert.equal(november.faults.some((item) => item.id === "b"), false);
  assert.match(reminderText(december), /장소C/);
  assert.match(reminderText(december), /최/);
  const cleared = monthSnapshot({
    school: "현덕초등학교",
    ym: "2026-12",
    locations: [locations[0]],
    records: [records[0]],
    checklists: [submitted("A", "2026-12")],
  });
  assert.equal(cleared.missedPlaces, 0);
  assert.equal(reminderText(cleared).includes("아직 점검하지 않은"), false);
  const later = place("G", "장소G", "오");
  later.created = "2027-01-02";
  const withLater = monthSnapshot({ school: "현덕초등학교", ym: "2026-12", locations: [...locations, later], records, checklists: decemberSheets });
  assert.equal(withLater.activePlaces, december.activePlaces);
  assert.equal(withLater.missedPlaces, december.missedPlaces);
  const withRetired = monthSnapshot({
    school: "현덕초등학교",
    ym: "2026-12",
    locations,
    records: [...records, row({ id: "f", locId: "F", status: "양호", at: "2026-12-10T12:00:00.000Z" })],
    checklists: [...decemberSheets, submitted("F", "2026-12")],
  });
  assert.equal(withRetired.checkedPlaces, 5);
  assert.equal(withRetired.okPlaces, 2);
  assert.equal(withRetired.places.some((item) => item.locId === "F"), true);
  const retiredRecordOnly = monthSnapshot({
    school: "현덕초등학교",
    ym: "2026-12",
    locations,
    records: [...records, row({ id: "f", locId: "F", status: "양호", at: "2026-12-10T12:00:00.000Z" })],
    checklists: decemberSheets,
  });
  assert.equal(retiredRecordOnly.checkedPlaces, 4);
  assert.equal(retiredRecordOnly.places.find((item) => item.locId === "F")?.result, "미점검");
  const toilet = place("H", "화장실", "한");
  const faultOnly = monthSnapshot({
    school: "현덕초등학교",
    ym: "2026-12",
    locations: [...locations, toilet],
    records: [...records, row({ id: "toilet", locId: "H", status: "접수", at: "2026-12-05T00:00:00.000Z" })],
    checklists: decemberSheets,
  });
  assert.equal(faultOnly.checkedPlaces, december.checkedPlaces);
  assert.equal(faultOnly.missedPlaces, december.missedPlaces + 1);
  assert.equal(faultOnly.places.find((item) => item.locId === "H")?.result, "미점검");
  assert.equal(faultOnly.openFaults, december.openFaults + 1);
});

test("점검 완료는 체크리스트 제출만 세고 미조치 합은 맞다", () => {
  assert.deepEqual(monthBounds("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  assert.equal(monthBounds("2026-02").to, "2026-02-28");
  const sheets = [
    { locId: "A", ym: "2026-12", status: "제출" },
    { locId: "B", ym: "2026-12", status: "임시" },
    { locId: "C", ym: "2026-12", status: "제출", test: true },
    { locId: "D", ym: "2026-11", status: "제출" },
  ];
  assert.equal(placeInspected(sheets, "A", "2026-12-01", "2026-12-31"), true);
  assert.equal(placeInspected(sheets, "A", "2026-12-04", "2026-12-04"), true);
  assert.equal(placeInspected(sheets, "B", "2026-12-01", "2026-12-31"), false);
  assert.equal(placeInspected(sheets, "C", "2026-12-01", "2026-12-31"), false);
  assert.equal(placeInspected(sheets, "D", "2026-12-01", "2026-12-31"), false);
  assert.equal(placeInspected(sheets, "D", "2026-10-01", "2026-12-31"), true);
  assert.equal(checklistCovers(sheets[0], "2026-12-01", "2026-12-04"), true);
  assert.equal(placeInspected([], "A", "2026-12-01", "2026-12-31"), false);

  const place = (id: string, name: string): Location => ({
    id,
    type: "교내",
    building: "본관",
    floor: "1층",
    place: name,
    owner: "김",
    ownerEmail: "",
    fav: false,
    active: true,
    deputy: "",
    deputyEmail: "",
    deputyStart: "",
    deputyEnd: "",
    fields: "건축",
    cycle: "월간",
    note: "",
    created: "2026-03-01",
    guideArea: "교실",
  });
  const locations = [place("P1", "1학년 1반"), place("P2", "화장실")];
  const checklists: Checklist[] = [{
    id: "s1",
    locId: "P1",
    ym: "2026-12",
    checker: "김",
    answers: [],
    fixNote: "",
    submittedAt: "2026-12-04T00:00:00.000Z",
    status: "제출",
  }];
  const fault = { ...sampleFault("toilet"), locId: "P2", location: "본관 1층 화장실", at: "2026-12-05T00:00:00.000Z" };
  const result = buildMonthResult({ school: "현덕초등학교", ym: "2026-12", locations, records: [fault], checklists });
  assert.equal(result.submitted, 1);
  assert.equal(result.total, 2);
  assert.equal(result.missed.includes("본관 1층 화장실"), true);
  const left = openBreakdown(result);
  assert.equal(left.other, 1);
  assert.equal(left.cross + left.watch + left.other, left.total);
  assert.match(summaryHtml(result, { photos: false }), /조치 미완료 1건\(✕ 0·△ 0·그 밖 고장 1\)/);
  const snap = monthSnapshot({ school: "현덕초등학교", ym: "2026-12", locations, records: [fault], checklists });
  assert.equal(snap.checkedPlaces, 1);
  assert.equal(snap.places.find((row) => row.locId === "P2")?.result, "미점검");
  assert.equal(snap.openFaults, 1);
});

test("월 결과 총괄표와 기안문은 체크리스트 판정으로 채워진다", () => {
  const place = (id: string, name: string, area: string): Location => ({
    id,
    type: "교내",
    building: "본관",
    floor: "1층",
    place: name,
    owner: "김",
    ownerEmail: "",
    fav: false,
    active: true,
    deputy: "",
    deputyEmail: "",
    deputyStart: "",
    deputyEnd: "",
    fields: "전기",
    cycle: "월간",
    note: "",
    created: "2026-03-01",
    guideArea: area,
  });
  const locations = [place("L003", "1학년 1반", "교실"), place("L005", "과학실", "실험실")];
  const items = applicableItems("교실", "");
  const answers = items.map((item) => {
    if (item.id === "1.1.1") return { itemId: item.id, mark: "X" as const, memo: "바닥 <script> 균열", spot: "창틀 아래", photos: [{ id: "", url: "guide/1.1.1-1.webp" }] };
    if (item.id === "1.2.3") return { itemId: item.id, mark: "T" as const, memo: "먼지", photos: [] };
    return { itemId: item.id, mark: "O" as const, memo: "", photos: [] };
  });
  const checklists: Checklist[] = [
    {
      id: "c1",
      locId: "L003",
      ym: "2026-12",
      checker: "김민지",
      answers,
      fixNote: "덮개를 고정함",
      submittedAt: "2026-12-04T00:00:00.000Z",
      status: "제출",
    },
    {
      id: "c-test",
      locId: "L003",
      ym: "2026-12",
      checker: "시험",
      answers: answers.map((row) => ({ ...row, mark: "X" as const })),
      fixNote: "",
      submittedAt: "2026-12-04T00:00:00.000Z",
      status: "제출",
      test: true,
    },
  ];
  const result = buildMonthResult({ school: "현덕초등학교", ym: "2026-12", locations, records: [], checklists });
  assert.equal(termLabel("2026-12"), "2026년 2학기");
  assert.equal(result.submitted, 1);
  assert.equal(result.total, 2);
  assert.equal(result.marks.X, 1);
  assert.equal(result.marks.T, 1);
  assert.equal(result.marks.O, items.length - 2);
  assert.deepEqual(result.missed, ["본관 1층 과학실"]);
  assert.equal(result.areas.find((row) => row.area === "교실")?.X, 1);
  const crack = result.findings.find((row) => row.mark === "✕");
  assert.equal(crack?.plan, "보수보강");
  assert.equal(crack?.fixNote, "덮개를 고정함");
  const text = buildGian(result, "경기도평택교육지원청");
  assert.match(text, /수신: 내부결재/);
  assert.equal(text.includes("수신: 경기도평택교육지원청"), false);
  assert.match(text, /1\. 근거: .*경기도평택교육지원청 공문\(문서번호\)/);
  assert.match(text, /2\. 점검개요/);
  assert.match(text, /3\. 점검결과/);
  assert.match(text, /4\. 지적사항 및 조치계획/);
  assert.match(text, /5\. 향후계획/);
  assert.match(text, /붙임  1\. 점검 총괄표 1부\.  끝\./);
  assert.match(text, /과학실/);
  assert.match(text, /안전등급: 전차 기록 없음, 금차 기록 없음/);
  assert.match(text, /부적합 1건/);
  assert.match(text, /지적 2건/);
  assert.match(text, /세부 내용은 붙임 점검 총괄표 참조/);
  assert.equal(text.includes("마. 담당자"), false);
  assert.equal(text.includes("월간보고서"), false);
  const withMonthly = buildGian(result, "경기도평택교육지원청", { monthly: true });
  assert.match(withMonthly, /붙임  1\. 점검 총괄표 1부\.\n      2\. 월간보고서 1부\.  끝\./);
  assert.match(withMonthly, /세부 내용은 붙임 점검 총괄표와 월간보고서 참조/);
  assert.equal(withMonthly.includes("붙임  1. 점검 총괄표 1부.  끝."), false);
  assert.equal(officerLabel("김안전", "보건교사"), "보건교사 김안전");
  assert.equal(officerLabel("김안전", ""), "김안전");
  assert.equal(officerLabel("", "보건교사"), "");
  assert.equal(photoHeading("본관 뒤 자전거 보관대", "본관 뒤 자전거 보관대"), "본관 뒤 자전거 보관대");
  assert.equal(photoHeading("본관 2층 1학년 1반", "창틀 아래"), "본관 2층 1학년 1반 · 창틀 아래");
  const named = buildMonthResult({ school: "현덕초등학교", ym: "2026-12", locations, records: [], checklists, author: "구글닉", officerName: "김안전", officerTitle: "보건교사" });
  assert.equal(named.author, "보건교사 김안전");
  assert.equal(named.officer, "보건교사 김안전");
  assert.match(buildGian(named, ""), /마\. 담당자: 보건교사 김안전/);
  const fallback = buildMonthResult({ school: "현덕초등학교", ym: "2026-12", locations, records: [], checklists, author: "구글닉" });
  assert.equal(fallback.author, "구글닉");
  assert.equal(fallback.officer, "");
  const bare = buildGian(result, "");
  assert.match(bare, /수신: 내부결재/);
  assert.equal(bare.includes("공문"), false);
  assert.equal(bare.includes("관할 교육지원청"), false);
  const html = summaryHtml(result, { origin: "https://school.test", photos: true });
  assert.equal((html.match(/<div class="report-pdf-sheet">/g) || []).length, 0);
  assert.equal((sheetPreviewHtml(html).match(/<div class="report-pdf-sheet">/g) || []).length, 1);
  assert.equal((sheetPreviewHtml(sheetPreviewHtml(html)).match(/<div class="report-pdf-sheet">/g) || []).length, 1);
  const draft = gianHtml(result.title, text);
  assert.equal((draft.match(/<div class="report-pdf-sheet">/g) || []).length, 0);
  assert.match(draft, /white-space:pre-wrap/);
  assert.match(sheetPreviewHtml(draft), /<body><div class="report-pdf-sheet"><h1/);
  assert.match(html, /바닥 &lt;script&gt; 균열/);
  assert.match(html, /https:\/\/school\.test\/guide\/1\.1\.1-1\.webp/);
  assert.match(html, /항목 판정/);
  assert.equal(html.includes("제출된 체크리스트가 없어요"), false);
  assert.match(html, /분야별 결과/);
  assert.match(html, /장소별 결과/);
  assert.match(html, /지적사항 및 조치사항/);
  assert.match(html, /class="chip x"/);
  assert.equal(html.includes("교감"), false);
  assert.equal(html.includes("교장"), false);
  assert.equal(summaryHtml(result, { photos: false }).includes("guide/1.1.1-1.webp"), false);
  assert.match(summaryHtml(result, { photos: false }), /class="markimg"/);
  assert.match(result.docTitle, /2026년 12월 학교 안전점검의 날 점검 총괄표/);
  assert.match(html, /2026년 12월 학교 안전점검의 날 점검 총괄표/);
  assert.match(html, /위치·부위/);
  assert.match(html, /<th>상태<\/th>/);
  assert.equal(html.includes("조치(예정)일자"), false);
  assert.match(html, /창틀 아래/);
  assert.match(html, /본관 1층/);
  assert.match(html, /현지시정 1/);
  assert.match(html, /보수보강 1/);
  assert.match(html, /조치 미완료 2건\(✕ 1·△ 1·그 밖 고장 0\)/);
  assert.match(html, /사진대지/);
  assert.match(html, /사진 없음/);
  assert.equal(html.includes("부위 없음"), false);
  assert.match(html, /<h2[^>]*>.*범례/);
  assert.match(html, /기타·총평/);
  assert.match(html, /교육지원청 협조 필요 사항/);
  assert.match(html, /data-pdf-keep="1"/);
  assert.match(html, /break-after:avoid/);
  assert.match(html, /page-break-after:avoid/);
  assert.equal(findingSpot({ entered: "창틀", building: "본관", floor: "2층", itemTitle: "바닥 (균열)", place: "1반" }), "창틀");
  assert.equal(findingSpot({ building: "본관", floor: "2층", itemTitle: "바닥 (균열)", place: "1반" }), "본관 2층");
  assert.equal(findingSpot({ itemTitle: "바닥 (균열)", place: "1반" }), "1반");
  assert.equal(findingSpot({ itemTitle: "바닥 (균열)" }), "바닥");
  assert.equal(findingSpot({ itemTitle: "거치대가 기울어짐", place: "본관 뒤 자전거 보관대" }), "본관 뒤 자전거 보관대");
  assert.equal(findingSpot({ entered: "-", place: "1반" }), "1반");
  const loose = buildMonthResult({
    school: "현덕초등학교",
    ym: "2026-12",
    locations: [],
    checklists: [],
    records: [{ ...sampleFault("rack"), memo: "", etc: "거치대가 기울어짐", item: "기타(직접 입력)", location: "본관 뒤 자전거 보관대", locId: "" }],
  });
  const rack = loose.findings.find((row) => row.source === "other");
  assert.equal(rack?.spot, "본관 뒤 자전거 보관대");
  assert.equal(rack?.memo, "거치대가 기울어짐");
  assert.match(summaryHtml(loose, { photos: false }), /본관 뒤 자전거 보관대[\s\S]*거치대가 기울어짐/);
  const album = summaryHtml(loose, { photos: true });
  assert.equal(album.includes("본관 뒤 자전거 보관대 · 본관 뒤 자전거 보관대"), false);
  assert.match(album, /<b>본관 뒤 자전거 보관대<\/b>/);
  assert.equal(suggestPlan({ urgent: true, status: "접수", mark: "✕", method: "자체 조치" }), "정밀안전진단");
  assert.equal(suggestPlan({ status: "접수", mark: "✕", method: "업체 수리" }), "보수보강");
  assert.equal(suggestPlan({ status: "접수", mark: "△", method: "업체 수리" }), "현지시정");
  assert.equal(suggestPlan({ status: "완료", urgent: true, mark: "✕" }), "현지시정");
  assert.equal(suggestPlan({ plan: "현지시정", urgent: true, status: "접수", mark: "✕" }), "현지시정");
  assert.equal(openBreakdown(result).cross, 1);
  assert.equal(html.includes("소요예산"), false);
  assert.equal(summaryHtml(result, { photos: false }).includes("사진대지"), false);
  const helped = buildMonthResult({
    school: "현덕초등학교",
    ym: "2026-12",
    locations,
    checklists,
    records: [{
      id: "rx",
      at: "2026-12-04T03:00:00.000Z",
      checker: "김",
      locType: "교내",
      location: "본관 1층 1학년 1반",
      field: "교실",
      item: "바닥",
      etc: "",
      memo: "균열",
      status: "접수",
      due: "2026-12-20",
      owner: "김",
      ownerEmail: "",
      beforeId: "",
      beforeUrl: "",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      locId: "L003",
      urgent: false,
      method: "업체 수리",
      test: false,
      fixNote: "보수 요청",
      guideItemId: "1.1.1",
    }],
  });
  const helpedCrack = helped.findings.find((row) => row.mark === "✕");
  assert.equal(helpedCrack?.plan, "보수보강");
  assert.equal(helpedCrack?.spot, "창틀 아래");
  assert.equal(helpedCrack?.when, "2026-12-20");
  const helpedHtml = summaryHtml(helped, { photos: false });
  assert.match(helpedHtml, /교육지원청 협조 필요 사항/);
  assert.match(helpedHtml, /2026\.12\.20\./);
  assert.equal(helpedHtml.includes("소요예산"), false);
  assert.equal(repeatedHeader(0, [{ top: 0, bottom: 20, head: true, table: "finds" }]), undefined);
  assert.equal(repeatedHeader(180, [
    { top: 100, bottom: 130, head: true, table: "finds" },
    { top: 130, bottom: 170, table: "finds" },
    { top: 170, bottom: 220, table: "finds" },
  ])?.top, 100);
  assert.equal(repeatedHeader(200, [
    { top: 40, bottom: 70, head: true, table: "finds" },
    { top: 70, bottom: 120, table: "finds" },
    { top: 200, bottom: 230, head: true, table: "areas" },
  ]), undefined);
  assert.match(result.summaryFile, /점검총괄표_2026-12/);
  assert.match(result.gianFile, /기안문_2026-12/);
  const later = place("L900", "새교실", "교실");
  later.created = "2027-01-05";
  const board = checklistBoard([...locations, later], checklists, [], "2026-12");
  assert.equal(board.places.some((row) => row.locId === "L900"), false);
  assert.equal(board.total, 2);
  assert.equal(placeFixNote(
    [{ locId: "L005", at: "2026-12-08T00:00:00.000Z", fixNote: "콘센트 파손 수리" }],
    [{ locId: "L005", ym: "2026-12", status: "제출", fixNote: "실험대 콘센트 덮개를 다시 고정했습니다." }],
    "L005",
    "2026-12",
  ), "콘센트 파손 수리");
  const missedNames = ["가실", "나실", "다실", "라실", "마실", "바실", "사실", "아실", "자실"];
  const missedLocations = missedNames.map((name, index) => place(`M${index}`, name, "교실"));
  const empty = buildMonthResult({ school: "현덕초등학교", ym: "2026-11", locations: missedLocations, records: [], checklists: [] });
  const emptyHtml = summaryHtml(empty, { photos: false });
  assert.match(emptyHtml, /제출된 체크리스트가 없어 지적사항이 없습니다/);
  assert.equal(emptyHtml.includes('class="finds"'), false);
  assert.equal(emptyHtml.includes("항목 판정"), false);
  assert.equal(emptyHtml.includes("기타·총평"), false);
  assert.equal(emptyHtml.includes("사진대지"), false);
  const emptyText = buildGian(empty, "");
  assert.match(emptyText, /제출된 체크리스트가 없어요/);
  assert.equal(emptyText.includes("이 달 지적사항은 없습니다"), false);
  for (const name of missedNames) assert.match(emptyText, new RegExp(name));
  assert.match(emptyText, /미제출 9개 장소/);
  assert.equal(findingAction({ doneNote: "", status: "접수", fixNote: "", when: "2026-12-12" }), "조치 예정 · 기한: 2026-12-12");
  assert.deepEqual(pageBreaks(1040, 1000, [
    { top: 0, bottom: 100 },
    { top: 900, bottom: 980 },
    { top: 980, bottom: 1040 },
  ]), [0, 900]);
  assert.deepEqual(pageBreaks(800, 500, [{ top: 450, bottom: 700 }]), [0, 450]);
  assert.deepEqual(pageBreaks(800, 500, [{ top: 0, bottom: 800 }]), [0, 500]);
  assert.deepEqual(layoutPages(900, 1000, []), [0]);
  assert.deepEqual(pageBreaks(1120, 1000, [
    { top: 0, bottom: 40, head: true },
    { top: 860, bottom: 900, head: true },
    { top: 1040, bottom: 1080 },
    { top: 1080, bottom: 1120 },
  ]), [0, 860]);
  assert.deepEqual(pageBreaks(1400, 1000, [
    { top: 0, bottom: 40 },
    { top: 880, bottom: 920, head: true, keep: true },
    { top: 1020, bottom: 1100 },
    { top: 1100, bottom: 1400 },
  ]), [0, 880]);
  assert.deepEqual(pageBreaks(1400, 1000, [
    { top: 0, bottom: 40 },
    { top: 800, bottom: 840, head: true, keep: true },
    { top: 860, bottom: 940 },
    { top: 1100, bottom: 1400 },
  ]), [0, 1000]);
  assert.deepEqual(pageBreaks(1400, 1000, [
    { top: 0, bottom: 40 },
    { top: 800, bottom: 960 },
    { top: 810, bottom: 850, head: true, keep: true },
    { top: 1100, bottom: 1400 },
  ]), [0, 1000]);
});

test("점검 안내 항목은 제목과 확인할 것이 있다", () => {
  const items = allGuideItems();
  assert.equal(items.length, 65);
  assert.equal(new Set(items.map((item) => item.id)).size, 65);
  for (const item of items) {
    assert.ok(item.title.trim(), item.id);
    assert.ok(item.checks.length >= 1 && item.checks.every((line) => line.trim()), item.id);
  }
  assert.equal(suggestGuideArea("과학실"), "실험실");
  assert.equal(suggestGuideArea("급식실"), "급식실");
  assert.equal(suggestGuideArea("교무실"), "관리실");
  assert.equal(suggestGuideArea("행정실"), "관리실");
  assert.equal(suggestGuideArea("화장실"), "교실");
  assert.equal(suggestGuideArea("복도"), "교실");
  assert.equal(suggestGuideArea("놀이터"), "놀이시설");
  assert.ok(items.every((item) => Array.isArray(item.photos)));
  const plain = guideItemById("2.1.1");
  assert.equal(plain?.generic, true);
  assert.equal(plain?.good[0], "이상 없음");
  assert.match(guideItemById("1.1.1")?.photos[0]?.src || "", /^guide\/.+\.webp$/);
  assert.equal(applicableItems("실험실", "2.2.2").some((item) => item.id === "2.2.2"), false);
  assert.equal(applicableItems("실험실", "").length, 8);
  const absorbed = absorbGuideJson(INSPECTION_GUIDE, {
    items: [
      { id: "1.1.1", photos: ["1.1.1-a.webp", { file: "guide/1.1.1-b.webp", caption: "균열" }] },
      { id: "없는항목", photos: ["skip.webp"] },
    ],
  });
  const floor = absorbed.flatMap((area) => area.groups.flatMap((group) => group.items)).find((item) => item.id === "1.1.1");
  assert.equal(floor?.title.includes("교실 바닥"), true);
  assert.equal(floor?.photos.length, 2);
  assert.match(floor?.photos[0]?.src || "", /\/guide\/1\.1\.1-a\.webp$/);
  assert.equal(floor?.photos[1]?.caption, "균열");
  assert.equal(absorbed.flatMap((area) => area.groups.flatMap((group) => group.items)).length, 65);
});

test("교육지원청과 조치 내용은 없어도 되고 인수인계에 남는다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "현덕초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "2468",
    office: "경기도평택교육지원청",
  });
  const loaded = await loadSchool(api, connection.spreadsheetId);
  assert.equal(loaded.settings.office, "경기도평택교육지원청");
  assert.equal(loaded.settings.officerName, "");
  assert.equal(loaded.settings.officerTitle, "");
  const fresh = books.get(connection.spreadsheetId)?.get("설정");
  const officerRow = fresh?.find((row) => row[0] === "안전점검담당자");
  const titleRow = fresh?.find((row) => row[0] === "안전점검담당자직위");
  assert.ok(officerRow && titleRow);
  officerRow[1] = "김안전";
  titleRow[1] = "보건교사";
  const record = { ...sampleFault("note-1"), fixNote: "화장실 세면대 수도꼭지 누수를 수리했습니다.", locId: "L004", location: "화장실", plan: "정밀안전진단" as const };
  await appendRecord(api, connection.spreadsheetId, record);
  const again = await loadSchool(api, connection.spreadsheetId);
  assert.equal(again.records.find((row) => row.id === "note-1")?.fixNote, "화장실 세면대 수도꼭지 누수를 수리했습니다.");
  assert.equal(again.records.find((row) => row.id === "note-1")?.plan, "정밀안전진단");
  assert.equal(again.locations.find((loc) => loc.place === "과학실")?.guideArea, "실험실");
  const handover = await copySchool(api, connection.spreadsheetId, { email: "kim@happy.school.kr", name: "김민지" }, "1357");
  const copied = await loadSchool(api, handover.connection.spreadsheetId);
  assert.equal(copied.settings.office, "경기도평택교육지원청");
  assert.equal(copied.settings.officerName, "김안전");
  assert.equal(copied.settings.officerTitle, "보건교사");
  assert.equal(copied.records.find((row) => row.id === "note-1")?.fixNote, "화장실 세면대 수도꼭지 누수를 수리했습니다.");
  assert.equal(copied.locations.find((loc) => loc.place === "과학실")?.guideArea, "실험실");
  const book = books.get(connection.spreadsheetId);
  const settings = book?.get("설정");
  for (const key of ["안전점검담당자직위", "안전점검담당자", "관할교육지원청"]) {
    const index = settings?.findIndex((row) => row[0] === key) ?? -1;
    if (settings && index >= 0) settings.splice(index, 1);
  }
  const records = book?.get("점검기록");
  const recordRow = records?.find((row) => row[0] === "note-1");
  if (recordRow) recordRow.length = 23;
  const legacy = await loadSchool(api, connection.spreadsheetId);
  assert.equal(legacy.settings.office, "");
  assert.equal(legacy.settings.officerName, "");
  assert.equal(legacy.settings.officerTitle, "");
  assert.equal(legacy.records.find((row) => row.id === "note-1")?.fixNote, "");
  assert.equal(legacy.records.find((row) => row.id === "note-1")?.plan, "");
  const headed = book?.get("점검기록")?.[0] || [];
  assert.equal(headed.at(-1), "조치구분");
  assert.ok(headed.includes("안내항목"));
  assert.ok(headed.includes("조치수정내용"));
  const placeHeader = book?.get("위치")?.[0] || [];
  assert.equal(placeHeader.at(-1), "제외항목");
  assert.ok(placeHeader.includes("안내분야"));
  const checks = [{
    id: "c1",
    locId: "L005",
    ym: "2026-12",
    checker: "김민지",
    answers: [{ itemId: "2.2.2", mark: "X" as const, memo: "가려짐", spot: "실험대 옆", photos: [{ id: "old-photo", url: "https://drive.google.com/file/d/old-photo/view" }] }],
    fixNote: "덮개를 고정했습니다.",
    submittedAt: "2026-12-04T00:00:00.000Z",
    status: "제출" as const,
  }];
  await saveChecklists(api, connection.spreadsheetId, checks);
  const withChecks = await loadSchool(api, connection.spreadsheetId);
  assert.equal(withChecks.checklists[0]?.answers[0]?.memo, "가려짐");
  assert.equal(withChecks.checklists[0]?.answers[0]?.spot, "실험대 옆");
  const moved = applyCopiedChecklists(withChecks.checklists, {
    sourceSpreadsheetId: "",
    sourceRootId: "",
    copied: { "old-photo": { id: "new-photo", url: "https://drive.google.com/file/d/new-photo/view", name: "항목.jpg" } },
  });
  assert.equal(moved[0]?.answers[0]?.photos[0]?.id, "new-photo");
  const kept = spreadFixNote([sampleFault("a"), { ...sampleFault("b"), locId: "L009" }], "L001", "2026-12", "", "fill");
  assert.equal(kept[0]?.fixNote, "");
  const cleared = spreadFixNote([{ ...sampleFault("a"), fixNote: "남김" }, { ...sampleFault("b"), locId: "L001", fixNote: "같이" }], "L001", "2026-12", "", "replace");
  assert.equal(cleared.every((row) => row.fixNote === ""), true);
  const loc = blankLocation({ id: "L005", place: "과학실", guideArea: "실험실" });
  const plan = planChecklistFaults({
    existing: [],
    loc,
    locationText: "과학실",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "2.2.2", mark: "X", memo: "가려짐", photos: [] }],
    now: "2026-12-04T00:00:00.000Z",
    test: false,
  });
  assert.equal(plan.create[0]?.guideItemId, "2.2.2");
  assert.equal(plan.create[0]?.status, "접수");
  assert.equal(plan.create[0]?.field, "설비");
  const board = checklistBoard(
    [loc, blankLocation({ id: "L004", place: "화장실", guideArea: "교실" })],
    [{ ...checks[0], locId: "L005" }],
    [],
    "2026-12",
  );
  assert.equal(board.places[0]?.locId, "L005");
  assert.equal(board.places[1]?.submitted, false);
  assert.equal(board.openX, 1);
  const submitted = { status: "제출", submittedAt: "2026-12-04T00:00:00.000Z", fixNote: "남긴 메모" };
  assert.equal(resumeSubmittedDraft(submitted, { rows: {}, fixNote: "", edited: true, baseSubmittedAt: submitted.submittedAt }), null);
  assert.equal(resumeSubmittedDraft(submitted, { rows: { "2.2.2": { mark: "O" } }, fixNote: "", baseSubmittedAt: submitted.submittedAt }), null);
  assert.equal(resumeSubmittedDraft(submitted, { rows: { "2.2.2": { mark: "X" } }, edited: true, baseSubmittedAt: "2026-12-03T00:00:00.000Z" }), null);
  assert.equal(resumeSubmittedDraft(submitted, { rows: { "2.2.2": { mark: "X" } }, fixNote: "", edited: true, baseSubmittedAt: submitted.submittedAt })?.fixNote, "");
  assert.equal(keepSubmittedDraft({ status: "제출" }, false), true);
  assert.equal(keepSubmittedDraft({ status: "제출" }, true), false);
  assert.equal(keepSubmittedDraft({ status: "임시" }, false), false);
  const photos = addItemPhotos(
    addItemPhotos({ "2.2.2": { mark: "X", memo: "", photos: [{ id: "a", url: "a" }] } }, "2.2.2", [{ id: "b", url: "b" }]),
    "2.2.2",
    [{ id: "c", url: "c" }],
  );
  assert.deepEqual(photos["2.2.2"]?.photos.map((photo) => photo.id), ["a", "b", "c"]);
  const live = { ...sampleFault("live"), locId: "L005", guideItemId: "2.2.2", memo: "처음", beforeId: "old", beforeUrl: "old-url" };
  const testRow = { ...sampleFault("trial"), locId: "L005", guideItemId: "2.2.2", test: true, memo: "시험" };
  const trial = planChecklistFaults({
    existing: [live],
    loc,
    locationText: "과학실",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "2.2.2", mark: "X", memo: "시험 결함", photos: [] }],
    now: "2026-12-04T01:00:00.000Z",
    test: true,
  });
  assert.equal(trial.updates.length, 0);
  assert.equal(trial.create.length, 1);
  assert.equal(trial.create[0]?.test, true);
  const retried = planChecklistFaults({
    existing: [live, testRow],
    loc,
    locationText: "과학실",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "2.2.2", mark: "X", memo: "시험 다시", photos: [] }],
    now: "2026-12-04T01:10:00.000Z",
    test: true,
  });
  assert.equal(retried.create.length, 0);
  assert.equal(retried.updates.length, 1);
  assert.equal(retried.updates[0]?.id, "trial");
  assert.equal(retried.updates[0]?.memo, "시험 다시");
  const opened = planChecklistFaults({
    existing: [live],
    loc,
    locationText: "과학실",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "2.2.2", mark: "X", memo: "다시 가려짐", photos: [{ id: "old-photo", url: "old-url" }, { id: "new-photo", url: "new-url" }] }],
    now: "2026-12-04T02:00:00.000Z",
    test: false,
  });
  assert.equal(opened.create.length, 0);
  assert.equal(opened.updates[0]?.id, "live");
  assert.equal(opened.updates[0]?.memo, "다시 가려짐");
  assert.equal(opened.updates[0]?.beforeId, "new-photo");
  const edge = new Date(2026, 11, 1, 0, 30).toISOString();
  assert.equal(sameChecklistMonth(edge, "2026-12"), true);
  const linked = planChecklistFaults({
    existing: [{ ...live, at: edge }],
    loc,
    locationText: "과학실",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "2.2.2", mark: "X", memo: "달 경계", photos: [] }],
    now: edge,
    test: false,
  });
  assert.equal(linked.create.length, 0);
  assert.equal(linked.updates[0]?.memo, "달 경계");
  const notes = spreadFixNote([live, testRow], "L005", "2026-12", "시험만", "replace", true);
  assert.equal(notes.find((row) => row.id === "live")?.fixNote, "");
  assert.equal(notes.find((row) => row.id === "trial")?.fixNote, "시험만");
  const reopened = checklistBoard(
    [loc],
    checks,
    [
      { ...live, status: "완료" },
      { ...live, id: "again", status: "접수", at: "2026-12-05T08:05:00.000Z" },
    ],
    "2026-12",
  );
  assert.equal(reopened.openX, 1);
  const closed = checklistBoard([loc], checks, [{ ...live, status: "완료" }], "2026-12");
  assert.equal(closed.openX, 0);
});

test("체크리스트 오류·시험 제출·이름·검색은 한눈에와 어긋나지 않는다", async () => {
  assert.equal(checklistTabMissing(new GoogleApiError(400, "Unable to parse range: '체크리스트'!A:I")), true);
  assert.equal(checklistTabMissing(new GoogleApiError(503, "backend error")), false);
  assert.equal(checklistTabMissing(new Error("Unable to parse range")), false);
  const missing = await loadChecklists(
    { token: "test-token", fetchImpl: async () => json(400, { error: { message: "Unable to parse range: '체크리스트'!A:I" } }) },
    "sheet-missing",
  );
  assert.deepEqual(missing, []);
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  setRetryWait(async () => {});
  try {
    await assert.rejects(() => loadChecklists(
      { token: "test-token", fetchImpl: async () => json(503, { error: { message: "backend error" } }) },
      "sheet-down",
    ));
  } finally {
    setRetryWait(wait);
  }
  assert.equal(locationGuideArea("", "본관", "화장실"), "교실");
  assert.equal(locationGuideArea("실험실", "본관", "화장실"), "실험실");
  const found = browseGuideGroups("소화기", "1");
  const areas = new Set(found.map((group) => group.key.split("-")[0]));
  assert.ok(areas.size > 1);
  assert.equal(browseGuideGroups("", "2").every((group) => group.key.startsWith("2-")), true);
  assert.equal(swipeStep(1, 3, 50), 0);
  assert.equal(swipeStep(1, 3, -50), 2);
  assert.equal(swipeStep(0, 3, 50), 0);
  const yard = blankLocation({ id: "yard", type: "교외", building: "운동장", place: "운동장", guideArea: "건축물" });
  assert.equal(checklistBoard([yard], [], [], "2026-12").places[0]?.name, "운동장");
  const done = { ...sampleFault("done", "완료"), locId: "L1", guideItemId: "1.1.1" };
  const loc = blankLocation({ id: "L1", place: "1반", guideArea: "교실" });
  const same = planChecklistFaults({
    existing: [done],
    loc,
    locationText: "1반",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "1.1.1", mark: "X", memo: "그대로", photos: [] }],
    previous: [{ itemId: "1.1.1", mark: "X", memo: "예전", photos: [] }],
    now: "2026-12-07T09:00:00.000Z",
    test: false,
  });
  assert.equal(same.create.length, 0);
  const changed = planChecklistFaults({
    existing: [done],
    loc,
    locationText: "1반",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "1.1.1", mark: "X", memo: "다시", photos: [] }],
    previous: [{ itemId: "1.1.1", mark: "O", memo: "", photos: [] }],
    now: "2026-12-07T09:00:00.000Z",
    test: false,
  });
  assert.equal(changed.create.length, 1);
  const missingIntake = planChecklistFaults({
    existing: [],
    loc,
    locationText: "1반",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "1.1.1", mark: "X", memo: "접수가 없어요", photos: [] }],
    previous: [{ itemId: "1.1.1", mark: "X", memo: "예전", photos: [] }],
    now: "2026-12-07T09:10:00.000Z",
    test: false,
  });
  assert.equal(missingIntake.create.length, 1);
  assert.equal(sheetOutage(new GoogleApiError(503, "backend error")), true);
  assert.equal(sheetOutage(new GoogleApiError(400, "없는 탭")), false);
  setRetryWait(async () => {});
  try {
    await assert.rejects(() => findSchools({
      token: "test-token",
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.includes("values:batchGet")) return json(503, { error: { message: "backend error" } });
        return fetchImpl(input, init);
      },
    }));
  } finally {
    setRetryWait(wait);
  }
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "시험초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "1357",
  });
  const live = {
    id: "live-check",
    locId: "L1",
    ym: "2026-12",
    checker: "김민지",
    answers: [{ itemId: "1.1.1", mark: "X" as const, memo: "실제", photos: [] }],
    fixNote: "",
    submittedAt: "2026-12-07T01:00:00.000Z",
    status: "제출" as const,
  };
  const trial = { ...live, id: "trial-check", test: true, answers: [{ itemId: "1.1.1", mark: "O" as const, memo: "시험", photos: [] }] };
  await saveChecklists(api, connection.spreadsheetId, [trial, live]);
  const school = await loadSchool(api, connection.spreadsheetId);
  assert.equal(school.checklists.find((row) => row.id === "trial-check")?.test, true);
  assert.equal(school.checklists.find((row) => row.id === "live-check")?.test, false);
  const board = checklistBoard([loc], school.checklists, [], "2026-12");
  assert.equal(board.places[0]?.items.find((row) => row.item.id === "1.1.1")?.answer?.mark, "X");
  const sheet = books.get(connection.spreadsheetId)?.get("체크리스트");
  assert.equal(sheet?.[0]?.[8], "시험");
  const old = sheet?.find((row) => row[0] === "live-check");
  if (old) old.length = 8;
  const legacy = await loadSchool(api, connection.spreadsheetId);
  assert.equal(legacy.checklists.find((row) => row.id === "live-check")?.test, false);
});

test("로그인 범위에는 캘린더가 없고 일정 주소와 반복 규칙은 정해진 형식이다", () => {
  assert.deepEqual(LOGIN_SCOPES, [EMAIL_SCOPE, PROFILE_SCOPE, DRIVE_FILE_SCOPE]);
  assert.equal(LOGIN_SCOPES.includes(CALENDAR_EVENTS_SCOPE), false);
  assert.equal(nextCheckDate(4, "2026-12-03"), "2026-12-04");
  assert.equal(nextCheckDate(4, "2026-12-04"), "2026-12-04");
  assert.equal(nextCheckDate(4, "2026-12-08"), "2027-01-04");
  assert.equal(monthlyRule(4), "RRULE:FREQ=MONTHLY;BYMONTHDAY=4");
  const url = new URL(calendarTemplateUrl({
    schoolName: "현덕초등학교",
    itemName: "소방시설 작동점검",
    date: "2026-12-15",
    appUrl: "https://battlecruse.github.io/school-safety-app/",
    authuser: "admin@school.kr",
  }));
  assert.equal(`${url.origin}${url.pathname}`, "https://calendar.google.com/calendar/render");
  assert.equal(url.searchParams.get("action"), "TEMPLATE");
  assert.equal(url.searchParams.get("text"), "[현덕초등학교] 소방시설 작동점검");
  assert.equal(url.searchParams.get("dates"), "20261215/20261216");
  assert.match(url.searchParams.get("details") || "", /학교안전점검 앱에서 추가한 일정/);
  assert.match(url.searchParams.get("details") || "", /school-safety-app/);
  assert.equal(url.searchParams.get("authuser"), "admin@school.kr");
});

test("캘린더 일정은 두 번 저장해도 중복되지 않고 빈 날짜는 지우며 없는 번호는 표시로 찾는다", async () => {
  const events = new Map<string, { id: string; key: string; body: CalendarBody }>();
  const counts = { insert: 0, patch: 0, remove: 0 };
  let seq = 0;
  const api: CalendarApi = {
    async insert(body) {
      counts.insert += 1;
      seq += 1;
      const id = `evt${seq}`;
      events.set(id, { id, key: body.extendedProperties.private.key, body });
      return id;
    },
    async patch(id, body) {
      counts.patch += 1;
      const found = events.get(id);
      if (!found) return null;
      events.set(id, { id, key: body.extendedProperties.private.key, body });
      return id;
    },
    async remove(id) {
      counts.remove += 1;
      events.delete(id);
    },
    async findByKey(key) {
      for (const event of events.values()) if (event.key === key) return event.id;
      return null;
    },
    async listAppEvents() {
      return [...events.values()].map((event) => ({ id: event.id, key: event.key }));
    },
  };
  const items = buildCalendarItems({
    schoolName: "현덕초등학교",
    checkDay: 4,
    legal: [{ name: "소방시설 작동점검", next: "2026-12-20" }, { name: "가스시설 안전점검", next: "" }],
    appUrl: "https://example.test/app/",
    today: "2026-12-08",
  });
  const first = await reconcileCalendar(api, items, {});
  assert.equal(counts.insert, 2);
  assert.equal(first.updated, 2);
  assert.equal(first.error, "");
  assert.equal(events.get(first.ids["안전점검의 날"] || "")?.body.recurrence?.[0], "RRULE:FREQ=MONTHLY;BYMONTHDAY=4");
  const second = await reconcileCalendar(api, items, first.ids);
  assert.equal(counts.insert, 2);
  assert.equal(counts.patch, 2);
  assert.equal(second.ids["소방시설 작동점검"], first.ids["소방시설 작동점검"]);
  const cleared = items.map((item) => item.key === "소방시설 작동점검" ? { ...item, date: "" } : item);
  const third = await reconcileCalendar(api, cleared, second.ids);
  assert.equal(counts.remove, 1);
  assert.equal(third.ids["소방시설 작동점검"], undefined);
  const fourth = await reconcileCalendar(api, cleared, third.ids);
  assert.equal(counts.remove, 1);
  const realId = third.ids["안전점검의 날"] || "";
  const recovered = await reconcileCalendar(api, cleared, { ...third.ids, "안전점검의 날": "missing" });
  assert.equal(counts.insert, 2);
  assert.equal(recovered.ids["안전점검의 날"], realId);
});

test("캘린더 HTTP는 없는 일정 번호를 표시로 찾아 고친다", async () => {
  const calls: string[] = [];
  const fetchImpl = async (input: string, init?: RequestInit) => {
    calls.push(`${init?.method || "GET"} ${input}`);
    if (input.includes("/events/missing")) return new Response("", { status: 404 });
    if (input.includes("privateExtendedProperty")) return new Response(JSON.stringify({ items: [{ id: "evt-real" }] }), { status: 200 });
    if (init?.method === "PATCH") return new Response(JSON.stringify({ id: "evt-real" }), { status: 200 });
    return new Response("{}", { status: 500 });
  };
  const client = googleCalendarClient("tok", fetchImpl);
  const result = await reconcileCalendar(client, [{
    key: "안전점검의 날",
    summary: "[현덕초등학교] 안전점검의 날",
    date: "2027-01-04",
    description: "학교안전점검 앱에서 추가한 일정\nhttps://example.test/",
    recurrence: ["RRULE:FREQ=MONTHLY;BYMONTHDAY=4"],
  }], { "안전점검의 날": "missing" });
  assert.equal(result.ids["안전점검의 날"], "evt-real");
  assert.equal(result.updated, 1);
  assert.equal(result.error, "");
  assert.ok(calls.some((line) => line.startsWith("PATCH ")));
});

test("넘겨받으면 캘린더 자동 등록이 꺼지고 일정 번호가 비운다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "현덕초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "1357",
  });
  const settings = books.get(connection.spreadsheetId)?.get("설정");
  settings?.push(["캘린더자동등록", "Y", ""], ["캘린더일정ID", JSON.stringify({ "안전점검의 날": "evt-old" }), ""]);
  const loaded = await loadSchool(api, connection.spreadsheetId);
  assert.equal(loaded.settings.calendarSync, true);
  assert.equal(loaded.settings.calendarEventIds["안전점검의 날"], "evt-old");
  const handover = await copySchool(api, connection.spreadsheetId, { email: "kim@happy.school.kr", name: "김민지" }, "2468");
  const copied = await loadSchool(api, handover.connection.spreadsheetId);
  assert.equal(copied.settings.calendarSync, false);
  assert.deepEqual(copied.settings.calendarEventIds, {});
  assert.equal(copied.settings.schoolName, "현덕초등학교");
});

test("날짜를 비우면 저장된 번호가 없어도 표시로 찾아 지운다", async () => {
  const events = new Map<string, { id: string; key: string }>();
  events.set("evt-fire", { id: "evt-fire", key: "소방시설 작동점검" });
  const removed: string[] = [];
  const api: CalendarApi = {
    async insert() { throw new Error("insert"); },
    async patch() { return null; },
    async remove(id) {
      removed.push(id);
      events.delete(id);
    },
    async findByKey(key) {
      for (const event of events.values()) if (event.key === key) return event.id;
      return null;
    },
    async listAppEvents() {
      return [...events.values()];
    },
  };
  const cleared = await reconcileCalendar(api, [{
    key: "소방시설 작동점검",
    summary: "[현덕초등학교] 소방시설 작동점검",
    date: "",
    description: "설명",
  }], {});
  assert.deepEqual(removed, ["evt-fire"]);
  assert.equal(cleared.ids["소방시설 작동점검"], undefined);
  assert.equal(cleared.error, "");
  const again = await reconcileCalendar(api, [{
    key: "소방시설 작동점검",
    summary: "[현덕초등학교] 소방시설 작동점검",
    date: "",
    description: "설명",
  }], cleared.ids);
  assert.deepEqual(removed, ["evt-fire"]);
  assert.equal(again.updated, 0);
});

test("목록에서 빠진 법정 항목 일정은 번호나 앱 표시로 지운다", async () => {
  const events = new Map<string, { id: string; key: string; body?: CalendarBody }>();
  events.set("evt-check", { id: "evt-check", key: "안전점검의 날" });
  events.set("evt-stored", { id: "evt-stored", key: "승강기 안전점검" });
  events.set("evt-listed", { id: "evt-listed", key: "저수조 청소·수질검사" });
  const api: CalendarApi = {
    async insert(body) {
      const id = "evt-new";
      events.set(id, { id, key: body.extendedProperties.private.key, body });
      return id;
    },
    async patch(id, body) {
      const found = events.get(id);
      if (!found) return null;
      events.set(id, { id, key: body.extendedProperties.private.key, body });
      return id;
    },
    async remove(id) { events.delete(id); },
    async findByKey(key) {
      for (const event of events.values()) if (event.key === key) return event.id;
      return null;
    },
    async listAppEvents() {
      return [...events.values()].map((event) => ({ id: event.id, key: event.key }));
    },
  };
  const result = await reconcileCalendar(api, [{
    key: "안전점검의 날",
    summary: "[현덕초등학교] 안전점검의 날",
    date: "2027-01-04",
    description: "설명",
    recurrence: ["RRULE:FREQ=MONTHLY;BYMONTHDAY=4"],
  }], { "안전점검의 날": "evt-check", "승강기 안전점검": "evt-stored" });
  assert.equal(events.has("evt-stored"), false);
  assert.equal(events.has("evt-listed"), false);
  assert.equal(events.has("evt-check"), true);
  assert.equal(result.ids["승강기 안전점검"], undefined);
  assert.equal(result.ids["저수조 청소·수질검사"], undefined);
  assert.equal(result.ids["안전점검의 날"], "evt-check");
  assert.equal(result.error, "");
});

test("저장된 일정은 종일로 옮기고 410이면 새로 만들며 목록이 멈춰도 끝난다", async () => {
  const bodies: CalendarBody[] = [];
  const fetchImpl = async (input: string, init?: RequestInit) => {
    const method = init?.method || "GET";
    const id = decodeURIComponent(input).split("/events/")[1]?.split("?")[0] || "";
    if (method === "PATCH" && id === "k37ajlnn92b1kkefu3c1kts80s") {
      bodies.push(JSON.parse(String(init.body)) as CalendarBody);
      return new Response(JSON.stringify({ id }), { status: 200 });
    }
    if (method === "PATCH" && id === "gone-id") return new Response("", { status: 410 });
    if (method === "POST") return new Response(JSON.stringify({ id: "new-fire" }), { status: 200 });
    if (method === "GET") return new Response(JSON.stringify({ items: [] }), { status: 200 });
    return new Response("{}", { status: 500 });
  };
  const client = googleCalendarClient("tok", fetchImpl);
  const item = {
    key: "소방시설 작동점검",
    summary: "[테스트초_그록점검] 소방시설 작동점검",
    date: "2027-01-15",
    description: "학교안전점검 앱에서 추가한 일정",
  };
  const moved = await reconcileCalendar(client, [item], { "소방시설 작동점검": "k37ajlnn92b1kkefu3c1kts80s" });
  assert.equal(moved.ids["소방시설 작동점검"], "k37ajlnn92b1kkefu3c1kts80s");
  assert.equal(moved.error, "");
  assert.equal(bodies[0]?.start.date, "2027-01-15");
  assert.equal(bodies[0]?.end.date, "2027-01-16");
  const replaced = await reconcileCalendar(client, [item], { "소방시설 작동점검": "gone-id" });
  assert.equal(replaced.ids["소방시설 작동점검"], "new-fire");
  assert.equal(replaced.error, "");
  let listed = false;
  const hanging: CalendarApi = {
    async insert() { throw new Error("insert"); },
    async patch(_id, body) {
      bodies.push(body);
      return "k37ajlnn92b1kkefu3c1kts80s";
    },
    async remove() { throw new Error("remove"); },
    async findByKey() { throw new Error("find"); },
    async listAppEvents() {
      listed = true;
      return new Promise(() => {});
    },
  };
  const started = Date.now();
  const hung = await reconcileCalendar(hanging, [{ ...item, date: "2027-01-20" }], { "소방시설 작동점검": "k37ajlnn92b1kkefu3c1kts80s" }, undefined, { listTimeoutMs: 30 });
  assert.equal(listed, true);
  assert.ok(Date.now() - started < 1000);
  assert.equal(hung.ids["소방시설 작동점검"], "k37ajlnn92b1kkefu3c1kts80s");
  assert.equal(bodies.at(-1)?.start.date, "2027-01-20");
  assert.equal(bodies.at(-1)?.end.date, "2027-01-21");
  const denied: CalendarApi = {
    async insert() { return "should-not"; },
    async patch() { throw new Error("calendar-auth"); },
    async remove() { return undefined; },
    async findByKey() { return null; },
    async listAppEvents() { return []; },
  };
  await assert.rejects(reconcileCalendar(denied, [item], { "소방시설 작동점검": "old" }));
  assert.equal(isCalendarAuthError(new Error("calendar-auth")), true);
  assert.equal(isCalendarAuthFailure(401), true);
  assert.equal(isCalendarAuthFailure(403, "insufficientPermissions"), true);
  assert.equal(isCalendarAuthFailure(403, "rateLimitExceeded"), false);
  assert.equal(isCalendarAuthFailure(403, ""), false);
  const kept = withCalendarEventIds({ schoolName: "테스트초", checkDay: 4, calendarEventIds: { "안전점검의 날": "old" } }, { "안전점검의 날": "new" });
  assert.equal(kept.schoolName, "테스트초");
  assert.equal(kept.checkDay, 4);
  assert.equal(kept.calendarEventIds["안전점검의 날"], "new");
  const patchedIds: string[] = [];
  const mixedFetch = async (input: string, init?: RequestInit) => {
    const method = init?.method || "GET";
    if (method === "GET") return new Response(JSON.stringify({ items: [] }), { status: 200 });
    if (method === "PATCH" && input.includes("rate-id")) {
      patchedIds.push("rate-id");
      return new Response(JSON.stringify({ error: { errors: [{ reason: "rateLimitExceeded" }] } }), { status: 403 });
    }
    if (method === "PATCH" && input.includes("ok-id")) {
      patchedIds.push("ok-id");
      const body = JSON.parse(String(init?.body)) as CalendarBody;
      assert.equal(body.start.date, "2027-01-20");
      return new Response(JSON.stringify({ id: "ok-id" }), { status: 200 });
    }
    return new Response("{}", { status: 500 });
  };
  const partial = await reconcileCalendar(googleCalendarClient("tok", mixedFetch), [
    { key: "소방시설 작동점검", summary: "[테스트초] 소방시설 작동점검", date: "2027-01-15", description: "설명" },
    { key: "가스시설 안전점검", summary: "[테스트초] 가스시설 안전점검", date: "2027-01-20", description: "설명" },
  ], { "소방시설 작동점검": "rate-id", "가스시설 안전점검": "ok-id" });
  assert.deepEqual(patchedIds, ["rate-id", "ok-id"]);
  assert.equal(partial.ids["소방시설 작동점검"], "rate-id");
  assert.equal(partial.ids["가스시설 안전점검"], "ok-id");
  assert.equal(partial.error, CALENDAR_FAIL);
});

test("캘린더 저장은 세대가 그대로인 새 설정을 옛 스냅샷으로 덮지 않는다", async () => {
  type Row = { schoolName: string; calendarEventIds?: Record<string, string> };
  const ids = { "안전점검의 날": "new" };
  const run = async (when: "persist" | "save", next: (row: Row) => Row) => {
    let generation = 2;
    let current: Row = { schoolName: "옛학교", calendarEventIds: { "안전점검의 날": "old" } };
    let swapped = false;
    const sheet: Row[] = [];
    await saveCalendarIds({
      ids,
      read: () => ({ settings: current, generation }),
      persist: async (settings) => {
        current = settings;
        generation += 1;
        const written = generation;
        if (when === "persist" && !swapped) {
          swapped = true;
          current = next(current);
        }
        return written;
      },
      save: async (settings) => {
        sheet.push(settings);
        if (when === "save" && !swapped) {
          swapped = true;
          current = next(current);
        }
      },
    });
    return { current, sheet };
  };
  const beforeSave = await run("persist", () => ({ schoolName: "새학교", calendarEventIds: { "안전점검의 날": "old" } }));
  assert.equal(beforeSave.sheet.length, 1);
  assert.equal(beforeSave.sheet[0]?.schoolName, "새학교");
  assert.equal(beforeSave.sheet[0]?.calendarEventIds?.["안전점검의 날"], "new");
  assert.equal(beforeSave.current.schoolName, "새학교");
  const duringSave = await run("save", () => ({ schoolName: "새학교", calendarEventIds: { "안전점검의 날": "new" } }));
  assert.equal(duringSave.sheet.at(-1)?.schoolName, "새학교");
  assert.equal(duringSave.current.schoolName, "새학교");
  assert.equal(duringSave.current.calendarEventIds?.["안전점검의 날"], "new");
  const appSource = readFileSync(new URL("../src/components/app.tsx", import.meta.url), "utf8");
  const applyBody = appSource.slice(appSource.indexOf("const apply = useCallback"), appSource.indexOf("const pullLatest = useCallback"));
  assert.match(applyBody, /settingsEpoch\.current \+= 1/);
  const reflectBody = appSource.slice(appSource.indexOf("const reflectCalendar = useCallback"), appSource.indexOf("const noteAdmin = useCallback"));
  assert.match(reflectBody, /saveCalendarIds\(/);
  assert.equal(reflectBody.includes("settingsEpoch.current !== epoch"), false);
});

test("캘린더 403은 메시지와 상세의 권한 부족만 다시 받고, 목록 실패는 남은 일정을 계속한다", async () => {
  const fire = { key: "소방시설 작동점검", summary: "[테스트초] 소방시설 작동점검", date: "2027-01-15", description: "설명" };
  const gas = { key: "가스시설 안전점검", summary: "[테스트초] 가스시설 안전점검", date: "2027-01-20", description: "설명" };
  const permission = {
    error: {
      code: 403,
      message: "Request had insufficient authentication scopes.",
      status: "PERMISSION_DENIED",
      details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
    },
  };
  assert.match(calendarErrorText(permission), /ACCESS_TOKEN_SCOPE_INSUFFICIENT/);
  assert.equal(isCalendarAuthFailure(403, calendarErrorText(permission)), true);
  assert.equal(isCalendarAuthFailure(403, calendarErrorText({ error: { message: "Insufficient Permission" } })), true);
  assert.equal(isCalendarAuthFailure(403, calendarErrorText({ error: { message: "User Rate Limit Exceeded", status: "RESOURCE_EXHAUSTED" } })), false);
  assert.equal(isCalendarAuthFailure(403, calendarErrorText({ error: { status: "PERMISSION_DENIED", message: "The caller does not have permission" } })), false);
  let patches = 0;
  const scoped = googleCalendarClient("tok", async (_input, init) => {
    if ((init?.method || "GET") === "PATCH") {
      patches += 1;
      return new Response(JSON.stringify(permission), { status: 403, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ items: [] }), { status: 200 });
  });
  await assert.rejects(
    reconcileCalendar(scoped, [fire, gas], { "소방시설 작동점검": "evt-a", "가스시설 안전점검": "evt-b" }),
    (error: unknown) => error instanceof Error && error.message === "calendar-auth",
  );
  assert.equal(patches, 1);
  const messageOnly = googleCalendarClient("tok", async (_input, init) => {
    if ((init?.method || "GET") === "GET") return new Response(JSON.stringify({ items: [] }), { status: 200 });
    return new Response(JSON.stringify({ error: { code: 403, message: "Insufficient Permission" } }), { status: 403 });
  });
  await assert.rejects(
    reconcileCalendar(messageOnly, [fire], { "소방시설 작동점검": "evt-a" }),
    (error: unknown) => error instanceof Error && error.message === "calendar-auth",
  );
  const patched: string[] = [];
  const rate = googleCalendarClient("tok", async (input, init) => {
    const method = init?.method || "GET";
    if (method === "GET") return new Response(JSON.stringify({ items: [] }), { status: 200 });
    if (method === "PATCH" && input.includes("rate-id")) {
      patched.push("rate-id");
      return new Response(JSON.stringify({ error: { message: "User Rate Limit Exceeded", status: "RESOURCE_EXHAUSTED" } }), { status: 403 });
    }
    if (method === "PATCH" && input.includes("ok-id")) {
      patched.push("ok-id");
      return new Response(JSON.stringify({ id: "ok-id" }), { status: 200 });
    }
    if (method === "PATCH" && input.includes("forbidden-id")) {
      patched.push("forbidden-id");
      return new Response(JSON.stringify({ error: { status: "PERMISSION_DENIED", message: "The caller does not have permission" } }), { status: 403 });
    }
    return new Response("{}", { status: 500 });
  });
  const partial = await reconcileCalendar(rate, [
    fire,
    gas,
    { key: "전기시설 안전점검", summary: "[테스트초] 전기시설 안전점검", date: "2027-01-22", description: "설명" },
  ], { "소방시설 작동점검": "rate-id", "가스시설 안전점검": "ok-id", "전기시설 안전점검": "forbidden-id" });
  assert.deepEqual(patched, ["rate-id", "ok-id", "forbidden-id"]);
  assert.equal(partial.error, CALENDAR_FAIL);
  assert.equal(partial.ids["가스시설 안전점검"], "ok-id");
  const calls: string[] = [];
  const listed = await reconcileCalendar({
    async insert(body) {
      calls.push(`insert:${body.extendedProperties.private.key}`);
      return "created-id";
    },
    async patch(id) {
      calls.push(`patch:${id}`);
      if (id === "gone-id") return null;
      return id;
    },
    async remove(id) {
      calls.push(`remove:${id}`);
    },
    async findByKey() {
      calls.push("find");
      return null;
    },
    async listAppEvents() {
      throw new Error("calendar");
    },
  }, [fire, gas, { key: "전기시설 안전점검", summary: "[테스트초] 전기시설 안전점검", date: "2027-01-22", description: "설명" }], {
    "소방시설 작동점검": "kept-id",
    "전기시설 안전점검": "gone-id",
    "없어진 점검": "stale-id",
  }, { schoolId: "sheet-a", schoolName: "테스트초" });
  assert.equal(listed.error, CALENDAR_FAIL);
  assert.ok(calls.includes("patch:kept-id"));
  assert.equal(calls.includes("insert:가스시설 안전점검"), false);
  assert.equal(calls.includes("find"), false);
  assert.ok(calls.includes("insert:전기시설 안전점검"));
  assert.ok(calls.includes("remove:stale-id"));
  assert.equal(listed.ids["가스시설 안전점검"], undefined);
  assert.equal(listed.ids["전기시설 안전점검"], "created-id");
  assert.equal(listed.ids["없어진 점검"], undefined);
  const timeoutCalls: string[] = [];
  const timed = await reconcileCalendar({
    async insert() {
      timeoutCalls.push("insert");
      return "should-not";
    },
    async patch(id) {
      return id;
    },
    async remove(id) {
      timeoutCalls.push(`remove:${id}`);
    },
    async findByKey() {
      return null;
    },
    async listAppEvents() {
      return new Promise(() => {});
    },
  }, [fire, gas], { "소방시설 작동점검": "kept-id", "없어진 점검": "stale-id" }, undefined, { listTimeoutMs: 20 });
  assert.equal(timeoutCalls.includes("insert"), false);
  assert.equal(timeoutCalls.includes("remove:stale-id"), false);
  assert.equal(timed.ids["소방시설 작동점검"], "kept-id");
  assert.equal(timed.ids["없어진 점검"], "stale-id");
});

test("캘린더에서 이미 없는 일정 410은 지운 것으로 본다", async () => {
  const deleted: string[] = [];
  const fetchImpl = async (input: string, init?: RequestInit) => {
    const decoded = decodeURIComponent(input);
    if (init?.method === "DELETE") {
      deleted.push(input);
      return new Response("", { status: 410 });
    }
    if (decoded.includes("key=")) return new Response(JSON.stringify({ items: [{ id: "evt-cleared" }] }), { status: 200 });
    if (decoded.includes("privateExtendedProperty")) {
      return new Response(JSON.stringify({
        items: [{ id: "evt-gone", extendedProperties: { private: { app: "school-safety", key: "없어진 점검" } } }],
      }), { status: 200 });
    }
    return new Response("{}", { status: 500 });
  };
  const client = googleCalendarClient("tok", fetchImpl);
  await client.remove("already-gone");
  const result = await reconcileCalendar(client, [{
    key: "소방시설 작동점검",
    summary: "[현덕초등학교] 소방시설 작동점검",
    date: "",
    description: "설명",
  }], {});
  assert.equal(result.error, "");
  assert.equal(result.ids["소방시설 작동점검"], undefined);
  assert.equal(result.ids["없어진 점검"], undefined);
  assert.ok(deleted.some((url) => url.includes("evt-cleared")));
  assert.ok(deleted.some((url) => url.includes("evt-gone")));
});

test("비운 날짜의 중복 일정은 지우고 다른 학교 일정은 남긴다", async () => {
  const events = new Map<string, { id: string; key: string; school?: string; summary?: string }>();
  events.set("ours-1", { id: "ours-1", key: "소방시설 작동점검", school: "sheet-a", summary: "[현덕초등학교] 소방시설 작동점검" });
  events.set("ours-2", { id: "ours-2", key: "소방시설 작동점검", school: "sheet-a", summary: "[현덕초등학교] 소방시설 작동점검" });
  events.set("legacy", { id: "legacy", key: "가스시설 안전점검", summary: "[현덕초등학교] 가스시설 안전점검" });
  events.set("other", { id: "other", key: "소방시설 작동점검", school: "sheet-b", summary: "[다른초등학교] 소방시설 작동점검" });
  events.set("other-legacy", { id: "other-legacy", key: "가스시설 안전점검", summary: "[다른초등학교] 가스시설 안전점검" });
  const api: CalendarApi = {
    async insert(body) {
      const id = "evt-new";
      events.set(id, { id, key: body.extendedProperties.private.key, school: body.extendedProperties.private.school, summary: body.summary });
      return id;
    },
    async patch(id, body) {
      const found = events.get(id);
      if (!found) return null;
      events.set(id, { id, key: body.extendedProperties.private.key, school: body.extendedProperties.private.school, summary: body.summary });
      return id;
    },
    async remove(id) { events.delete(id); },
    async findByKey() { return "other"; },
    async listAppEvents() {
      return [...events.values()];
    },
  };
  const scope = { schoolId: "sheet-a", schoolName: "현덕초등학교" };
  const cleared = await reconcileCalendar(api, [{
    key: "소방시설 작동점검",
    summary: "[현덕초등학교] 소방시설 작동점검",
    date: "",
    description: "설명",
  }, {
    key: "안전점검의 날",
    summary: "[현덕초등학교] 안전점검의 날",
    date: "2027-01-04",
    description: "설명",
  }], { "소방시설 작동점검": "ours-1" }, scope);
  assert.equal(events.has("ours-1"), false);
  assert.equal(events.has("ours-2"), false);
  assert.equal(events.has("legacy"), false);
  assert.equal(events.has("other"), true);
  assert.equal(events.has("other-legacy"), true);
  assert.equal(cleared.ids["소방시설 작동점검"], undefined);
  assert.equal(cleared.ids["안전점검의 날"], "evt-new");
  assert.equal(events.get("evt-new")?.school, "sheet-a");
  assert.equal(cleared.error, "");
});

test("일정 삭제가 실패하면 일정 번호를 남긴다", async () => {
  const api: CalendarApi = {
    async insert() { throw new Error("insert"); },
    async patch() { return null; },
    async remove() { throw new Error("calendar"); },
    async findByKey() { return "evt-1"; },
    async listAppEvents() { return [{ id: "evt-1", key: "소방시설 작동점검", summary: "[현덕초등학교] 소방시설 작동점검" }]; },
  };
  const result = await reconcileCalendar(api, [{
    key: "소방시설 작동점검",
    summary: "[현덕초등학교] 소방시설 작동점검",
    date: "",
    description: "설명",
  }], { "소방시설 작동점검": "evt-1" });
  assert.equal(result.ids["소방시설 작동점검"], "evt-1");
  assert.equal(result.error, CALENDAR_FAIL);
});

test("캘린더는 워크스페이스 도메인이 있는 학교 계정에서만 켠다", () => {
  const school = profileFromUserInfo({ email: "Kim@Happy.School.kr", name: "김민지", hd: "happy.school.kr" });
  assert.equal(school.email, "kim@happy.school.kr");
  assert.equal(school.hd, "happy.school.kr");
  assert.equal(isSchoolGoogleAccount(school), true);
  assert.equal(isSchoolGoogleAccount(profileFromUserInfo({ email: "a@hyunduk-e.goept.kr", hd: "hyunduk-e.goept.kr" })), true);
  assert.equal(isSchoolGoogleAccount(profileFromUserInfo({ email: "a@other.school.kr", hd: " other.school.kr " })), true);
  const personal = profileFromUserInfo({ email: "safety.admin@gmail.com", name: "김민지" });
  assert.equal(personal.hd, "");
  assert.equal(isSchoolGoogleAccount(personal), false);
  assert.equal(isSchoolGoogleAccount(profileFromUserInfo({ email: "a@googlemail.com", hd: "" })), false);
  assert.equal(isSchoolGoogleAccount(profileFromUserInfo({ email: "a@gmail.com", hd: "gmail.com" })), false);
  assert.equal(isSchoolGoogleAccount(profileFromUserInfo({ email: "a@googlemail.com", hd: "googlemail.com" })), false);
  assert.equal(isSchoolGoogleAccount(null), false);
  assert.equal(calendarSyncActive(true, school), true);
  assert.equal(calendarSyncActive(true, personal), false);
  assert.equal(calendarSyncActive(false, school), false);
  const demoSchool = demoUserForQuery({ email: "safety.admin@gmail.com", hd: "demo-school.kr" }, new URLSearchParams("demo=1"));
  const demoPersonal = demoUserForQuery({ email: "safety.admin@gmail.com", hd: "demo-school.kr" }, new URLSearchParams("demo=1&demoAccount=personal"));
  assert.equal(demoSchool.hd, "demo-school.kr");
  assert.equal(isSchoolGoogleAccount(demoSchool), true);
  assert.equal(demoPersonal.hd, "");
  assert.equal(calendarSyncActive(true, demoPersonal), false);
});

test("조용한 캘린더 권한 갱신이 실패하면 자동 등록을 끈다", () => {
  const next = disableCalendarSync({
    calendarSync: true,
    calendarEventIds: { "안전점검의 날": "evt-1" },
    schoolName: "현덕초등학교",
  });
  assert.equal(next.calendarSync, false);
  assert.equal(next.calendarEventIds["안전점검의 날"], "evt-1");
  assert.equal(next.schoolName, "현덕초등학교");
  assert.equal(CALENDAR_DENIED, "캘린더 권한을 받지 못했어요. 대신 일정 옆 「캘린더에 추가」 버튼을 써 주세요.");
});

test("점검자 이름, 사용 금지, 처리 순서, 분야, 담당 장소, 처리 방법 수를 맞춘다", () => {
  const people = [
    { name: "김민지", email: "safety.admin@gmail.com", fields: "전체", phone: "01012341234" },
    { name: "최도윤", email: "choi@happy.school.kr", fields: "전기·가스", phone: "01022223456" },
    { name: "이하은", email: "lee@happy.school.kr", fields: "설비", phone: "01077779012" },
    { name: "박서준", email: "park@happy.school.kr", fields: "건축·소방", phone: "01055555678" },
  ];
  const now = Date.parse("2026-12-08T00:00:00.000Z");
  assert.equal(savedCheckerName(people, "최도윤", String(now + CHECKER_MEMORY_MS), now), "최도윤");
  assert.equal(savedCheckerName(people, "최도윤", String(now), now), "");
  assert.equal(savedCheckerName(people, "없는사람", String(now + 1000), now), "");
  assert.equal(savedCheckerName(people, "최도윤", "", now), "");

  const science = blankLocation({ id: "L005", place: "과학실", owner: "최도윤", ownerEmail: "choi@happy.school.kr", fields: "전기·가스" });
  const power = blankLocation({ id: "L008", place: "전기실", owner: "최도윤", ownerEmail: "choi@happy.school.kr", fields: "전기" });
  const kitchen = blankLocation({ id: "L006", place: "급식실", owner: "이하은", ownerEmail: "lee@happy.school.kr", fields: "설비" });
  const spare = blankLocation({ id: "L099", place: "창고", owner: "", fields: "전기" });
  const places = [science, power, kitchen, spare];
  const choi = people[1];
  assert.deepEqual(assignedPlaceIds(places, choi, "2026-12-08"), ["L005", "L008", "L099"]);
  assert.deepEqual(dutyGroups(places, people, "2026-12-08").find((group) => group.name === "최도윤")?.placeIds, ["L005", "L008", "L099"]);
  assert.equal(assignedPlaceIds(places, choi, "2026-12-08").includes("L006"), false);
  const covered = blankLocation({ id: "L010", place: "운동장", owner: "정하늘", deputy: "최도윤", deputyStart: "2026-12-01", deputyEnd: "2026-12-31" });
  assert.deepEqual(assignedPlaceIds([covered], choi, "2026-12-08"), ["L010"]);
  assert.deepEqual(assignedPlaceIds([covered], { name: "정하늘", email: "", fields: "교외시설" }, "2026-12-08"), []);

  const custom = { ...sampleFault("custom"), locId: "", location: "본관 뒤 자전거 보관대", urgent: true, field: "건축" };
  const named = { ...sampleFault("named"), locId: "L005", location: "과학실", urgent: true };
  const closed = { ...sampleFault("closed", "완료"), locId: "", location: "창고 옆", urgent: true };
  assert.deepEqual(bannedPlaceNames([science], [custom, named, closed]), ["과학실", "본관 뒤 자전거 보관대"]);

  const faults = [
    { ...sampleFault("done-new", "완료"), at: "2026-12-03T00:00:00.000Z", doneAt: "2026-12-08T00:00:00.000Z" },
    { ...sampleFault("done-old", "완료"), at: "2026-12-01T00:00:00.000Z", doneAt: "2026-12-02T00:00:00.000Z" },
    { ...sampleFault("watch"), at: "2026-12-02T00:00:00.000Z", guideItemId: "1.1.1", urgent: false },
    { ...sampleFault("bad-new"), at: "2026-12-04T00:00:00.000Z", guideItemId: "1.1.2", urgent: false },
    { ...sampleFault("bad-old"), at: "2026-12-01T00:00:00.000Z", guideItemId: "1.1.2", urgent: false },
    { ...sampleFault("hot"), at: "2026-12-05T00:00:00.000Z", urgent: true },
  ];
  const lists = [{ answers: [{ itemId: "1.1.1", mark: "T" }, { itemId: "1.1.2", mark: "X" }] }];
  const order = sortFaultQueue(faults, (row) => checklistMark(row.guideItemId || "", lists)).map((row) => row.id);
  assert.deepEqual(order, ["hot", "bad-old", "bad-new", "watch", "done-new", "done-old"]);

  assert.equal(faultFieldName("건축물", "3.3.1"), "소방");
  assert.equal(faultFieldName("건축물", ""), "건축");
  assert.equal(faultFieldName("교실"), "건축");
  assert.equal(faultFieldName("전체", "", "양호"), "전체");
  assert.equal(faultFieldName("전기", "3.3.1"), "전기");
  assert.ok(FIELDS.includes(chartField("없는분야") as (typeof FIELDS)[number]));
  const counted = fieldChartCounts([
    { field: "건축물", guideItemId: "3.3.1" },
    { field: "교실" },
    { field: "전기" },
    { field: "전체" },
  ]);
  assert.equal(counted.reduce((sum, row) => sum + row.n, 0), 4);
  assert.equal(counted.find((row) => row.field === "소방")?.n, 1);
  assert.equal(counted.find((row) => row.field === "건축")?.n, 2);
  assert.equal(counted.find((row) => row.field === "전기")?.n, 1);

  const building = blankLocation({ id: "L020", place: "본관", guideArea: "건축물", owner: "" });
  const planned = planChecklistFaults({
    existing: [],
    loc: building,
    locationText: "본관",
    ym: "2026-12",
    checker: "김민지",
    fixNote: "",
    answers: [{ itemId: "3.3.1", mark: "X", memo: "소화기", photos: [] }],
    now: "2026-12-08T00:00:00.000Z",
    test: false,
    people,
  });
  assert.equal(planned.create[0]?.field, "소방");
  assert.equal(planned.create[0]?.owner, "박서준");
  assert.equal(dutyOwner(science, "전기", people).owner, "최도윤");

  const chips = methodChipCounts([
    { method: "" },
    { method: "자체 조치" },
    { method: "업체 수리" },
    { method: "교육청 요청" },
    { method: "예산 필요" },
  ]);
  assert.equal(chips[""], 5);
  assert.equal(chips.self, 2);
  assert.equal(chips.office, 1);
  assert.equal(chips.open, 2);

  const queue = [
    { status: "접수", method: "" },
    { status: "수리중", method: "자체 조치" },
    { status: "완료", method: "" },
  ];
  const openChips = methodChipCounts(faultsForStatusView(queue, "open"));
  assert.equal(openChips[""], 2);
  assert.equal(openChips.open, 1);
  assert.equal(openChips.self, 1);
  const doneChips = methodChipCounts(faultsForStatusView(queue, "done"));
  assert.equal(doneChips[""], 1);
  assert.equal(doneChips.open, 1);
  const allChips = methodChipCounts(faultsForStatusView(queue, "all"));
  assert.equal(allChips[""], 3);
  assert.equal(allChips.open, 2);
  assert.equal(allChips[""], openChips[""] + doneChips[""]);
});

test("안전점검의 날은 1~28로 맞추고 QR 인쇄는 시트만 보여 준다", () => {
  assert.equal(clampCount("31", 1, 28, 4), 28);
  assert.equal(clampCount("0", 1, 28, 4), 1);
  assert.equal(clampCount("", 1, 28, 4), 1);
  assert.equal(clampCount("abc", 1, 28, 4), 4);
  assert.equal(clampCount("15", 1, 28, 4), 15);
  assert.equal(clampCount("28.4", 1, 28, 4), 28);
  assert.equal(placeDialogTitle(true), "장소 추가");
  assert.equal(placeDialogTitle(false), "장소 수정");
  assert.ok(blankLocation({ place: "" }).id);
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  const print = css.slice(css.indexOf("@media print"));
  assert.match(print, /#qrView\s*\{[^}]*display:\s*block/);
  assert.match(print, /#qrView \.qr-grid\s*\{[^}]*display:\s*table/);
  assert.match(print, /#qrView tr\s*\{[^}]*break-inside:\s*avoid[^}]*page-break-inside:\s*avoid/);
  assert.match(print, /#qrView \.qr-card\s*\{[^}]*display:\s*table-cell/);
  assert.doesNotMatch(print, /inline-block/);
  assert.doesNotMatch(print, /visibility:\s*hidden/);
  assert.match(css, /\.qr-cell p\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /\.qr-cell img[^}]*width:\s*100%/);
  assert.match(css, /@media \(min-width: 1024px\)[\s\S]*\.wbar\s*\{[^}]*bottom:\s*0[^}]*background:\s*var\(--bg\)/);
  assert.match(css, /@media \(min-width: 900px\) and \(max-width: 1023px\)[\s\S]*\.wbar\s*\{[^}]*background:\s*var\(--bg\)/);
});

test("새 장소는 없는 id면 뒤에 붙고 있는 장소는 그 자리에서 바뀐다", () => {
  const existing = [{ id: "L1", place: "가" }, { id: "L2", place: "나" }];
  const added = mergeLocations(existing, { id: "L3", place: "다" });
  assert.deepEqual(added.map((row) => row.id), ["L1", "L2", "L3"]);
  const edited = mergeLocations(added, { id: "L2", place: "나동" });
  assert.equal(edited.length, 3);
  assert.equal(edited[1]?.place, "나동");
  assert.equal(mergeLocations(existing, { id: "", place: "빈" }).at(-1)?.place, "빈");
});

test("긴 표 행은 글자 줄 사이에서 페이지가 나뉜다", () => {
  const lines = Array.from({ length: 40 }, (_, index) => ({ top: 406 + index * 20, bottom: 424 + index * 20 }));
  const cuts = pageBreaks(1500, 500, [{ top: 400, bottom: 1300, lines }]);
  assert.equal(cuts[0], 0);
  assert.ok(cuts[1] && cuts[1] > 400 && cuts[1] < 500);
  for (const cut of cuts) {
    for (const line of lines) assert.equal(line.top < cut - 0.5 && line.bottom > cut + 0.5, false);
  }
  assert.deepEqual(pageBreaks(800, 500, [{ top: 0, bottom: 800 }]), [0, 500]);
});

test("긴 칸 글은 높이에 맞게 나뉘고 글자가 빠지지 않는다", () => {
  const text = "가나다라마바사아자차";
  const parts = splitFittedText(text, (sample) => sample.length <= 4);
  assert.deepEqual(parts, ["가나다라", "마바사아", "자차"]);
  assert.equal(parts.join(""), text);
  assert.deepEqual(takeFit("abc", (sample) => sample.length <= 2), { take: "ab", rest: "c" });
  assert.deepEqual(takeFit("abc", () => true), { take: "abc", rest: "" });
  assert.deepEqual(takeFit("abc", () => false), { take: "a", rest: "bc" });
  assert.deepEqual(takeFit("", () => true), { take: "", rest: "" });
  assert.deepEqual(takeFit("긴 글 시험", (sample) => sample.length <= 5), { take: "긴 글", rest: "시험" });
  assert.deepEqual(takeFit("하나 둘 셋", (sample) => sample.length <= 4), { take: "하나 둘", rest: "셋" });
  assert.deepEqual(takeFit("첫째줄\n둘째줄", (sample) => sample.length <= 5), { take: "첫째줄", rest: "둘째줄" });
  assert.deepEqual(splitFittedText("하나 둘 셋 넷 다섯", (sample) => sample.length <= 5), ["하나 둘", "셋 넷", "다섯"]);
  const sized = chunkHeights(300, 900, 16);
  assert.equal(sized.later, 884);
  assert.equal(sized.first, 284);
  const full = chunkHeights(40, 900, 16);
  assert.equal(full.first, full.later);
  assert.ok(full.later > 800);
  assert.ok(splitPassLimit(9) >= 9 * 4);
  assert.ok(splitPassLimit(20) > splitPassLimit(9));
  assert.equal(shrinkStep(80, 80), "keep");
  assert.equal(shrinkStep(80, 64), "keep");
  assert.equal(shrinkStep(80, 96), "undo");
});

test("화면 이동은 관리자 세션을 지우지 않는다", () => {
  const source = readFileSync(new URL("../src/lib/screen-history.ts", import.meta.url), "utf8");
  assert.equal(source.includes("sessionStorage"), false);
  assert.equal(source.includes("adminUntil"), false);
  assert.equal(source.includes("leaveAdmin"), false);
  const facility = readFileSync(new URL("../src/components/facility.tsx", import.meta.url), "utf8");
  const pop = facility.slice(facility.indexOf("subscribeScreen((screen)"), facility.indexOf("commitScreen({"));
  assert.equal(pop.includes("leaveAdmin"), false);
  assert.equal(adminSessionActive(null, 1000), false);
  assert.equal(adminSessionActive("nope", 1000), false);
  assert.equal(adminSessionActive("999", 1000), false);
  assert.equal(adminSessionActive("1000", 1000), false);
  assert.equal(adminSessionActive("5000", 1000), true);
  const appSource = readFileSync(new URL("../src/components/app.tsx", import.meta.url), "utf8");
  for (const mark of ["const leaveDemo", "const connectJoin", "logout: () =>", "disconnect: async", "leaveAdmin: () =>"]) {
    const start = appSource.indexOf(mark);
    assert.ok(start >= 0, mark);
    const next = appSource.indexOf("\n  const ", start + mark.length);
    const slice = appSource.slice(start, next > start ? next : start + 1800);
    assert.match(slice, /clearAdminUntil/);
  }
  assert.match(appSource, /adminRestored/);
  const disconnectAt = appSource.indexOf("disconnect: async");
  const disconnectSlice = appSource.slice(disconnectAt, disconnectAt + 1600);
  assert.match(disconnectSlice, /browserDisconnectPlan/);
  assert.match(disconnectSlice, /clearToken/);
  assert.match(disconnectSlice, /writeConnection\(null\)/);
  assert.match(disconnectSlice, /clearAdminUntil/);
  assert.equal(disconnectSlice.includes("reconcileCalendar"), false);
  assert.equal(disconnectSlice.includes("trashOld"), false);
  assert.equal(facility.includes("이 브라우저에서 학교 연결 끊기"), true);
  assert.equal(facility.includes("app.disconnect()"), true);
  const entry = readFileSync(new URL("../src/components/entry-views.tsx", import.meta.url), "utf8");
  assert.equal(entry.includes("이 브라우저에서 학교 연결 끊기"), true);
  const plan = browserDisconnectPlan();
  assert.equal(plan.phase, "welcome");
  assert.equal(plan.clearConnection, true);
  assert.equal(plan.clearTokens, true);
  assert.equal(plan.clearAdminSession, true);
  assert.equal(plan.keepDriveRecords, true);
  assert.equal(plan.keepCalendarEvents, true);
  const store = new Map<string, string>([
    [CONNECTION_KEY, "{\"spreadsheetId\":\"sheet\"}"],
    [TOKEN_STORE_KEY, "{\"accessToken\":\"tok\"}"],
    [LOGIN_HINT_KEY, "teacher@school.test"],
  ]);
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
  if (plan.clearLoginHint) clearLoginHint(storage);
  if (plan.clearConnection) storage.removeItem(CONNECTION_KEY);
  if (plan.clearTokens) storage.removeItem(TOKEN_STORE_KEY);
  assert.equal(storage.getItem(CONNECTION_KEY), null);
  assert.equal(storage.getItem(TOKEN_STORE_KEY), null);
  assert.equal(storage.getItem(LOGIN_HINT_KEY), null);
});

test("화면 기록은 같은 화면을 다시 쌓지 않고 완료는 지금 칸을 바꾼다", () => {
  const home = {
    tab: "home", adm: "dash", mode: "fault", step: 0, done: false, openId: "", hintId: "", fold: "",
    formGuide: false, guide: false, manual: false, name: false, pin: false, qr: false, loc: false, ask: false, confirm: false,
  } satisfies AppScreen;
  const step = { ...home, tab: "report", step: 2 };
  const again = commitStack([home], home);
  assert.equal(again.op, "same");
  const opened = commitStack([home], step);
  assert.equal(opened.op, "push");
  assert.equal(opened.stack.length, 2);
  const finished = commitStack(opened.stack, { ...step, done: true });
  assert.equal(finished.op, "replace");
  assert.equal(finished.stack.length, 2);
  assert.equal(finished.stack[1]?.done, true);
  const recorded = historyRecord([home], { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: "page" }, safety: [] });
  assert.equal(recorded.__NA, true);
  assert.deepEqual(recorded.__PRIVATE_NEXTJS_INTERNALS_TREE, { tree: "page" });
  assert.equal(recorded.safety[0]?.tab, "home");
});

test("법정점검 예정일은 확정된 2000–2100년 날짜만 저장하고 마지막 값만 쓴다", () => {
  const partial = legalDateVerdict("0002-01-10");
  const typed = legalDateVerdict("0027-01-10");
  assert.equal(partial.commit, false);
  assert.equal(typed.commit, false);
  if (!partial.commit) assert.equal(partial.hint, "2000년부터 2100년 사이로 적어 주세요.");
  if (!typed.commit) assert.equal(typed.hint, "2000년부터 2100년 사이로 적어 주세요.");
  const tooEarly = legalDateVerdict("1999-12-31");
  const tooLate = legalDateVerdict("2101-01-01");
  assert.equal(tooEarly.commit, false);
  assert.equal(tooLate.commit, false);
  if (!tooEarly.commit) assert.equal(tooEarly.hint, "2000년부터 2100년 사이로 적어 주세요.");
  assert.deepEqual(legalDateVerdict("2000-01-01"), { commit: true, date: "2000-01-01" });
  assert.deepEqual(legalDateVerdict("2100-12-31"), { commit: true, date: "2100-12-31" });
  assert.deepEqual(legalDateVerdict("2027-01-10"), { commit: true, date: "2027-01-10" });
  const impossible = legalDateVerdict("2026-02-31");
  assert.equal(impossible.commit, false);
  if (!impossible.commit) assert.equal(impossible.hint, "날짜를 다시 확인해 주세요.");
  const incomplete = legalDateVerdict("2026-1-10");
  assert.equal(incomplete.commit, false);
  if (!incomplete.commit) assert.equal(incomplete.hint, "");
  assert.deepEqual(legalDateVerdict(""), { commit: true, date: "" });
  assert.equal(legalDateDraft({ focused: true, saved: "2027-02-02", draft: "0027-01-15" }), "0027-01-15");
  assert.equal(legalDateDraft({ focused: false, saved: "2027-01-15", draft: "0027-01-15" }), "2027-01-15");
  assert.equal(legalCalendarDate("0027-01-10"), "");
  assert.equal(legalCalendarDate("2027-01-10"), "2027-01-10");
  const url = new URL(calendarTemplateUrl({
    schoolName: "테스트초등학교",
    itemName: "소방시설 작동점검",
    date: legalCalendarDate("2027-01-10"),
    appUrl: "https://battlecruse.github.io/school-safety-app/",
    authuser: "admin@school.kr",
  }));
  assert.equal(url.searchParams.get("dates"), "20270110/20270111");

  const calls: Array<() => void> = [];
  const schedule = createLatestSchedule<string>(400, {
    set: (fn) => {
      calls.push(fn);
      return calls.length;
    },
    clear: () => undefined,
  });
  const written: string[] = [];
  schedule.push("0002-01-10", (value) => written.push(value));
  schedule.push("0027-01-10", (value) => written.push(value));
  schedule.push("2027-01-10", (value) => written.push(value));
  for (const call of calls) call();
  assert.deepEqual(written, ["2027-01-10"]);

  const flushed: string[] = [];
  const pending: Array<() => void> = [];
  const later = createLatestSchedule<string>(400, {
    set: (fn) => {
      pending.push(fn);
      return pending.length;
    },
    clear: () => undefined,
  });
  later.push("2026-05-04", (value) => flushed.push(value));
  later.flush();
  for (const call of pending) call();
  assert.deepEqual(flushed, ["2026-05-04"]);
});

test("법정점검 저장 표시는 오류가 나도 꺼진다", async () => {
  const gate = { current: false };
  const shown: Array<string | null> = [];
  const ok = await runBusyTask({
    busy: gate,
    label: "법정점검을 저장하는 중",
    setBusy: (label) => shown.push(label),
    task: async () => {
      throw new Error("시트를 저장하지 못했습니다.");
    },
    onError: () => undefined,
  });
  assert.equal(ok, false);
  assert.deepEqual(shown, ["법정점검을 저장하는 중", null]);
  assert.equal(gate.current, false);
  const skipped = await runBusyTask({
    busy: { current: true },
    label: "법정점검을 저장하는 중",
    setBusy: (label) => shown.push(label),
    task: async () => undefined,
    onError: () => undefined,
  });
  assert.equal(skipped, false);
  assert.deepEqual(shown, ["법정점검을 저장하는 중", null]);
  const afterSheet: Array<string | null> = [];
  const saved = await runBusyTask({
    busy: gate,
    label: "법정점검을 저장하는 중",
    setBusy: (label) => afterSheet.push(label),
    task: async () => undefined,
  });
  let calendarDone = false;
  await withDeadline(new Promise(() => {}), 20, () => { calendarDone = true; }).catch(() => undefined);
  assert.equal(saved, true);
  assert.equal(gate.current, false);
  assert.deepEqual(afterSheet, ["법정점검을 저장하는 중", null]);
  assert.equal(calendarDone, true);
});

test("토큰은 유효하면 재사용하고 새로고침에서는 마지막 계정으로 조용히 요청한다", async () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  writeLoginHint(storage, " Kim@School.kr ");
  assert.equal(readLoginHint(storage), "kim@school.kr");
  assert.equal(store.get(LOGIN_HINT_KEY), "kim@school.kr");
  const hint = readLoginHint(storage);
  assert.deepEqual(tokenRequestPlan({ tokenValid: true, interactive: true, loginHint: hint }), { action: "reuse" });
  assert.deepEqual(tokenRequestPlan({ tokenValid: false, interactive: false, loginHint: hint }), {
    action: "request",
    prompt: "",
    hint: "kim@school.kr",
    login_hint: "kim@school.kr",
  });
  const interactive = tokenRequestPlan({ tokenValid: false, interactive: true, loginHint: hint });
  assert.equal(interactive.action, "request");
  if (interactive.action === "request") {
    assert.equal(interactive.prompt, "consent");
    assert.equal(interactive.login_hint, "kim@school.kr");
  }
  assert.deepEqual(calendarAuthSteps({ tokenValid: true, allowPrompt: true }), ["reuse"]);
  assert.deepEqual(calendarAuthSteps({ tokenValid: false, allowPrompt: false }), ["silent"]);
  assert.deepEqual(calendarAuthSteps({ tokenValid: false, allowPrompt: true }), ["silent", "consent"]);
  assert.equal(LOGIN_SCOPES.includes(CALENDAR_EVENTS_SCOPE), false);
  assert.equal(SILENT_AUTH_MS <= 5000, true);
  const now = Date.parse("2026-12-14T00:00:00Z");
  const stored = {
    accessToken: "drive-token",
    expiry: now + 10 * 60_000,
    calendarToken: "cal-token",
    calendarExpiry: now + 10 * 60_000,
  };
  assert.equal(usableStoredAccess(stored, now).accessToken, "drive-token");
  assert.equal(usableStoredAccess(stored, now).calendarToken, "cal-token");
  assert.equal(usableStoredAccess({ ...stored, expiry: now + 30_000 }, now).accessToken, "");
  assert.equal(parseStoredAccess("not-json").accessToken, "");
  const raw = JSON.stringify(stored);
  assert.equal(parseStoredAccess(raw).calendarToken, "cal-token");
  assert.equal(mergeStoredAccess({ accessToken: "", expiry: 0, calendarToken: "", calendarExpiry: 0 }, stored, now).accessToken, "drive-token");
  assert.equal(mergeStoredAccess({ accessToken: "", expiry: 0, calendarToken: "", calendarExpiry: 0 }, stored, now).calendarToken, "cal-token");
  const memoryOnly = mergeStoredAccess({ accessToken: "memory", expiry: now + 10 * 60_000, calendarToken: "", calendarExpiry: 0 }, stored, now);
  assert.equal(memoryOnly.accessToken, "memory");
  assert.equal(memoryOnly.calendarToken, "");
  const replaced = mergeStoredAccess(
    { accessToken: "", expiry: 0, calendarToken: "cal-old", calendarExpiry: now + 10 * 60_000 },
    stored,
    now,
  );
  assert.equal(replaced.accessToken, "drive-token");
  assert.equal(replaced.calendarToken, "cal-token");
  assert.equal(sessionEntryPlan({ online: true, demo: false, hasConnection: true, blockedQuery: false, tokenValid: true, loginHint: "" }), "enter");
  assert.equal(sessionEntryPlan({ online: true, demo: false, hasConnection: true, blockedQuery: false, tokenValid: false, loginHint: "kim@school.kr" }), "silent");
  assert.equal(sessionEntryPlan({ online: true, demo: false, hasConnection: true, blockedQuery: false, tokenValid: false, loginHint: "" }), "welcome");
  assert.equal(sessionEntryPlan({ online: false, demo: false, hasConnection: true, blockedQuery: false, tokenValid: true, loginHint: "kim@school.kr" }), "welcome");
  assert.equal(retryInteractiveOn401(401, false), false);
  assert.equal(retryInteractiveOn401(401, true), true);
  assert.equal(retryInteractiveOn401(403, true), false);
  assert.equal(shouldApplyTokenResult(2, 2), true);
  assert.equal(shouldApplyTokenResult(1, 2), false);
  assert.equal(TOKEN_STORE_KEY.startsWith("safety."), true);
  let abandoned = false;
  await assert.rejects(withDeadline(new Promise(() => {}), 20, () => { abandoned = true; }));
  assert.equal(abandoned, true);
});

test("고장 처리 상태는 관리자 모드가 아니어도 이름과 계정으로 남고 체험에서는 남기지 않는다", () => {
  const staff = faultStatusLog({
    demo: false,
    previous: "접수",
    next: "수리중",
    note: "업체 연락함",
    checkerName: "이하은",
    userName: "김민지",
    email: "Lee@Happy.School.kr",
  });
  assert.equal(staff?.action, "고장 처리 상태 변경");
  assert.equal(staff?.who, "이하은 lee@happy.school.kr");
  assert.equal(staff?.detail, "접수 → 처리 중 · 업체 연락함");
  const done = faultStatusLog({
    demo: false,
    previous: "수리중",
    next: "완료",
    note: "",
    checkerName: "",
    userName: "김민지",
    email: "admin@school.kr",
  });
  assert.equal(done?.who, "김민지 admin@school.kr");
  assert.equal(done?.detail, "처리 중 → 완료");
  assert.equal(faultStatusLog({
    demo: false,
    previous: "수리중",
    next: "수리중",
    note: "",
    checkerName: "이하은",
    userName: "",
    email: "lee@happy.school.kr",
  }), null);
  assert.equal(faultStatusLog({
    demo: true,
    previous: "접수",
    next: "완료",
    note: "",
    checkerName: "이하은",
    userName: "",
    email: "lee@happy.school.kr",
  }), null);
});

test("데모 점검은 세션에 남았다가 다시 읽힌다", () => {
  const store = new Map<string, string>();
  const memory = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  Object.defineProperty(globalThis, "sessionStorage", { value: memory, configurable: true });
  writeDemoChecklists([{ id: "c1", locId: "L1", ym: "2026-12", checker: "김", answers: [], fixNote: "", submittedAt: "", status: "제출" }]);
  const read = readDemoChecklists([]);
  assert.equal(read[0]?.id, "c1");
  assert.equal(read[0]?.locId, "L1");
  store.set("safety.demo.checklists", "[]");
  assert.equal(readDemoChecklists([{ id: "keep", locId: "L9", ym: "", checker: "", answers: [], fixNote: "", submittedAt: "", status: "임시" }]).length, 0);
});
