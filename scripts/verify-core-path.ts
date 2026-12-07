import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { canOpenAdminTab, isSchoolOwner } from "../src/lib/access";
import { hasRemoteUpdate } from "../src/lib/app-version";
import { DEVELOPER_EMAIL, DEVELOPER_NAME, developerContact, shortVersion } from "../src/lib/appInfo";
import { withBase } from "../src/lib/base-path";
import { hashPin, normCycle, periodOf, placeCycle, seoulStamp } from "../src/lib/format";
import { appendAdminLog, auditCells } from "../src/lib/school-data";
import { diffPlaces, parsePlaceRows } from "../src/lib/places-import";
import { buildGongmun } from "../src/lib/gongmun";
import { monthSnapshot, reminderText } from "../src/lib/month-result";
import { buildDocx, buildHwpx, zipText } from "../src/lib/office-export";
import { embedReportPhotos } from "../src/lib/pdf";
import { buildReport, nextEvidenceDate } from "../src/lib/report";
import { driveDownload, driveGet, driveList, driveUpdateMedia, driveUpload, explainGoogleError, GoogleApiError, needsDriveConsent, retryDelay, setApiTokenRefresher, setRetryWait, type Fetcher } from "../src/lib/google-rest";
import {
  DRIVE_FILE_SCOPE,
  EMAIL_SCOPE,
  listingFailureAction,
  nextLoginScreen,
  PROFILE_SCOPE,
  requiredScopeStatus,
} from "../src/lib/auth";
import {
  appendRecord,
  copySchool,
  createSchoolBundle,
  findSchools,
  loadSchool,
  rememberStaff,
  saveLegal,
  saveLocations,
  saveRecords,
  saveReportPdf,
  recopySchoolFiles,
  shareWithEmails,
  uploadEvidenceFile,
  uploadPhoto,
} from "../src/lib/school-data";
import { applyCopiedFiles, readHandoverResume, writeHandoverResume } from "../src/lib/photo-copy";
import { blankLocation } from "../src/lib/school-data";
import type { Fault, Location } from "../src/lib/types";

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
    assert.ok(text.includes("image/jpeg") || text.includes("application/pdf") || text.includes("application/json") || text.includes("wordprocessingml") || text.includes("application/hwp+zip"));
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
  const saved = await saveReportPdf(api, connection.rootFolderId, pdf, "2026학년도_현덕초등학교_안전점검보고서_2026-12_그록.pdf");
  const reportFolder = [...files.values()].find((file) => file.name === "안전점검보고서PDF_그록" && !file.trashed);
  assert.equal(reportFolder?.parents[0], connection.rootFolderId);
  assert.equal(files.get(saved.id)?.parents[0], reportFolder?.id);
  assert.equal(files.get(saved.id)?.mimeType, "application/pdf");
  await saveReportPdf(api, connection.rootFolderId, pdf, "다시.pdf");
  assert.equal([...files.values()].filter((file) => file.name === "안전점검보고서PDF_그록" && !file.trashed).length, 1);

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
  const report = await saveReportPdf(api, connection.rootFolderId, pdf, "2026학년도_복사초등학교_안전점검보고서_연간_그록.pdf");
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
  assert.equal(reportCopy?.name, "2026학년도_복사초등학교_안전점검보고서_연간_그록.pdf");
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
    kind: "month",
    ym: "2026-12",
    today: "2026-12-04",
    author: "safety.admin@gmail.com",
  });
  assert.match(built.html, /2026학년도 현덕초등학교 12월 시설 안전점검 결과 보고/);
  assert.match(built.html, /점검 장소/);
  assert.match(built.html, /점검한 장소/);
  assert.match(built.html, /이상 없음/);
  assert.match(built.html, /이상 발견/);
  assert.match(built.html, /조치 완료/);
  assert.match(built.html, /미조치/);
  assert.match(built.html, /담당자별 점검 현황/);
  assert.match(built.html, /2026년 12월 \(2026-12-01 ~ 2026-12-31\)/);
  assert.match(built.html, /장소별 점검 현황/);
  assert.match(built.html, /이상발견 1/);
  assert.match(built.html, /조치중/);
  assert.match(built.html, /콘센트 파손 \(긴급\)/);
  assert.equal(built.html.includes(">접수<"), false);
  assert.equal(built.filename, "2026학년도_현덕초등학교_안전점검결과보고_2026-12_그록.pdf");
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
  assert.match(year.filename, /연간_그록\.pdf$/);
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
  const checked = placeCycle(
    { ...loc, cycle: "매일" },
    [{ id: "r", at: "2026-12-04T01:00:00.000Z", checker: "김", locType: "교내", location: "교무실", field: "전체", item: "이상 없음", etc: "", memo: "", status: "양호", due: "", owner: "", ownerEmail: "", beforeId: "", beforeUrl: "", afterId: "", afterUrl: "", doneAt: "", doneNote: "", locId: "L1", urgent: false, method: "", test: false }],
    4,
    friday,
  );
  assert.equal(checked.state, "done");
  const hidden = placeCycle(
    { ...loc, cycle: "매일" },
    [{ id: "t", at: "2026-12-04T01:00:00.000Z", checker: "김", locType: "교내", location: "교무실", field: "전체", item: "이상 없음", etc: "", memo: "", status: "양호", due: "", owner: "", ownerEmail: "", beforeId: "", beforeUrl: "", afterId: "", afterUrl: "", doneAt: "", doneNote: "", locId: "L1", urgent: false, method: "", test: true }],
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
    [{ id: "ok", at: "2026-12-11T01:00:00.000Z", checker: "김", locType: "교내", location: "교무실", field: "전체", item: "이상 없음", etc: "", memo: "", status: "양호", due: "", owner: "", ownerEmail: "", beforeId: "", beforeUrl: "", afterId: "", afterUrl: "", doneAt: "", doneNote: "", locId: "L1", urgent: false, method: "", test: false }],
    4,
    later,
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
  const december = monthSnapshot({ school: "현덕초등학교", ym: "2026-12", locations, records });
  assert.equal(december.checkedPlaces, 4);
  assert.equal(december.missedPlaces, 1);
  assert.equal(december.badPlaces, 3);
  assert.equal(december.okPlaces, 1);
  assert.equal(december.openFaults, 2);
  assert.equal(december.doneFaults, 1);
  assert.equal(december.completionPct, 80);
  assert.deepEqual(december.places.map((item) => item.locId), ["B", "D", "E", "C", "A"]);
  assert.equal(december.faults.some((item) => item.test), false);
  const november = monthSnapshot({ school: "현덕초등학교", ym: "2026-11", locations, records });
  assert.equal(november.checkedPlaces, 1);
  assert.equal(november.faults.some((item) => item.id === "b"), false);
  assert.match(reminderText(december), /장소C/);
  assert.match(reminderText(december), /최/);
});

test("결과 보고서에는 그 달의 조치 내용과 사진만 들어간다", () => {
  const loc: Location = {
    id: "L1",
    type: "교내",
    building: "본관",
    floor: "1층",
    place: "과학실",
    owner: "최도윤",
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
  };
  const base: Fault = {
    id: "open",
    at: "2026-12-04T12:00:00.000Z",
    checker: "최도윤",
    locType: "교내",
    location: "과학실",
    field: "전기",
    item: "<script>alert(1)</script>",
    etc: "",
    memo: "실험대",
    status: "수리중",
    due: "2026-12-20",
    owner: "최도윤",
    ownerEmail: "",
    beforeId: "",
    beforeUrl: "data:image/jpeg;base64,abc",
    afterId: "",
    afterUrl: "",
    doneAt: "",
    doneNote: "업체 연락함",
    locId: "L1",
    urgent: false,
    method: "업체 수리",
    test: false,
  };
  const done: Fault = { ...base, id: "done", status: "완료", item: "전등", doneAt: "2026-12-06T12:00:00.000Z", doneNote: "교체함", beforeUrl: "", method: "" };
  const older: Fault = { ...base, id: "old", at: "2026-11-02T12:00:00.000Z", status: "접수", doneNote: "", method: "" };
  const built = buildReport({
    school: "현덕초등학교",
    yearMode: "school",
    locations: [loc],
    records: [base, done, older],
    kind: "month",
    ym: "2026-12",
    today: "2026-12-07",
    signature: false,
  });
  assert.match(built.html, /업체 연락함/);
  assert.match(built.html, /업체 수리/);
  assert.match(built.html, /&lt;script&gt;/);
  assert.equal(built.html.includes("<script>"), false);
  assert.match(built.html, /2026-12-06/);
  assert.match(built.html, /<b>1<\/b>미조치/);
  assert.equal(built.html.includes("점검 책임자"), false);
  assert.match(built.html, /<img src="data:image\/jpeg/);
  assert.match(built.html, /사진 없음/);
  assert.match(built.filename, /결과보고/);
  assert.match(built.filename, /2026-12/);
  assert.match(built.filename, /현덕초등학교/);
});

test("결과 사진 임베드는 드라이브 API만 쓰고 권한 없는 칸은 비운다", async () => {
  files.set("photo-ok", {
    id: "photo-ok",
    name: "before.jpg",
    mimeType: "image/jpeg",
    parents: [],
    trashed: false,
    appProperties: {},
    bytes: Uint8Array.from([255, 216, 255, 217]),
  });
  files.set("photo-no", {
    id: "photo-no",
    name: "after.jpg",
    mimeType: "image/jpeg",
    parents: [],
    trashed: false,
    appProperties: { blockRead: "1" },
    bytes: Uint8Array.from([1]),
  });
  let google = 0;
  let downloads = 0;
  const wrapped: Fetcher = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "drive.google.com") google += 1;
    if (url.searchParams.get("alt") === "media") downloads += 1;
    return fetchImpl(input, init);
  };
  const html = [
    '<div class="ph" data-photo-id="photo-ok" data-photo-url="">사진 없음</div>',
    '<div class="ph" data-photo-id="" data-photo-url="https://drive.google.com/thumbnail?id=photo-ok&amp;sz=w1280">사진 없음</div>',
    '<div class="ph" data-photo-id="photo-no" data-photo-url="https://drive.google.com/thumbnail?id=photo-no&amp;sz=w1280">사진 없음</div>',
  ].join("");
  const next = await embedReportPhotos(html, [], { token: "test-token", fetchImpl: wrapped });
  assert.equal(google, 0);
  assert.ok(downloads >= 2);
  assert.match(next, /data:image\/jpeg/);
  assert.match(next, /사진 없음/);
});

test("공문 초안은 기안문 항목과 결과 숫자를 담는다", () => {
  const loc: Location = {
    id: "L1",
    type: "교내",
    building: "",
    floor: "",
    place: "과학실",
    owner: "최",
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
  };
  const fault: Fault = {
    id: "b",
    at: "2026-12-04T12:00:00.000Z",
    checker: "최",
    locType: "교내",
    location: "과학실",
    field: "전기",
    item: "콘센트",
    etc: "",
    memo: "",
    status: "접수",
    due: "",
    owner: "최",
    ownerEmail: "",
    beforeId: "",
    beforeUrl: "",
    afterId: "",
    afterUrl: "",
    doneAt: "",
    doneNote: "교체함",
    locId: "L1",
    urgent: false,
    method: "",
    test: false,
  };
  const snapshot = monthSnapshot({ school: "현덕초등학교", ym: "2026-12", locations: [loc], records: [fault] });
  const draft = buildGongmun({
    snapshot,
    pdfFilename: "2026학년도_현덕초등학교_안전점검결과보고_2026-12_그록.pdf",
    receiver: "교육장",
    related: "관련 공문 1호",
    sender: "현덕초등학교장",
    drafter: "김민지",
    today: "2026-12-07",
  });
  assert.equal(draft.title, "2026년 12월 학교 시설 안전점검 결과 보고");
  for (const text of ["목적", "기간", "대상", "결과 요약", "조치 계획", "붙임", "2026학년도_현덕초등학교_안전점검결과보고_2026-12_그록.pdf", "끝.", "현덕초등학교", "현덕초등학교장", "교육장", "관련 공문 1호"]) {
    assert.match(draft.bodyText, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.ok(draft.bodyText.indexOf("1. ") < draft.bodyText.indexOf("가. "));
  assert.ok(draft.bodyText.indexOf("가. ") < draft.bodyText.indexOf("1) "));
  assert.match(draft.bodyText, /과학실/);
  assert.match(draft.bodyText, new RegExp(String(snapshot.checkedPlaces)));
  const clear = monthSnapshot({ school: "현덕초등학교", ym: "2026-12", locations: [loc], records: [{ ...fault, status: "양호", doneNote: "" }] });
  const doneDraft = buildGongmun({ snapshot: clear, pdfFilename: "결과.pdf", today: "2026-12-07" });
  assert.match(doneDraft.bodyText, /조치는 완료하였습니다/);
  assert.equal(doneDraft.bodyText.includes("담당자에게 안내"), false);
});

test("공문 docx와 hwpx는 본문을 넣고 자리표시자를 남기지 않는다", async () => {
  const body = "제목: 2026년 12월 학교 시설 안전점검 결과 보고\n<script>";
  const docx = await buildDocx(body);
  const docxBytes = new Uint8Array(await docx.arrayBuffer());
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.match(await zipText(docx, "word/document.xml"), /2026년 12월 학교 시설 안전점검 결과 보고/);
  assert.match(await zipText(docx, "word/document.xml"), /&lt;script&gt;/);
  const template = readFileSync(new URL("../public/templates/gongmun-result.hwpx", import.meta.url));
  const hwpx = await buildHwpx(`${body}\n둘째 줄`, template.buffer.slice(template.byteOffset, template.byteOffset + template.byteLength));
  const section = await zipText(hwpx, "Contents/section0.xml");
  assert.equal(section.includes("[[BODY]]"), false);
  assert.match(section, /&lt;script&gt;/);
  assert.equal(section.includes("<script>"), false);
  assert.match(section, /둘째 줄/);
});
