export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

export type DriveFile = {
  id: string;
  name?: string;
  mimeType?: string;
  parents?: string[];
  appProperties?: Record<string, string>;
};

export type DriveFileBody = {
  name: string;
  mimeType: string;
  parents?: string[];
  appProperties?: Record<string, string>;
};

const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";

export const DRIVE_SCOPE_HINT =
  '드라이브 사용 권한이 필요해요. 다시 로그인할 때 "이 앱에서 사용하는 특정 Google Drive 파일" 항목에 꼭 체크해 주세요.';

export class GoogleApiError extends Error {
  status: number;
  insufficientScope: boolean;
  constructor(status: number, message: string, insufficientScope = false) {
    super(message);
    this.status = status;
    this.insufficientScope = insufficientScope;
  }
}

export class MissingDriveScopeError extends Error {
  constructor() {
    super(DRIVE_SCOPE_HINT);
    this.name = "MissingDriveScopeError";
  }
}

export function isInsufficientScopeMessage(message: string) {
  return /insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(message);
}

export function needsDriveConsent(error: unknown) {
  if (error instanceof MissingDriveScopeError) return true;
  return error instanceof GoogleApiError && error.insufficientScope;
}

export function explainGoogleError(error: unknown) {
  if (error instanceof MissingDriveScopeError) return DRIVE_SCOPE_HINT;
  if (error instanceof GoogleApiError) {
    if (error.status === 401) return "로그인이 만료되었습니다. 다시 로그인해 주세요.";
    if (error.status === 403 && error.insufficientScope) return DRIVE_SCOPE_HINT;
    if (error.status === 403) {
      return "이 계정으로는 파일을 열거나 수정할 수 없습니다. 관리자가 구글 계정을 편집자로 공유했는지, 학교 관리자가 이 앱을 허용했는지 확인해 주세요.";
    }
    if (error.status === 404) return "파일을 찾지 못했습니다. 초대된 파일을 한 번 선택해 주세요.";
    return error.message || "구글 드라이브에 연결하지 못했습니다.";
  }
  const raw = error instanceof Error ? error.message : "알 수 없는 오류";
  if (/popup_closed|access_denied|취소/i.test(raw)) return "로그인이 취소되었습니다.";
  return raw;
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  const data = text
    ? (JSON.parse(text) as {
        error?: { message?: string; status?: string; errors?: { reason?: string; message?: string }[] };
      })
    : {};
  if (!res.ok) {
    const message = data.error?.message || res.statusText || "요청 실패";
    const details = [
      data.error?.status || "",
      ...(data.error?.errors ?? []).map((item) => `${item.reason || ""} ${item.message || ""}`),
    ].join(" ");
    const insufficientScope = res.status === 403 && isInsufficientScopeMessage(`${message} ${details}`);
    throw new GoogleApiError(res.status, message, insufficientScope);
  }
  return data as T;
}

let refreshAccessToken: (() => Promise<string>) | null = null;
let refreshFlight: Promise<string> | null = null;
let waitForRetry = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function refreshShared() {
  if (!refreshAccessToken) throw new Error("로그인 요청을 멈췄습니다.");
  if (!refreshFlight) {
    const run = refreshAccessToken().finally(() => {
      if (refreshFlight === run) refreshFlight = null;
    });
    refreshFlight = run;
  }
  return refreshFlight;
}

export function setApiTokenRefresher(refresher: (() => Promise<string>) | null) {
  refreshAccessToken = refresher;
}

export function setRetryWait(wait: (ms: number) => Promise<void>) {
  waitForRetry = wait;
}

export function retryDelay(attempt: number) {
  const base = Math.min(8000, 200 * 2 ** attempt);
  return Math.round(base * (0.5 + Math.random()));
}

async function withRetry<T>(token: string, run: (current: string) => Promise<T>): Promise<T> {
  let current = token;
  let refreshed = false;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await run(current);
    } catch (error) {
      if (!(error instanceof GoogleApiError)) throw error;
      if (error.status === 401 && !refreshed && refreshAccessToken) {
        refreshed = true;
        current = await refreshShared();
        attempt -= 1;
        continue;
      }
      const retryable = error.status === 429 || error.status >= 500;
      if (!retryable || attempt === 4) throw error;
      await waitForRetry(retryDelay(attempt));
    }
  }
  throw new GoogleApiError(500, "요청을 끝내지 못했습니다.");
}

async function request<T>(fetchImpl: Fetcher, token: string, url: string, init: RequestInit = {}) {
  return withRetry(token, async (current) => {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${current}`);
    if (init.body && typeof init.body === "string" && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    const res = await fetchImpl(url, { ...init, headers });
    return parseJson<T>(res);
  });
}

export function driveCreate(fetchImpl: Fetcher, token: string, body: DriveFileBody) {
  return request<DriveFile>(fetchImpl, token, `${DRIVE}/files?fields=id,name,parents,mimeType`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function driveGet(fetchImpl: Fetcher, token: string, fileId: string) {
  return request<DriveFile>(
    fetchImpl,
    token,
    `${DRIVE}/files/${encodeURIComponent(fileId)}?fields=id,name,parents,mimeType,appProperties`,
  );
}

export function driveList(fetchImpl: Fetcher, token: string, q: string) {
  const url = new URL(`${DRIVE}/files`);
  url.searchParams.set("q", q);
  url.searchParams.set("fields", "files(id,name,parents,mimeType,appProperties)");
  url.searchParams.set("pageSize", "20");
  url.searchParams.set("spaces", "drive");
  return request<{ files?: DriveFile[] }>(fetchImpl, token, url.toString());
}

export function driveTrash(fetchImpl: Fetcher, token: string, fileId: string) {
  return request<DriveFile>(fetchImpl, token, `${DRIVE}/files/${encodeURIComponent(fileId)}`, {
    method: "PATCH",
    body: JSON.stringify({ trashed: true }),
  });
}

export function driveCopy(
  fetchImpl: Fetcher,
  token: string,
  fileId: string,
  body: { name: string; parents: string[]; appProperties?: Record<string, string> },
) {
  return request<DriveFile>(
    fetchImpl,
    token,
    `${DRIVE}/files/${encodeURIComponent(fileId)}/copy?fields=id,name,mimeType`,
    { method: "POST", body: JSON.stringify(body) },
  );
}

export async function driveListAll(fetchImpl: Fetcher, token: string, q: string) {
  const files: DriveFile[] = [];
  let pageToken = "";
  for (let page = 0; page < 20; page += 1) {
    const url = new URL(`${DRIVE}/files`);
    url.searchParams.set("q", q);
    url.searchParams.set("fields", "files(id,name,parents,mimeType,appProperties),nextPageToken");
    url.searchParams.set("pageSize", "100");
    url.searchParams.set("spaces", "drive");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const listed = await request<{ files?: DriveFile[]; nextPageToken?: string }>(fetchImpl, token, url.toString());
    files.push(...(listed.files ?? []));
    pageToken = listed.nextPageToken || "";
    if (!pageToken) break;
  }
  return files;
}

export function driveUpdateMedia(fetchImpl: Fetcher, token: string, fileId: string, bytes: Blob) {
  return withRetry(token, async (current) => {
    const res = await fetchImpl(`${UPLOAD}/${encodeURIComponent(fileId)}?uploadType=media`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${current}`,
        "Content-Type": bytes.type || "application/json",
      },
      body: bytes,
    });
    return parseJson<DriveFile>(res);
  });
}

export function drivePermission(
  fetchImpl: Fetcher,
  token: string,
  fileId: string,
  body: Record<string, unknown>,
  notify: boolean,
) {
  const url = `${DRIVE}/files/${encodeURIComponent(fileId)}/permissions?sendNotificationEmail=${notify ? "true" : "false"}`;
  return request<{ id?: string }>(fetchImpl, token, url, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function driveDownload(fetchImpl: Fetcher, token: string, fileId: string) {
  return withRetry(token, async (current) => {
    const res = await fetchImpl(`${DRIVE}/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${current}` },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new GoogleApiError(res.status, text || res.statusText);
    }
    return res.blob();
  });
}

export function driveUpload(
  fetchImpl: Fetcher,
  token: string,
  meta: { name: string; parents: string[]; mimeType: string; appProperties?: Record<string, string> },
  bytes: Blob,
) {
  const boundary = `safety_${Math.random().toString(16).slice(2)}`;
  const head =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: ${bytes.type || "image/jpeg"}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const body = new Blob([head, bytes, tail]);
  return withRetry(token, async (current) => {
    const res = await fetchImpl(`${UPLOAD}?uploadType=multipart&fields=id,name`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${current}`,
        "Content-Type": `multipart/related; boundary=${boundary}`,
      },
      body,
    });
    return parseJson<DriveFile>(res);
  });
}

export function sheetsGet(fetchImpl: Fetcher, token: string, spreadsheetId: string) {
  return request<{ sheets?: { properties?: { sheetId?: number; title?: string } }[] }>(
    fetchImpl,
    token,
    `${SHEETS}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
  );
}

export function sheetsBatchUpdate(fetchImpl: Fetcher, token: string, spreadsheetId: string, requests: unknown[]) {
  return request(fetchImpl, token, `${SHEETS}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ requests }),
  });
}

export function sheetsValuesBatchUpdate(
  fetchImpl: Fetcher,
  token: string,
  spreadsheetId: string,
  data: { range: string; values: string[][] }[],
) {
  return request(fetchImpl, token, `${SHEETS}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ valueInputOption: "RAW", data }),
  });
}

export function sheetsValuesGet(fetchImpl: Fetcher, token: string, spreadsheetId: string, ranges: string[]) {
  const url = new URL(`${SHEETS}/${encodeURIComponent(spreadsheetId)}/values:batchGet`);
  ranges.forEach((range) => url.searchParams.append("ranges", range));
  return request<{ valueRanges?: { range?: string; values?: string[][] }[] }>(fetchImpl, token, url.toString());
}

export function sheetsValuesUpdate(
  fetchImpl: Fetcher,
  token: string,
  spreadsheetId: string,
  range: string,
  values: string[][],
) {
  const url = `${SHEETS}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=RAW`;
  return request(fetchImpl, token, url, {
    method: "PUT",
    body: JSON.stringify({ range, values }),
  });
}

export function sheetsValuesAppend(
  fetchImpl: Fetcher,
  token: string,
  spreadsheetId: string,
  range: string,
  values: string[][],
) {
  const url = `${SHEETS}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`;
  return request(fetchImpl, token, url, {
    method: "POST",
    body: JSON.stringify({ values }),
  });
}

export function sheetsValuesClear(fetchImpl: Fetcher, token: string, spreadsheetId: string, range: string) {
  const url = `${SHEETS}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:clear`;
  return request(fetchImpl, token, url, { method: "POST", body: JSON.stringify({}) });
}

export function sheetQuery() {
  return "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false and appProperties has { key='role' and value='sheet' }";
}

export function photoQuery(parentId: string) {
  return `name = '안전점검사진' and '${parentId}' in parents and trashed = false and appProperties has { key='role' and value='photos' }`;
}
