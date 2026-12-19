import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { adminSessionActive, canOpenAdminTab, isSchoolOwner } from "../src/lib/access";
import { hasRemoteUpdate } from "../src/lib/app-version";
import { DEVELOPER_EMAIL, DEVELOPER_NAME, developerContact, shortVersion } from "../src/lib/appInfo";
import { withBase } from "../src/lib/base-path";
import { clampCount, hashPin, normCycle, periodOf, placeCycle, placeDialogTitle, seoulStamp } from "../src/lib/format";
import { attachVerifiedLogin, canAttachLoginEmail, explainShareFailure, personHasEmail, withAltEmail } from "../src/lib/accounts";
import { ADMIN_LINK_NOTICE, nameGateVisible, rosterChipLabel, rosterRowAt, unlinkedProofReady } from "../src/lib/name-pick";
import { blocksUnlinkedRosterName, cleanRealName, isUsableRealName, officialName, renameOwnerByEmail, renameStaffByEmail, resolveSchoolIdentity, staffNameForEmail } from "../src/lib/display-name";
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
import { backWouldLeaveApp, commitStack, historyRecord, screenAfterDismiss, type AppScreen } from "../src/lib/screen-history";
import { chunkHeights, layoutPages, pageBreaks, repeatedHeader, shrinkStep, splitFittedText, splitPassLimit, takeFit } from "../src/lib/pdf";
import { buildReport, nextEvidenceDate } from "../src/lib/report";
import { driveDownload, driveGet, driveList, driveUpdateMedia, driveUpload, explainGoogleError, GoogleApiError, needsDriveConsent, retryDelay, setApiTokenRefresher, setRetryWait, type Fetcher } from "../src/lib/google-rest";
import {
  browserDisconnectPlan,
  clearLoginHint,
  clearToken,
  dropLegacyAccessToken,
  hasFreshAccessToken,
  restoreStoredAccess,
  CONNECTION_KEY,
  demoUserForQuery,
  DRIVE_FILE_SCOPE,
  LOGIN_HINT_KEY,
  mergeStoredAccess,
  parseStoredAccess,
  readLoginHint,
  retryInteractiveOn401,
  sessionEntryPlan,
  silentRefreshPlan,
  supersededRefreshResult,
  deadlineAbandonsRequest,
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
  loginBusyLabel,
  LOGIN_SCOPES,
  profileFromUserInfo,
  nextLoginScreen,
  PROFILE_SCOPE,
  requiredScopeStatus,
} from "../src/lib/auth";
import {
  appendRecord,
  assertChecklistCurrent,
  checklistFingerprint,
  checklistTabMissing,
  checklistWriteDecision,
  ChecklistConflictError,
  copySchool,
  createSchoolBundle,
  findSchools,
  loadChecklists,
  loadSchool,
  keepDiscoverError,
  locationGuideArea,
  sheetOutage,
  rememberStaff,
  saveChecklistEntry,
  saveChecklists,
  saveLegal,
  STALE_MESSAGE,
  saveLocations,
  savePeople,
  ensureChildFolder,
  saveRecords,
  saveReportPdf,
  recopySchoolFiles,
  shareWithEmails,
  uploadEvidenceFile,
  uploadPhoto,
} from "../src/lib/school-data";
import { applyCopiedChecklists, applyCopiedFiles, grantedRetryId, readHandoverResume, writeHandoverResume } from "../src/lib/photo-copy";
import { loadPhotoPreview, photoNeedsDriveFetch, photoReaderEmails, previewUpsertPlan, savePhotoPreview } from "../src/lib/photo-access";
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
  assert.equal(permissions.some((item) => item.fileId === uploaded.id && item.body.type === "anyone"), false);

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
  assert.equal(permissions.some((item) => item.fileId === first.beforeId && item.body.type === "anyone"), false);
  assert.ok(permissions.some((item) => item.fileId === first.beforeId && item.body.type === "user" && item.body.emailAddress === "old@school.kr"));
  const handedPreview = await loadPhotoPreview(api, handover.connection.spreadsheetId, first.beforeId);
  assert.equal(handedPreview?.size, 4);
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
  assert.equal(isSchoolOwner("kim@hyunduk-e.goept.kr", "safety.admin@gmail.com", [
    { email: "safety.admin@gmail.com", altEmail: "kim@hyunduk-e.goept.kr" },
  ]), true);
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

test("로그인 범위에는 캘린더가 없다", () => {
  assert.deepEqual(LOGIN_SCOPES, [EMAIL_SCOPE, PROFILE_SCOPE, DRIVE_FILE_SCOPE]);
  assert.equal(LOGIN_SCOPES.some((scope) => scope.includes("calendar")), false);
  const auth = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");
  const app = readFileSync(new URL("../src/components/app.tsx", import.meta.url), "utf8");
  const facility = readFileSync(new URL("../src/components/facility.tsx", import.meta.url), "utf8");
  const manual = readFileSync(new URL("../src/lib/manual-copy.ts", import.meta.url), "utf8");
  assert.equal(auth.includes("calendar.events"), false);
  assert.equal(auth.includes("calendar/v3"), false);
  assert.equal(app.includes("reflectCalendar"), false);
  assert.equal(app.includes("calendar.events"), false);
  assert.equal(facility.includes("캘린더"), false);
  assert.equal(facility.includes("calendar.google.com"), false);
  assert.equal(manual.includes("캘린더"), false);
});

test("넘겨받으면 캘린더 자동 등록이 꺼지고 일정 번호가 비운다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "현덕초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "1357",
  });
  const settings = books.get(connection.spreadsheetId)?.get("설정");
  const idCells = ["캘린더일정ID", JSON.stringify({ "안전점검의 날": "evt-old" }), ""];
  settings?.push(["캘린더자동등록", "Y", ""], idCells);
  const loaded = await loadSchool(api, connection.spreadsheetId);
  assert.equal(loaded.settings.calendarSync, true);
  assert.equal(loaded.settings.calendarEventIds["안전점검의 날"], "evt-old");
  idCells[1] = "{";
  const ignored = await loadSchool(api, connection.spreadsheetId);
  assert.deepEqual(ignored.settings.calendarEventIds, {});
  assert.equal(ignored.settings.schoolName, "현덕초등학교");
  idCells[1] = JSON.stringify({ "안전점검의 날": "evt-old" });
  const handover = await copySchool(api, connection.spreadsheetId, { email: "kim@happy.school.kr", name: "김민지" }, "2468");
  const copied = await loadSchool(api, handover.connection.spreadsheetId);
  assert.equal(copied.settings.calendarSync, false);
  assert.deepEqual(copied.settings.calendarEventIds, {});
  assert.equal(copied.settings.schoolName, "현덕초등학교");
});

test("학교 구글 계정은 워크스페이스 도메인이 있을 때만 학교 계정이다", () => {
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
  const demoSchool = demoUserForQuery({ email: "safety.admin@gmail.com", hd: "demo-school.kr" }, new URLSearchParams("demo=1"));
  const demoPersonal = demoUserForQuery({ email: "safety.admin@gmail.com", hd: "demo-school.kr" }, new URLSearchParams("demo=1&demoAccount=personal"));
  assert.equal(demoSchool.hd, "demo-school.kr");
  assert.equal(isSchoolGoogleAccount(demoSchool), true);
  assert.equal(demoPersonal.hd, "");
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
  const asking = { ...home, confirm: true };
  const dismissed = screenAfterDismiss([home, asking], (screen) => screen.confirm);
  assert.equal(dismissed.dismissed, true);
  assert.equal(dismissed.stack.length, 1);
  assert.equal(dismissed.stack[0]?.confirm, false);
  assert.equal(screenAfterDismiss([asking], (screen) => screen.confirm).dismissed, false);
  assert.equal(backWouldLeaveApp({ stackLength: 2, historyLength: 1, currentHasSafety: true }), true);
  assert.equal(backWouldLeaveApp({ stackLength: 2, historyLength: 2, currentHasSafety: false }), true);
  assert.equal(backWouldLeaveApp({ stackLength: 2, historyLength: 2, currentHasSafety: true }), false);
  const confirm = readFileSync(new URL("../src/components/confirm.tsx", import.meta.url), "utf8");
  const closeAt = confirm.indexOf("const close");
  const closeSlice = confirm.slice(closeAt, closeAt + 280);
  assert.match(closeSlice, /setAsk\(null\)/);
  assert.match(closeSlice, /dismissTop/);
  assert.equal(closeSlice.includes("goBack"), false);
  assert.equal(closeSlice.includes("history.back"), false);
  const facility = readFileSync(new URL("../src/components/facility.tsx", import.meta.url), "utf8");
  const repairAt = facility.indexOf("처리 중으로 바꾸기");
  const repairSlice = facility.slice(Math.max(0, repairAt - 280), repairAt);
  assert.equal(repairSlice.includes("onClose"), false);
  assert.match(repairSlice, /status: "수리중"/);
  const welcome = readFileSync(new URL("../src/components/entry-views.tsx", import.meta.url), "utf8");
  assert.match(welcome, /role="status"/);
  assert.match(welcome, /\{app\.busy\}/);
  assert.equal(loginBusyLabel("auth"), "구글에 로그인하는 중");
  assert.equal(loginBusyLabel("open"), "학교 데이터를 불러오는 중");
  assert.equal(loginBusyLabel("search"), "드라이브에서 학교 데이터를 찾는 중");
  const appSource = readFileSync(new URL("../src/components/app.tsx", import.meta.url), "utf8");
  assert.match(appSource, /loginBusyLabel\("open"\)/);
  assert.match(appSource, /loginBusyLabel\("search"\)/);
});

test("학교 찾기는 설정 칸만 읽고 점검 기록은 다시 받지 않는다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "빠른초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "1357",
  });
  const ranges: string[] = [];
  const found = await findSchools({
    token: "test-token",
    fetchImpl: async (input, init) => {
      const url = new URL(String(input), "https://sheets.googleapis.com");
      if (url.pathname.includes("values:batchGet")) ranges.push(...url.searchParams.getAll("ranges"));
      return fetchImpl(input, init);
    },
  });
  const mine = found.filter((school) => school.connection.spreadsheetId === connection.spreadsheetId);
  assert.equal(mine.length, 1);
  assert.equal(mine[0]?.schoolName, "빠른초등학교");
  assert.equal(mine[0]?.connection.photoFolderId, connection.photoFolderId);
  assert.ok(ranges.length > 0);
  assert.ok(ranges.every((range) => range.includes("설정")));
  assert.equal(ranges.some((range) => range.includes("점검기록") || range.includes("체크리스트")), false);
  assert.equal(keepDiscoverError(new GoogleApiError(401, "expired")), true);
  assert.equal(keepDiscoverError(new Error("로그인 요청을 멈췄습니다.")), true);
  assert.equal(keepDiscoverError(new Error("시간 안에 응답하지 못했습니다.")), true);
  assert.equal(keepDiscoverError(new Error("interaction_required")), true);
  assert.equal(keepDiscoverError(new GoogleApiError(404, "missing")), false);
  assert.equal(keepDiscoverError(new Error("학교안전점검 시트가 아닙니다.")), false);
  assert.equal(silentRefreshPlan({ flightOpen: true, flightId: 2, activeId: 2, tokenValid: false }), "share");
  assert.equal(silentRefreshPlan({ flightOpen: true, flightId: 2, activeId: 3, tokenValid: true }), "useStored");
  assert.equal(silentRefreshPlan({ flightOpen: true, flightId: 2, activeId: 3, tokenValid: false }), "start");
  assert.equal(supersededRefreshResult({ flightId: 2, activeId: 3, tokenValid: true }), "token");
  assert.equal(supersededRefreshResult({ flightId: 2, activeId: 2, tokenValid: true }), "error");
  assert.equal(deadlineAbandonsRequest({ timedOutId: 2, activeId: 2, pendingId: 2 }), true);
  assert.equal(deadlineAbandonsRequest({ timedOutId: 2, activeId: 3, pendingId: 3 }), false);
  assert.equal(deadlineAbandonsRequest({ timedOutId: 2, activeId: 2, pendingId: null }), false);
  await assert.rejects(
    () => loadSchool({
      token: "expired",
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.includes("체크리스트")) return json(400, { error: { message: "checklist bad" } });
        await new Promise((resolve) => setTimeout(resolve, 20));
        return json(401, { error: { message: "expired" } });
      },
    }, "sheet-race"),
    (error: unknown) => error instanceof GoogleApiError && error.status === 401,
  );
  let refreshed = 0;
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  setApiTokenRefresher(async () => {
    refreshed += 1;
    await gate;
    return "second";
  });
  try {
    const expired: Fetcher = async (_url, init) => {
      const auth = new Headers(init?.headers).get("Authorization");
      if (auth === "Bearer second") return json(200, { id: "fresh", name: "n", parents: [], mimeType: "text/plain" });
      return json(401, { error: { message: "expired" } });
    };
    const both = Promise.all([driveGet(expired, "first", "a"), driveGet(expired, "first", "b")]);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(refreshed, 1);
    release();
    const loaded = await both;
    assert.equal(loaded[0]?.id, "fresh");
    assert.equal(loaded[1]?.id, "fresh");
  } finally {
    setApiTokenRefresher(null);
  }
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
  const chooser = tokenRequestPlan({ tokenValid: false, interactive: true, loginHint: hint, chooseAccount: true });
  assert.equal(chooser.action, "request");
  if (chooser.action === "request") {
    assert.equal(chooser.prompt, "select_account");
    assert.equal(chooser.login_hint, "");
    assert.equal(chooser.hint, "");
  }
  const authSource = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");
  assert.equal(/\bhd\s*:/.test(authSource.slice(authSource.indexOf("initTokenClient"), authSource.indexOf("export function clearToken"))), false);
  assert.equal(LOGIN_SCOPES.some((scope) => scope.includes("calendar")), false);
  assert.equal(SILENT_AUTH_MS <= 5000, true);
  const now = Date.parse("2026-12-14T00:00:00Z");
  const stored = {
    accessToken: "drive-token",
    expiry: now + 10 * 60_000,
    calendarToken: "cal-token",
    calendarExpiry: now + 10 * 60_000,
  };
  assert.equal(usableStoredAccess(stored, now).accessToken, "drive-token");
  assert.equal(usableStoredAccess({ accessToken: stored.accessToken, expiry: now + 30_000 }, now).accessToken, "");
  assert.equal(parseStoredAccess("not-json").accessToken, "");
  const raw = JSON.stringify(stored);
  assert.equal(parseStoredAccess(raw).accessToken, "drive-token");
  assert.equal("calendarToken" in parseStoredAccess(raw), false);
  assert.equal(mergeStoredAccess({ accessToken: "", expiry: 0 }, { accessToken: stored.accessToken, expiry: stored.expiry }, now).accessToken, "drive-token");
  const memoryOnly = mergeStoredAccess({ accessToken: "memory", expiry: now + 10 * 60_000 }, { accessToken: stored.accessToken, expiry: stored.expiry }, now);
  assert.equal(memoryOnly.accessToken, "memory");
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

test("점검 저장은 다른 장소의 최신 결과를 되돌리지 않고 같은 칸이 바뀌면 알린다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "동시저장초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "1357",
  });
  const sheetId = connection.spreadsheetId;
  const check = (id: string, locId: string, memo: string, extra: Partial<Checklist> = {}): Checklist => ({
    id,
    locId,
    ym: "2026-12",
    checker: "김민지",
    answers: [{ itemId: "1.1.1", mark: "X", memo, photos: [{ id: `${id}-photo`, url: `https://drive.google.com/thumbnail?id=${id}-photo&sz=w1280` }] }],
    fixNote: "",
    submittedAt: "2026-12-04T00:00:00.000Z",
    status: "제출",
    ...extra,
  });
  const gym = check("gym", "L1", "체육관 처음");
  const library = check("lib", "L2", "도서관 처음");
  await saveChecklistEntry(api, sheetId, gym, null);
  await saveChecklistEntry(api, sheetId, library, null);
  const opened = await loadChecklists(api, sheetId);
  const gymOpened = opened.find((row) => row.id === "gym");
  const libraryOpened = opened.find((row) => row.id === "lib");
  assert.ok(gymOpened && libraryOpened);
  assert.equal(checklistFingerprint(gymOpened), checklistFingerprint(gym));
  assert.equal(checklistFingerprint(libraryOpened), checklistFingerprint(library));

  const libraryNext = { ...libraryOpened, checker: "박서준", answers: [{ ...libraryOpened.answers[0], memo: "도서관 최신" }] };
  await saveChecklistEntry(api, sheetId, libraryNext, libraryOpened);
  const gymNext = { ...gymOpened, checker: "이하은", answers: [{ ...gymOpened.answers[0], memo: "체육관 제출" }] };
  const libraryBefore = books.get(sheetId)?.get("체크리스트")?.find((row) => row[0] === "lib")?.slice();
  await saveChecklistEntry(api, sheetId, gymNext, gymOpened);
  const libraryAfter = books.get(sheetId)?.get("체크리스트")?.find((row) => row[0] === "lib");
  assert.deepEqual(libraryAfter, libraryBefore);
  const mid = await loadChecklists(api, sheetId);
  assert.equal(mid.find((row) => row.id === "lib")?.answers[0]?.memo, "도서관 최신");
  assert.equal(mid.find((row) => row.id === "gym")?.answers[0]?.memo, "체육관 제출");
  assert.equal(mid.find((row) => row.id === "gym")?.checker, "이하은");

  await assert.rejects(
    () => saveChecklistEntry(api, sheetId, { ...gymOpened, checker: "옛 기기" }, gymOpened),
    (error: unknown) => error instanceof ChecklistConflictError && error.message === STALE_MESSAGE,
  );
  const kept = await loadChecklists(api, sheetId);
  assert.equal(kept.find((row) => row.id === "gym")?.checker, "이하은");
  assert.equal(kept.find((row) => row.id === "lib")?.answers[0]?.memo, "도서관 최신");
  assert.equal(kept.filter((row) => row.locId === "L1" && row.ym === "2026-12" && !row.test).length, 1);

  const january = check("gym-jan", "L1", "다른 달", { ym: "2026-11" });
  await saveChecklistEntry(api, sheetId, january, null);
  const trial = check("gym-test", "L1", "시험", { test: true });
  await saveChecklistEntry(api, sheetId, trial, null);
  const afterMore = await loadChecklists(api, sheetId);
  assert.equal(afterMore.find((row) => row.id === "lib")?.answers[0]?.memo, "도서관 최신");
  assert.equal(afterMore.find((row) => row.id === "gym-test")?.test, true);
  assert.equal(afterMore.find((row) => row.id === "gym")?.answers[0]?.memo, "체육관 제출");

  await assert.rejects(
    () => assertChecklistCurrent(api, sheetId, { locId: "L2", ym: "2026-12", test: false }, libraryOpened),
    (error: unknown) => error instanceof ChecklistConflictError,
  );
  const decision = checklistWriteDecision(null, afterMore, check("new-hall", "L9", "새 장소"));
  assert.equal(decision.action, "write");
  assert.equal(checklistWriteDecision(null, afterMore, check("dup", "L2", "덮어쓰기")).action, "conflict");
  const twin = check("lib-dup", "L2", "도서관 중복");
  await saveChecklists(api, sheetId, [twin]);
  const withTwin = await loadChecklists(api, sheetId);
  const libraryNow = withTwin.find((row) => row.id === "lib");
  const twinNow = withTwin.find((row) => row.id === "lib-dup");
  assert.ok(libraryNow && twinNow);
  await assert.rejects(
    () => saveChecklistEntry(api, sheetId, { ...libraryNow, checker: "한 줄만 알고 저장" }, libraryNow, [libraryNow.id]),
    (error: unknown) => error instanceof ChecklistConflictError,
  );
  const keptTwin = await loadChecklists(api, sheetId);
  assert.equal(keptTwin.find((row) => row.id === "lib-dup")?.answers[0]?.memo, "도서관 중복");
  await saveChecklistEntry(
    api,
    sheetId,
    { ...libraryNow, checker: "둘 다 보고 저장" },
    libraryNow,
    [libraryNow.id, twinNow.id],
  );
  const afterTwin = await loadChecklists(api, sheetId);
  assert.equal(afterTwin.find((row) => row.id === "lib")?.checker, "둘 다 보고 저장");
  assert.equal(afterTwin.find((row) => row.id === "lib-dup")?.answers[0]?.memo, "도서관 중복");
  assert.equal(afterTwin.find((row) => row.id === "gym")?.answers[0]?.memo, "체육관 제출");

  const appSource = readFileSync(new URL("../src/components/app.tsx", import.meta.url), "utf8");
  const saveSlice = appSource.slice(appSource.indexOf("saveChecklist: async"), appSource.indexOf("trashOld:"));
  assert.match(saveSlice, /saveChecklistEntry/);
  assert.equal(saveSlice.includes("saveChecklists("), false);
});

test("새 사진은 링크 공개 없이 관리자만 읽고 축소본으로도 보인다", async () => {
  assert.deepEqual(photoReaderEmails({
    adminEmail: "Admin@School.kr",
    people: [
      { email: "co@school.kr", coAdmin: true },
      { email: "teacher@school.kr", coAdmin: false },
      { email: "admin@school.kr", coAdmin: true },
    ],
    uploaderEmail: "Teacher@School.kr",
  }), ["admin@school.kr", "co@school.kr"]);
  assert.deepEqual(photoReaderEmails({
    adminEmail: "safety.admin@gmail.com",
    people: [
      { email: "safety.admin@gmail.com", altEmail: "kim@hyunduk-e.goept.kr", coAdmin: false },
      { email: "co@school.kr", altEmail: "co.personal@gmail.com", coAdmin: true },
    ],
    uploaderEmail: "teacher@gmail.com",
  }).sort(), ["co.personal@gmail.com", "co@school.kr", "kim@hyunduk-e.goept.kr", "safety.admin@gmail.com"]);
  assert.equal(photoNeedsDriveFetch("", "guide/1.1.1-1.webp"), false);
  assert.equal(photoNeedsDriveFetch("ph", "data:image/jpeg;base64,aa"), false);
  assert.equal(photoNeedsDriveFetch("file", "https://drive.google.com/thumbnail?id=file&sz=w1280"), true);

  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "사진초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "1357",
  });
  const uploaded = await uploadPhoto(
    api,
    connection.photoFolderId,
    new Blob([new Uint8Array(32)], { type: "image/jpeg" }),
    "현관.jpg",
    ["safety.admin@gmail.com", "co@school.kr"],
  );
  const photoPerms = permissions.filter((item) => item.fileId === uploaded.id);
  assert.equal(photoPerms.some((item) => item.body.type === "anyone"), false);
  assert.deepEqual(
    photoPerms.filter((item) => item.body.type === "user").map((item) => item.body.emailAddress).sort(),
    ["co@school.kr", "safety.admin@gmail.com"],
  );
  await savePhotoPreview(api, connection.spreadsheetId, uploaded.id, btoa("hello-photo"));
  await savePhotoPreview(api, connection.spreadsheetId, "other-photo", btoa("other"));
  const preview = await loadPhotoPreview(api, connection.spreadsheetId, uploaded.id);
  assert.equal(preview ? await preview.text() : "", "hello-photo");
  const other = await loadPhotoPreview(api, connection.spreadsheetId, "other-photo");
  assert.equal(other ? await other.text() : "", "other");
  await savePhotoPreview(api, connection.spreadsheetId, uploaded.id, btoa("hello-photo-2"));
  const updated = await loadPhotoPreview(api, connection.spreadsheetId, uploaded.id);
  assert.equal(updated ? await updated.text() : "", "hello-photo-2");
  const otherKept = await loadPhotoPreview(api, connection.spreadsheetId, "other-photo");
  assert.equal(otherKept ? await otherKept.text() : "", "other");
  assert.equal(await loadPhotoPreview(api, connection.spreadsheetId, "없는사진"), null);
  const previewSheet = books.get(connection.spreadsheetId)?.get("사진보기");
  assert.ok(previewSheet);
  previewSheet.push(["later-photo", btoa("later")]);
  assert.equal(await loadPhotoPreview(api, connection.spreadsheetId, "later-photo"), null);
  const now = Date.now;
  Date.now = () => now() + 3000;
  try {
    const later = await loadPhotoPreview(api, connection.spreadsheetId, "later-photo");
    assert.equal(later ? await later.text() : "", "later");
    const still = await loadPhotoPreview(api, connection.spreadsheetId, uploaded.id);
    assert.equal(still ? await still.text() : "", "hello-photo-2");
  } finally {
    Date.now = now;
  }
  const plan = previewUpsertPlan([["파일ID", "데이터"], ["keep", "aaa"]], "new", "bbb");
  assert.equal(plan.action, "append");
  assert.deepEqual(plan.values, [["new", "bbb"]]);
  const update = previewUpsertPlan([["파일ID", "데이터"], ["keep", "aaa"], ["old", "ccc"]], "moved", "ccc", "old");
  assert.equal(update.action, "update");
  assert.equal(update.action === "update" ? update.row : 0, 3);
  await savePhotoPreview(api, connection.spreadsheetId, "too-big", "a".repeat(50000));
  assert.equal(await loadPhotoPreview(api, connection.spreadsheetId, "too-big"), null);

  const school = readFileSync(new URL("../src/lib/school-data.ts", import.meta.url), "utf8");
  const copy = readFileSync(new URL("../src/lib/photo-copy.ts", import.meta.url), "utf8");
  assert.equal(school.includes('type: "anyone"'), false);
  assert.equal(copy.includes('type: "anyone"'), false);
});

test("접근 토큰은 localStorage에 남기지 않고 예전 값은 지운다", () => {
  const localStore = new Map<string, string>([[TOKEN_STORE_KEY, JSON.stringify({ accessToken: "old-local", expiry: Date.now() + 600_000, drive: true })]]);
  const sessionStore = new Map<string, string>();
  const local = {
    getItem: (key: string) => localStore.get(key) ?? null,
    setItem: (key: string, value: string) => { localStore.set(key, value); },
    removeItem: (key: string) => { localStore.delete(key); },
  };
  const session = {
    getItem: (key: string) => sessionStore.get(key) ?? null,
    setItem: (key: string, value: string) => { sessionStore.set(key, value); },
    removeItem: (key: string) => { sessionStore.delete(key); },
  };
  Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: session, configurable: true });
  dropLegacyAccessToken();
  assert.equal(local.getItem(TOKEN_STORE_KEY), null);
  local.setItem(TOKEN_STORE_KEY, JSON.stringify({ accessToken: "old-local", expiry: Date.now() + 600_000, drive: true }));
  restoreStoredAccess();
  assert.equal(local.getItem(TOKEN_STORE_KEY), null);
  assert.equal(hasFreshAccessToken(), false);
  session.setItem(TOKEN_STORE_KEY, JSON.stringify({ accessToken: "session-token", expiry: Date.now() + 10 * 60_000, drive: true }));
  assert.equal(hasFreshAccessToken(), true);
  assert.equal(local.getItem(TOKEN_STORE_KEY), null);
  assert.match(session.getItem(TOKEN_STORE_KEY) || "", /session-token/);
  const auth = readFileSync(new URL("../src/lib/auth.ts", import.meta.url), "utf8");
  const stores = auth.slice(auth.indexOf("function tokenStorages"), auth.indexOf("function persistTokens"));
  assert.equal(stores.includes("localStorage"), false);
  assert.match(stores, /sessionStorage/);
  clearToken();
  assert.equal(hasFreshAccessToken(), false);
  assert.equal(local.getItem(TOKEN_STORE_KEY), null);
  assert.equal(session.getItem(TOKEN_STORE_KEY), null);
});

test("구글 닉네임 대신 학교 실명을 고른다", () => {
  const people = [
    { name: "김민지", email: "teacher@gmail.com" },
    { name: "배틀쿠르즈", email: "nick@gmail.com" },
  ];
  assert.equal(staffNameForEmail(people, "teacher@gmail.com"), "김민지");
  assert.equal(isUsableRealName("김민지"), true);
  assert.equal(isUsableRealName("a"), false);
  assert.equal(isUsableRealName("nick@gmail.com"), false);
  assert.equal(cleanRealName("  김 민지  "), "김 민지");

  const fromSheet = resolveSchoolIdentity({
    email: "teacher@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "",
    personalAccount: true,
  });
  assert.equal(fromSheet.name, "김민지");
  assert.equal(fromSheet.source, "sheet");
  assert.equal(fromSheet.needsRealName, false);
  assert.equal(officialName(fromSheet), "김민지");

  const nicknameOnSheet = resolveSchoolIdentity({
    email: "nick@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "",
    personalAccount: true,
  });
  assert.equal(nicknameOnSheet.name, "배틀쿠르즈");
  assert.equal(nicknameOnSheet.needsRealName, true);
  assert.equal(officialName(nicknameOnSheet), "");

  const confirmed = resolveSchoolIdentity({
    email: "nick@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "배틀쿠르즈",
    personalAccount: true,
  });
  assert.equal(confirmed.needsRealName, false);

  const onlyGoogle = resolveSchoolIdentity({
    email: "new@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "",
    personalAccount: true,
  });
  assert.equal(onlyGoogle.name, "");
  assert.equal(onlyGoogle.source, "google");
  assert.equal(onlyGoogle.needsRealName, true);

  const saved = resolveSchoolIdentity({
    email: "new@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "이하은",
    personalAccount: true,
  });
  assert.equal(saved.name, "이하은");
  assert.equal(saved.needsRealName, false);
  const savedRoster = resolveSchoolIdentity({
    email: "new@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "김민지",
    personalAccount: true,
  });
  assert.equal(savedRoster.name, "");
  assert.equal(savedRoster.needsRealName, true);
  assert.equal(officialName(savedRoster), "");
  assert.equal(staffNameForEmail(people, "new@gmail.com"), "");

  const workspaceSame = resolveSchoolIdentity({
    email: "nick@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "",
    personalAccount: false,
  });
  assert.equal(workspaceSame.needsRealName, false);

  const renamed = renameStaffByEmail(people, "nick@gmail.com", "박서준");
  assert.equal(renamed.find((person) => person.email === "nick@gmail.com")?.name, "박서준");
  const places = renameOwnerByEmail(
    [{ owner: "배틀쿠르즈", ownerEmail: "nick@gmail.com", deputy: "", deputyEmail: "" }],
    "nick@gmail.com",
    "배틀쿠르즈",
    "박서준",
  );
  assert.equal(places[0]?.owner, "박서준");
  const deputyPlaces = renameOwnerByEmail(
    [{ owner: "김민지", ownerEmail: "kim@school.kr", deputy: "배틀쿠르즈", deputyEmail: "" }],
    "nick@gmail.com",
    "배틀쿠르즈",
    "박서준",
  );
  assert.equal(deputyPlaces[0]?.deputy, "박서준");
  const otherOwner = renameOwnerByEmail(
    [{ owner: "배틀쿠르즈", ownerEmail: "other@school.kr", deputy: "", deputyEmail: "" }],
    "nick@gmail.com",
    "배틀쿠르즈",
    "박서준",
  );
  assert.equal(otherOwner[0]?.owner, "배틀쿠르즈");
  assert.equal(otherOwner[0]?.ownerEmail, "other@school.kr");
});

test("확인하지 않은 명단 이름은 그 선생님으로 들어가지 않는다", () => {
  const people = [
    { name: "김민지", email: "teacher@gmail.com", coAdmin: false },
    { name: "김민지", email: "other@school.kr", coAdmin: true },
    { name: "이하은", email: "lee@happy.school.kr", coAdmin: false },
  ];
  assert.equal(blocksUnlinkedRosterName(people, "new@gmail.com", "김민지"), true);
  assert.equal(blocksUnlinkedRosterName(people, "new@gmail.com", "한새봄"), false);
  assert.equal(blocksUnlinkedRosterName(people, "teacher@gmail.com", "김민지"), false);

  const savedRoster = resolveSchoolIdentity({
    email: "new@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "김민지",
    personalAccount: true,
  });
  assert.equal(savedRoster.name, "");
  assert.equal(savedRoster.source, "none");
  assert.equal(savedRoster.needsRealName, true);
  assert.equal(officialName(savedRoster), "");
  assert.equal(staffNameForEmail(people, "new@gmail.com"), "");

  const savedNew = resolveSchoolIdentity({
    email: "new@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "한새봄",
    personalAccount: true,
  });
  assert.equal(savedNew.name, "한새봄");
  assert.equal(savedNew.needsRealName, false);
  assert.equal(officialName(savedNew), "한새봄");
});

test("확인한 로그인은 고른 명단 한 줄에만 붙는다", () => {
  const people = [
    { name: "김민지", email: "admin@school.kr", altEmail: "", coAdmin: false },
    { name: "김민지", email: "teacher@school.kr", altEmail: "", coAdmin: false },
    { name: "김민지", email: "co@school.kr", altEmail: "", coAdmin: true },
    { name: "이하은", email: "lee@happy.school.kr", altEmail: "", coAdmin: false },
  ];
  const linked = attachVerifiedLogin(people, {
    loginEmail: "new@gmail.com",
    rowIndex: 1,
    adminEmail: "admin@school.kr",
  });
  assert.equal(linked.ok, true);
  if (!linked.ok) throw new Error("확인한 줄을 연결하지 못했습니다.");
  assert.equal(linked.people[1]?.altEmail, "new@gmail.com");
  assert.equal(linked.people[0]?.altEmail, "");
  assert.equal(linked.people[2]?.altEmail, "");
  assert.equal(linked.people[3]?.altEmail, "");
  assert.equal(personHasEmail(linked.people[1]!, "new@gmail.com"), true);
  assert.equal(personHasEmail(linked.people[0]!, "new@gmail.com"), false);
  assert.equal(personHasEmail(linked.people[2]!, "new@gmail.com"), false);

  const owner = attachVerifiedLogin(people, {
    loginEmail: "new@gmail.com",
    rowIndex: 0,
    adminEmail: "admin@school.kr",
  });
  assert.equal(owner.ok, false);
  if (owner.ok) throw new Error("관리자 줄이 연결되면 안 됩니다.");
  assert.equal(owner.reason, "protected");

  const coAdmin = attachVerifiedLogin(people, {
    loginEmail: "new@gmail.com",
    rowIndex: 2,
    adminEmail: "admin@school.kr",
  });
  assert.equal(coAdmin.ok, false);
  if (coAdmin.ok) throw new Error("공동관리자 줄이 연결되면 안 됩니다.");
  assert.equal(coAdmin.reason, "protected");

  const nameless = [
    { name: "김민지", email: "", altEmail: "", coAdmin: false, phone: "01011112222" },
    { name: "김민지", email: "", altEmail: "", coAdmin: false, phone: "01033334444" },
  ];
  const emailLess = attachVerifiedLogin(nameless, {
    loginEmail: "new@gmail.com",
    rowIndex: 1,
    adminEmail: "admin@school.kr",
  });
  assert.equal(emailLess.ok, true);
  if (!emailLess.ok) throw new Error("계정 없는 줄을 연결하지 못했습니다.");
  assert.equal(emailLess.people[1]?.email, "new@gmail.com");
  assert.equal(emailLess.people[0]?.email, "");
  assert.equal(personHasEmail(emailLess.people[0]!, "new@gmail.com"), false);
});

test("이름 고르기의 네 가지 확인 흐름", () => {
  assert.equal(canAttachLoginEmail({ email: "admin@school.kr", coAdmin: false }, "admin@school.kr"), false);
  assert.equal(nameGateVisible(true, ""), true);
  assert.equal(nameGateVisible(true, "김민지"), false);
  assert.match(ADMIN_LINK_NOTICE, /초대한 뒤/);

  const emailLess = [
    { name: "김민지", email: "", altEmail: "", coAdmin: false, phone: "01011112222" },
    { name: "김민지", email: "", altEmail: "", coAdmin: false, phone: "01033334444" },
  ];
  const linked = attachVerifiedLogin(emailLess, {
    loginEmail: "new@gmail.com",
    rowIndex: 1,
    adminEmail: "admin@school.kr",
  });
  assert.equal(linked.ok, true);
  if (!linked.ok) throw new Error("계정 없는 줄을 연결하지 못했습니다.");
  assert.equal(linked.people[1]?.email, "new@gmail.com");
  assert.equal(linked.people[0]?.email, "");

  assert.equal(unlinkedProofReady({ phone: "", pinHash: "" }, false), false);
  assert.equal(unlinkedProofReady({ phone: "01011112222", pinHash: "" }, false), true);
  assert.equal(unlinkedProofReady({ phone: "", pinHash: "" }, true), false);
  assert.equal(unlinkedProofReady({ phone: "", pinHash: "hash" }, true), true);
  assert.equal(nameGateVisible(true, ""), true);
  assert.equal(nameGateVisible(true, "이광영"), false);

  const twins = [
    { name: "김민지", email: "", phone: "01011112222" },
    { name: "김민지", email: "", phone: "01033334444" },
  ];
  assert.equal(rosterRowAt(twins, 0)?.phone, "01011112222");
  assert.equal(rosterRowAt(twins, 1)?.phone, "01033334444");
  assert.equal(rosterChipLabel(twins, 0), "김민지 · 연락처 2222");
  assert.equal(rosterChipLabel(twins, 1), "김민지 · 연락처 4444");
  assert.notEqual(rosterChipLabel(twins, 0), rosterChipLabel(twins, 1));
});

test("계정 없는 명단 줄은 연결해도 같은 줄에 남는다", async () => {
  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "명단초등학교",
    admin: { email: "roster.admin@gmail.com", name: "박관리" },
    pin: "1357",
  });
  const blank = { fields: "", notify: true, coAdmin: false, pinHash: "", altEmail: "" };
  const loaded = await loadSchool(api, connection.spreadsheetId);
  const twins = [
    { ...blank, name: "김민지", email: "", phone: "01011112222" },
    { ...blank, name: "김민지", email: "", phone: "01033334444" },
  ];
  await savePeople(api, connection.spreadsheetId, [...loaded.people, ...twins]);
  const before = await loadSchool(api, connection.spreadsheetId);
  assert.equal(before.people.filter((person) => person.name === "김민지" && !person.email).length, 2);

  const second = before.people.findIndex((person) => person.name === "김민지" && person.phone === "01033334444");
  const linkedSecond = attachVerifiedLogin(before.people, {
    loginEmail: "second@gmail.com",
    rowIndex: second,
    adminEmail: "roster.admin@gmail.com",
  });
  assert.equal(linkedSecond.ok, true);
  if (!linkedSecond.ok) throw new Error("둘째 줄을 연결하지 못했습니다.");
  await savePeople(api, connection.spreadsheetId, linkedSecond.people);
  const afterSecond = await loadSchool(api, connection.spreadsheetId);
  const sameName = afterSecond.people.filter((person) => person.name === "김민지");
  assert.equal(sameName.length, 2);
  assert.equal(sameName.find((person) => person.phone === "01011112222")?.email, "");
  assert.equal(sameName.find((person) => person.phone === "01033334444")?.email, "second@gmail.com");

  const first = afterSecond.people.findIndex((person) => person.name === "김민지" && person.phone === "01011112222");
  const linkedFirst = attachVerifiedLogin(afterSecond.people, {
    loginEmail: "first@gmail.com",
    rowIndex: first,
    adminEmail: "roster.admin@gmail.com",
  });
  assert.equal(linkedFirst.ok, true);
  if (!linkedFirst.ok) throw new Error("첫째 줄을 연결하지 못했습니다.");
  await savePeople(api, connection.spreadsheetId, linkedFirst.people);
  const afterFirst = await loadSchool(api, connection.spreadsheetId);
  const linkedRows = afterFirst.people.filter((person) => person.name === "김민지");
  assert.equal(linkedRows.length, 2);
  assert.equal(linkedRows.find((person) => person.phone === "01011112222")?.email, "first@gmail.com");
  assert.equal(linkedRows.find((person) => person.phone === "01033334444")?.email, "second@gmail.com");
  assert.equal(afterFirst.people.length, before.people.length);

  const samePhone = [
    { ...blank, name: "이하나", email: "", phone: "01055556666" },
    { ...blank, name: "이하나", email: "", phone: "01055556666" },
  ];
  await savePeople(api, connection.spreadsheetId, [...afterFirst.people, ...samePhone]);
  const beforeSamePhone = await loadSchool(api, connection.spreadsheetId);
  const laterTwin = beforeSamePhone.people.reduce((found, person, index) => (person.name === "이하나" && !person.email ? index : found), -1);
  const linkedLater = attachVerifiedLogin(beforeSamePhone.people, {
    loginEmail: "later@gmail.com",
    rowIndex: laterTwin,
    adminEmail: "roster.admin@gmail.com",
  });
  assert.equal(linkedLater.ok, true);
  if (!linkedLater.ok) throw new Error("같은 연락처의 뒤쪽 줄을 연결하지 못했습니다.");
  await savePeople(api, connection.spreadsheetId, linkedLater.people);
  const afterSamePhone = await loadSchool(api, connection.spreadsheetId);
  const hana = afterSamePhone.people.filter((person) => person.name === "이하나");
  assert.equal(hana.length, 2);
  assert.equal(hana[0]?.email, "");
  assert.equal(hana[1]?.email, "later@gmail.com");
  assert.equal(afterSamePhone.people.length, beforeSamePhone.people.length);

  const earlierPhone = [
    { ...blank, name: "최서연", email: "", phone: "01077778888", coAdmin: false },
    { ...blank, name: "최서연", email: "", phone: "01077778888", coAdmin: true, pinHash: "other-pin" },
  ];
  await savePeople(api, connection.spreadsheetId, [...afterSamePhone.people, ...earlierPhone]);
  const beforeEarlier = await loadSchool(api, connection.spreadsheetId);
  const earlierTwin = beforeEarlier.people.findIndex((person) => person.name === "최서연" && !person.email);
  const linkedEarlier = attachVerifiedLogin(beforeEarlier.people, {
    loginEmail: "earlier@gmail.com",
    rowIndex: earlierTwin,
    adminEmail: "roster.admin@gmail.com",
  });
  assert.equal(linkedEarlier.ok, true);
  if (!linkedEarlier.ok) throw new Error("같은 연락처의 앞쪽 줄을 연결하지 못했습니다.");
  await savePeople(api, connection.spreadsheetId, [
    { ...blank, name: "한줄더", email: "extra.row@gmail.com", phone: "" },
    ...linkedEarlier.people,
  ]);
  const afterEarlier = await loadSchool(api, connection.spreadsheetId);
  const seoyeon = afterEarlier.people.filter((person) => person.name === "최서연");
  assert.equal(seoyeon.length, 2);
  assert.equal(seoyeon[0]?.email, "earlier@gmail.com");
  assert.equal(seoyeon[0]?.coAdmin, false);
  assert.equal(seoyeon[1]?.email, "");
  assert.equal(seoyeon[1]?.coAdmin, true);
  assert.equal(seoyeon[1]?.pinHash, "other-pin");
  assert.equal(afterEarlier.people.some((person) => person.email === "extra.row@gmail.com"), true);

  const withAlt = afterEarlier.people.map((person) => (
    person.email === "earlier@gmail.com" ? { ...person, altEmail: "kept.alt@gmail.com" } : person
  ));
  await savePeople(api, connection.spreadsheetId, withAlt);
  const stale = withAlt.map((person) => (
    person.email === "earlier@gmail.com" ? { ...person, email: "", altEmail: "late.alt@gmail.com", pinHash: "kept-pin" } : person
  ));
  await savePeople(api, connection.spreadsheetId, stale);
  const afterStale = await loadSchool(api, connection.spreadsheetId);
  const kept = afterStale.people.find((person) => person.name === "최서연" && person.pinHash === "kept-pin");
  assert.equal(kept?.email, "earlier@gmail.com");
  assert.equal(kept?.altEmail, "kept.alt@gmail.com, late.alt@gmail.com");
  assert.equal(kept?.coAdmin, false);
  assert.equal(afterStale.people.find((person) => person.name === "최서연" && person.coAdmin)?.email, "");
  assert.equal(afterStale.people.filter((person) => person.name === "최서연").length, 2);
});

test("개인 지메일과 학교 계정은 같은 실명으로 이어진다", async () => {
  const people = [
    { name: "김민지", email: "safety.admin@gmail.com", altEmail: "kim@hyunduk-e.goept.kr" },
  ];
  assert.equal(staffNameForEmail(people, "kim@hyunduk-e.goept.kr"), "김민지");
  assert.equal(personHasEmail(people[0], "KIM@HYUNDUK-E.GOEPT.KR"), true);
  const linked = withAltEmail({ name: "이하은", email: "lee@happy.school.kr" }, "lee.home@gmail.com");
  assert.equal(linked.altEmail, "lee.home@gmail.com");
  const schoolLogin = resolveSchoolIdentity({
    email: "kim@hyunduk-e.goept.kr",
    googleName: "김민지",
    people,
    savedName: "",
    personalAccount: false,
  });
  assert.equal(schoolLogin.name, "김민지");
  assert.equal(schoolLogin.needsRealName, false);
  const personalLogin = resolveSchoolIdentity({
    email: "safety.admin@gmail.com",
    googleName: "배틀쿠르즈",
    people,
    savedName: "",
    personalAccount: true,
  });
  assert.equal(personalLogin.name, "김민지");
  assert.equal(personalLogin.needsRealName, false);
  assert.match(explainShareFailure("lee@gmail.com", new Error("shareOutNotAllowed")), /외부 공유/);
  assert.match(explainShareFailure("lee@gmail.com", new Error("Insufficient Permission")), /Insufficient Permission/);
  assert.doesNotMatch(explainShareFailure("lee@gmail.com", new Error("Insufficient Permission")), /외부 공유/);
  assert.equal(canAttachLoginEmail({ email: "safety.admin@gmail.com", coAdmin: false }, "safety.admin@gmail.com"), false);
  assert.equal(canAttachLoginEmail({ email: "park@happy.school.kr", coAdmin: true }, "safety.admin@gmail.com"), false);
  assert.equal(canAttachLoginEmail({ email: "lee@happy.school.kr", coAdmin: false }, "safety.admin@gmail.com"), true);

  const api = { token: "test-token", fetchImpl };
  const connection = await createSchoolBundle(api, {
    schoolName: "계정초등학교",
    admin: { email: "safety.admin@gmail.com", name: "김민지" },
    pin: "1357",
  });
  const loaded = await loadSchool(api, connection.spreadsheetId);
  const admin = loaded.people.find((person) => person.email === "safety.admin@gmail.com");
  assert.ok(admin);
  await savePeople(api, connection.spreadsheetId, [{ ...admin!, altEmail: "kim@hyunduk-e.goept.kr" }]);
  const again = await loadSchool(api, connection.spreadsheetId);
  assert.equal(again.people.find((person) => person.email === "safety.admin@gmail.com")?.altEmail, "kim@hyunduk-e.goept.kr");
  const joined = await rememberStaff(api, connection.spreadsheetId, {
    name: "김민지",
    email: "kim@hyunduk-e.goept.kr",
    fields: "",
    notify: true,
    phone: "",
    coAdmin: false,
    pinHash: "",
  });
  assert.equal(joined.filter((person) => person.name === "김민지").length, 1);
  assert.equal(joined.find((person) => person.email === "safety.admin@gmail.com")?.altEmail, "kim@hyunduk-e.goept.kr");
});

