import {
  driveDownload,
  drivePermission,
  GoogleApiError,
  sheetsBatchUpdate,
  sheetsGet,
  sheetsValuesAppend,
  sheetsValuesGet,
  sheetsValuesUpdate,
  type Fetcher,
} from "./google-rest";
import { personEmails } from "./accounts";
import { sheetPreviewBlob } from "./photo";
import { SHEET_PREVIEWS } from "./types";

type Api = { token: string; fetchImpl?: Fetcher };

const PREVIEW_HEADERS = ["파일ID", "데이터"];
/** 시트 칸 글자 수 한도보다 작게 둡니다. */
export const PREVIEW_TEXT_LIMIT = 45000;

function fetchOf(api: Api): Fetcher {
  return api.fetchImpl ?? fetch;
}

function rangeFor(a1: string) {
  return `'${SHEET_PREVIEWS}'!${a1}`;
}

export function photoReaderEmails(input: {
  adminEmail?: string;
  extraEmails?: string[];
  people?: { email?: string; altEmail?: string; coAdmin?: boolean }[];
  uploaderEmail?: string;
}) {
  const emails = new Set<string>();
  const add = (value?: string) => {
    const email = (value || "").trim().toLowerCase();
    if (email.includes("@")) emails.add(email);
  };
  add(input.adminEmail);
  for (const email of input.extraEmails || []) add(email);
  for (const person of input.people || []) {
    if (person.coAdmin) {
      for (const email of personEmails(person)) add(email);
    }
  }
  const admin = (input.adminEmail || "").trim().toLowerCase();
  const owner = (input.people || []).find((person) => personEmails(person).includes(admin));
  if (owner) {
    for (const email of personEmails(owner)) add(email);
  }
  const uploader = (input.uploaderEmail || "").trim().toLowerCase();
  if (uploader) emails.delete(uploader);
  return [...emails];
}

/** 안내 그림·방금 찍은 사진·체험 사진은 주소 그대로 보여 줍니다. */
export function photoNeedsDriveFetch(id: string, url: string) {
  if (!id) return false;
  if (/^(data:|blob:)/i.test(url)) return false;
  if (/^guide\//i.test(url) || url.startsWith("/guide/") || url.includes("/guide/")) return false;
  return true;
}

export async function blobToBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = "";
  const step = 0x8000;
  for (let index = 0; index < bytes.length; index += step) {
    text += String.fromCharCode(...bytes.subarray(index, index + step));
  }
  return btoa(text);
}

export function base64ToBlob(data: string, type = "image/jpeg") {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

export async function sharePhotoReaders(api: Api, fileId: string, emails: string[]) {
  const seen = new Set<string>();
  for (const email of emails) {
    const normalized = email.trim().toLowerCase();
    if (!normalized.includes("@") || seen.has(normalized)) continue;
    seen.add(normalized);
    await drivePermission(
      fetchOf(api),
      api.token,
      fileId,
      { type: "user", role: "reader", emailAddress: normalized },
      false,
    ).catch(() => undefined);
  }
}

function previewTabMissing(error: unknown) {
  return error instanceof GoogleApiError && error.status === 400 && /Unable to parse range/i.test(error.message);
}

/** 한 화면의 사진이 칸 전체를 반복해서 받지 않게 잠깐만 같이 씁니다. 다른 사람이 넣은 미리보기를 오래 가리지 않습니다. */
const PREVIEW_SNAPSHOT_MS = 2000;
const previewCache = new Map<string, { at: number; rows: Map<string, string> }>();
const previewLoads = new Map<string, Promise<Map<string, string>>>();

function rememberPreview(spreadsheetId: string, fileId: string, data: string) {
  const hit = previewCache.get(spreadsheetId);
  if (!hit) return;
  hit.rows.set(fileId, data);
}

async function sheetTitles(api: Api, spreadsheetId: string) {
  const meta = await sheetsGet(fetchOf(api), api.token, spreadsheetId);
  return new Set((meta.sheets ?? []).map((sheet) => sheet.properties?.title || ""));
}

async function ensurePreviewSheet(api: Api, spreadsheetId: string) {
  const titles = await sheetTitles(api, spreadsheetId);
  if (!titles.has(SHEET_PREVIEWS)) {
    try {
      await sheetsBatchUpdate(fetchOf(api), api.token, spreadsheetId, [
        { addSheet: { properties: { title: SHEET_PREVIEWS, gridProperties: { frozenRowCount: 1 } } } },
      ]);
    } catch {
      const again = await sheetTitles(api, spreadsheetId);
      if (!again.has(SHEET_PREVIEWS)) throw new Error("사진보기 칸을 만들지 못했습니다.");
    }
  }
  const header = await sheetsValuesGet(fetchOf(api), api.token, spreadsheetId, [rangeFor("A1:B1")])
    .then((got) => got.valueRanges?.[0]?.values?.[0] || [])
    .catch(() => [] as string[]);
  if (!(header[0] || "").trim()) {
    await sheetsValuesUpdate(fetchOf(api), api.token, spreadsheetId, rangeFor("A1:B1"), [PREVIEW_HEADERS]);
  }
}

async function loadPreviewRows(api: Api, spreadsheetId: string) {
  try {
    const got = await sheetsValuesGet(fetchOf(api), api.token, spreadsheetId, [rangeFor("A:B")]);
    const rows = got.valueRanges?.[0]?.values ?? [];
    const found = new Map<string, string>();
    rows.forEach((row) => {
      const id = (row[0] || "").trim();
      const data = (row[1] || "").trim();
      if (!id || id === "파일ID" || !data) return;
      if (!found.has(id)) found.set(id, data);
    });
    return found;
  } catch (error) {
    if (previewTabMissing(error)) return new Map<string, string>();
    throw error;
  }
}

function reloadPreviewRows(api: Api, spreadsheetId: string) {
  const pending = previewLoads.get(spreadsheetId);
  if (pending) return pending;
  const load = loadPreviewRows(api, spreadsheetId)
    .then((rows) => {
      previewCache.set(spreadsheetId, { at: Date.now(), rows });
      return rows;
    })
    .finally(() => {
      previewLoads.delete(spreadsheetId);
    });
  previewLoads.set(spreadsheetId, load);
  return load;
}

export async function readPhotoPreviewRows(api: Api, spreadsheetId: string) {
  const hit = previewCache.get(spreadsheetId);
  if (hit && Date.now() - hit.at < PREVIEW_SNAPSHOT_MS) return hit.rows;
  return reloadPreviewRows(api, spreadsheetId);
}

/** 한 파일의 축소본만 고칩니다. 다른 파일 칸은 다시 쓰지 않습니다. */
export function previewUpsertPlan(rows: string[][], fileId: string, data: string, matchId = fileId) {
  let sheetRow = 0;
  rows.forEach((row, index) => {
    if (index === 0) return;
    const id = (row[0] || "").trim();
    if ((id === fileId || id === matchId) && !sheetRow) sheetRow = index + 1;
  });
  if (sheetRow) return { action: "update" as const, row: sheetRow, values: [[fileId, data]] };
  return { action: "append" as const, values: [[fileId, data]] };
}

async function upsertPreview(api: Api, spreadsheetId: string, fileId: string, data: string, matchId = fileId) {
  await ensurePreviewSheet(api, spreadsheetId);
  const got = await sheetsValuesGet(fetchOf(api), api.token, spreadsheetId, [rangeFor("A:B")]);
  const rows = got.valueRanges?.[0]?.values ?? [];
  const plan = previewUpsertPlan(rows, fileId, data, matchId);
  if (plan.action === "update") {
    await sheetsValuesUpdate(fetchOf(api), api.token, spreadsheetId, rangeFor(`A${plan.row}:B${plan.row}`), plan.values);
    return;
  }
  await sheetsValuesAppend(fetchOf(api), api.token, spreadsheetId, rangeFor("A:B"), plan.values);
}

export async function savePhotoPreview(api: Api, spreadsheetId: string, fileId: string, data: string) {
  const id = fileId.trim();
  const text = data.trim();
  if (!id || !text || text.length > PREVIEW_TEXT_LIMIT) return;
  await upsertPreview(api, spreadsheetId, id, text);
  rememberPreview(spreadsheetId, id, text);
}

/** 복사본은 링크 공개가 아닙니다. 미리보기가 없으면 복사한 파일로 하나 만들어 둡니다. */
export async function ensureCopiedPhotoPreview(api: Api, spreadsheetId: string, fileId: string) {
  const id = fileId.trim();
  if (!spreadsheetId || !id) return;
  const rows = await readPhotoPreviewRows(api, spreadsheetId);
  if (rows.has(id)) return;
  const blob = await driveDownload(fetchOf(api), api.token, id);
  const preview = await sheetPreviewBlob(blob);
  if (!preview) return;
  await savePhotoPreview(api, spreadsheetId, id, await blobToBase64(preview));
}

export async function loadPhotoPreview(api: Api, spreadsheetId: string, fileId: string) {
  const id = fileId.trim();
  if (!id) return null;
  try {
    const rows = await readPhotoPreviewRows(api, spreadsheetId);
    const data = rows.get(id);
    if (!data) return null;
    return base64ToBlob(data);
  } catch {
    return null;
  }
}

/** 복사된 파일 ID로 축소본 칸을 옮깁니다. 예전 파일의 공유 설정은 바꾸지 않습니다. */
export async function relocatePhotoPreviews(
  api: Api,
  sourceSpreadsheetId: string,
  destSpreadsheetId: string,
  copied: Record<string, { id: string }>,
) {
  if (!sourceSpreadsheetId || !destSpreadsheetId) return;
  const rows = await readPhotoPreviewRows(api, sourceSpreadsheetId);
  if (!rows.size) return;
  for (const [id, data] of rows) {
    const moved = copied[id]?.id || id;
    if (sourceSpreadsheetId === destSpreadsheetId && moved === id) continue;
    await upsertPreview(api, destSpreadsheetId, moved, data, sourceSpreadsheetId === destSpreadsheetId ? id : moved);
  }
}
