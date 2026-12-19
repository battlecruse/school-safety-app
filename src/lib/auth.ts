import type { User } from "./types";
import { GoogleApiError, MissingDriveScopeError } from "./google-rest";

export const EMAIL_SCOPE = "https://www.googleapis.com/auth/userinfo.email";
export const PROFILE_SCOPE = "https://www.googleapis.com/auth/userinfo.profile";
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** 로그인 버튼이 잠시 멈춘 동안 보여줄 단계입니다. */
export function loginBusyLabel(step: "auth" | "open" | "search") {
  if (step === "open") return "학교 데이터를 불러오는 중";
  if (step === "search") return "드라이브에서 학교 데이터를 찾는 중";
  return "구글에 로그인하는 중";
}

/** 로그인에 요청하는 범위입니다. */
export const LOGIN_SCOPES = [EMAIL_SCOPE, PROFILE_SCOPE, DRIVE_FILE_SCOPE];
const SCOPES = LOGIN_SCOPES.join(" ");

const GIS = "https://accounts.google.com/gsi/client";
const GAPI = "https://apis.google.com/js/api.js";

export const CONNECTION_KEY = "safety.connection.v1";
export const LOGIN_HINT_KEY = "safety.loginHint";
export const TOKEN_STORE_KEY = "safety.access.v1";
export const SILENT_AUTH_MS = 5000;

export type AccessTokenRequest = { prompt: "" | "consent" | "select_account"; hint?: string; login_hint?: string };

export type TokenRequestPlan =
  | { action: "reuse" }
  | { action: "request"; prompt: "" | "consent" | "select_account"; hint: string; login_hint: string };

/**
 * 유효한 토큰은 그대로 씁니다.
 * 조용한 갱신은 마지막 계정으로 받고, 로그인 버튼은 계정 선택 창을 엽니다.
 * 권한만 다시 받을 때는 같은 계정으로 동의 화면을 엽니다.
 * 도메인(hd)으로 개인 지메일이나 학교 계정을 막지 않습니다.
 */
export function tokenRequestPlan(input: {
  tokenValid: boolean;
  interactive: boolean;
  loginHint: string;
  chooseAccount?: boolean;
}): TokenRequestPlan {
  if (input.tokenValid) return { action: "reuse" };
  if (input.interactive && input.chooseAccount) {
    return { action: "request", prompt: "select_account", hint: "", login_hint: "" };
  }
  const hint = input.loginHint.trim().toLowerCase();
  const prompt = input.interactive ? "consent" : "";
  return { action: "request", prompt, hint, login_hint: hint };
}

export function readLoginHint(storage: { getItem(key: string): string | null }) {
  return storage.getItem(LOGIN_HINT_KEY)?.trim().toLowerCase() || "";
}

export function writeLoginHint(storage: { setItem(key: string, value: string): void }, email: string) {
  const hint = email.trim().toLowerCase();
  if (!hint.includes("@")) return;
  storage.setItem(LOGIN_HINT_KEY, hint);
}

export function clearLoginHint(storage: { removeItem(key: string): void }) {
  storage.removeItem(LOGIN_HINT_KEY);
}

/** 이 브라우저의 학교 연결만 끊습니다. 드라이브 기록은 지우지 않습니다. */
export function browserDisconnectPlan() {
  return {
    phase: "welcome" as const,
    clearConnection: true,
    clearTokens: true,
    clearAdminSession: true,
    clearLoginHint: true,
    keepDriveRecords: true,
    keepCalendarEvents: true,
  };
}

export type StoredAccess = {
  accessToken: string;
  expiry: number;
};

const EMPTY_ACCESS: StoredAccess = { accessToken: "", expiry: 0 };

export function parseStoredAccess(raw: string | null): StoredAccess {
  if (!raw) return { ...EMPTY_ACCESS };
  try {
    const data = JSON.parse(raw) as Partial<StoredAccess>;
    return {
      accessToken: typeof data.accessToken === "string" ? data.accessToken : "",
      expiry: typeof data.expiry === "number" ? data.expiry : 0,
    };
  } catch {
    return { ...EMPTY_ACCESS };
  }
}

/** 만료가 임박한 토큰은 비우고, 남은 토큰만 다시 씁니다. */
export function usableStoredAccess(stored: StoredAccess, now = Date.now(), skew = 60_000): StoredAccess {
  return {
    accessToken: stored.accessToken && stored.expiry > now + skew ? stored.accessToken : "",
    expiry: stored.accessToken && stored.expiry > now + skew ? stored.expiry : 0,
  };
}

/** 아직 쓸 수 있는 액세스 토큰이 있는 저장소를 고릅니다. */
export function mergeStoredAccess(current: StoredAccess, incoming: StoredAccess, now = Date.now(), skew = 60_000): StoredAccess {
  const here = usableStoredAccess(current, now, skew);
  const there = usableStoredAccess(incoming, now, skew);
  if (here.accessToken) return here;
  return there;
}

/** 조용한 복원 중 401은 동의 화면으로 넘기지 않습니다. 사용자가 로그인 버튼을 눌렀을 때만 다시 받습니다. */
export function retryInteractiveOn401(status: number, interactive: boolean) {
  return interactive && status === 401;
}

/** 새로고침 직후 로딩 화면을 유지할 경로입니다. silent와 enter만 토큰 확인을 하고, 그 확인은 짧은 시간 안에 끝냅니다. */
export function sessionEntryPlan(input: { online: boolean; demo: boolean; hasConnection: boolean; blockedQuery: boolean; tokenValid: boolean; loginHint: string }): "enter" | "silent" | "welcome" {
  if (input.demo || !input.online || !input.hasConnection || input.blockedQuery) return "welcome";
  if (input.tokenValid) return "enter";
  if (input.loginHint.trim()) return "silent";
  return "welcome";
}

export function shouldApplyTokenResult(requestId: number, activeId: number) {
  return requestId === activeId;
}

/** 조용한 갱신의 시간 제한은 그 요청이 아직 살아 있을 때만 끊습니다. */
export function deadlineAbandonsRequest(input: { timedOutId: number; activeId: number; pendingId: number | null }) {
  return input.pendingId === input.timedOutId && input.timedOutId === input.activeId;
}

/** 조용한 요청이 팝업 차단 등으로 끝나지 않아도 ms 안에 끊습니다. */
export function withDeadline<T>(work: Promise<T>, ms: number, onTimeout?: () => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      onTimeout?.();
      reject(new Error("시간 안에 응답하지 못했습니다."));
    }, ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error("로그인 실패"));
      },
    );
  });
}

export function rememberSignedInEmail(email: string) {
  try {
    if (typeof localStorage === "undefined") return;
    writeLoginHint(localStorage, email);
  } catch {
    /* 힌트를 남기지 못해도 이번 로그인은 유지됩니다. */
  }
}

function currentLoginHint() {
  try {
    if (typeof localStorage === "undefined") return "";
    return readLoginHint(localStorage);
  } catch {
    return "";
  }
}

function requestOptions(plan: Extract<TokenRequestPlan, { action: "request" }>): AccessTokenRequest {
  const options: AccessTokenRequest = { prompt: plan.prompt };
  if (plan.hint) {
    options.hint = plan.hint;
    options.login_hint = plan.login_hint;
  }
  return options;
}

let accessToken = "";
let expiry = 0;
let driveScopeGranted = false;
let client: { requestAccessToken: (options: AccessTokenRequest) => void } | null = null;
let tokenRequest = 0;
let pending: { id: number; resolve: (token: string) => void; reject: (error: Error) => void } | null = null;

/** 예전 버전이 localStorage에 남긴 접근 토큰은 읽지 않고 지웁니다. */
export function dropLegacyAccessToken(storage: { removeItem(key: string): void } | null = browserLocalStorage()) {
  if (!storage) return;
  try { storage.removeItem(TOKEN_STORE_KEY); } catch { /* 지울 수 없어도 토큰은 다시 저장하지 않습니다. */ }
}

function browserLocalStorage() {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

function tokenStorages(): Array<{ getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }> {
  const found: Array<{ getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }> = [];
  try {
    if (typeof sessionStorage !== "undefined") found.push(sessionStorage);
  } catch { /* 저장소를 열 수 없으면 메모리만 씁니다. */ }
  return found;
}

function persistTokens() {
  dropLegacyAccessToken();
  const raw = JSON.stringify({ accessToken, expiry, drive: driveScopeGranted });
  for (const storage of tokenStorages()) {
    try {
      if (!accessToken) storage.removeItem(TOKEN_STORE_KEY);
      else storage.setItem(TOKEN_STORE_KEY, raw);
    } catch { /* 토큰을 남기지 못해도 이번 화면은 유지됩니다. */ }
  }
}

export function restoreStoredAccess(storages: Array<{ getItem(key: string): string | null }> = tokenStorages(), now = Date.now()) {
  dropLegacyAccessToken();
  let current: StoredAccess = { accessToken, expiry };
  let drive = Boolean(accessToken && expiry > now + 60_000 && driveScopeGranted);
  for (const storage of storages) {
    let raw: string | null = null;
    try { raw = storage.getItem(TOKEN_STORE_KEY); } catch { raw = null; }
    const next = mergeStoredAccess(current, parseStoredAccess(raw), now);
    if (next.accessToken && next.accessToken !== current.accessToken) {
      try {
        const data = JSON.parse(raw || "{}") as { drive?: boolean };
        drive = data.drive !== false;
      } catch {
        drive = true;
      }
    }
    current = next;
  }
  accessToken = current.accessToken;
  expiry = current.expiry;
  driveScopeGranted = Boolean(current.accessToken) && drive;
}

dropLegacyAccessToken();

export function hasFreshAccessToken() {
  restoreStoredAccess();
  return Boolean(accessToken && Date.now() < expiry - 60_000);
}

export function abandonTokenRequest(requestId?: number) {
  if (requestId !== undefined && !deadlineAbandonsRequest({
    timedOutId: requestId,
    activeId: tokenRequest,
    pendingId: pending?.id ?? null,
  })) return;
  tokenRequest += 1;
  const current = pending;
  pending = null;
  current?.reject(new Error("로그인 요청을 멈췄습니다."));
}

type ScopeResponse = { scope?: string };

type ScopeChecker = (tokenResponse: ScopeResponse, firstScope: string, ...restScopes: string[]) => boolean;

/** `unknown` means the token response did not say which scopes were granted. */
export function requiredScopeStatus(
  response: ScopeResponse,
  hasGrantedAllScopes?: ScopeChecker,
): "ok" | "drive" | "profile" | "unknown" {
  if (hasGrantedAllScopes) {
    if (!hasGrantedAllScopes(response, DRIVE_FILE_SCOPE)) return "drive";
    if (!hasGrantedAllScopes(response, EMAIL_SCOPE, PROFILE_SCOPE)) return "profile";
    return "ok";
  }
  const granted = grantedSet(response);
  if (granted.size === 0) return "unknown";
  if (!granted.has(DRIVE_FILE_SCOPE)) return "drive";
  if (!granted.has(EMAIL_SCOPE) || !granted.has(PROFILE_SCOPE)) return "profile";
  return "ok";
}

function grantedSet(response: ScopeResponse) {
  return new Set((response.scope ?? "").split(/\s+/).filter(Boolean));
}

export function hasDriveScopeGrant() {
  return driveScopeGranted;
}

/** A brand-new admin has no saved sheet. Listing must not block the first-run screen once drive.file is granted. */
export function listingFailureAction(input: {
  driveScopeGranted: boolean;
  freshAdmin: boolean;
  insufficientScope: boolean;
}): "consent" | "empty" | "error" {
  if (input.insufficientScope && !input.driveScopeGranted) return "consent";
  if (input.freshAdmin) return "empty";
  if (input.insufficientScope) return "consent";
  return "error";
}

export function nextLoginScreen(schoolCount: number, linkKind: "join" | "handover" | null, freshAdmin = false) {
  if (linkKind === "handover") return "handover" as const;
  if (linkKind === "join") return "join" as const;
  if (schoolCount === 1) return "ready" as const;
  if (freshAdmin && schoolCount === 0) return "setup" as const;
  return "choose" as const;
}

export function getClientConfig() {
  const cfg = typeof window === "undefined" ? undefined : window.APP_CONFIG;
  return {
    clientId: cfg?.GOOGLE_CLIENT_ID?.trim() ?? "",
    apiKey: cfg?.GOOGLE_API_KEY?.trim() ?? "",
    appId: cfg?.GOOGLE_APP_ID?.trim() ?? "",
  };
}

export function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const found = document.querySelector(`script[src="${src}"]`);
    if (found) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("구글 스크립트를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요."));
    document.head.appendChild(script);
  });
}

export async function ensureGoogle() {
  const { clientId } = getClientConfig();
  if (!clientId) {
    throw new Error("구글 로그인이 아직 설정되지 않았습니다. config.js에 클라이언트 ID를 넣은 뒤 다시 열어 주세요.");
  }
  await loadScript(GIS);
  if (!window.google?.accounts?.oauth2) {
    throw new Error("구글 로그인을 시작하지 못했습니다.");
  }
  if (!client) {
    const oauth2 = window.google.accounts.oauth2;
    client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      include_granted_scopes: true,
      callback: (response) => {
        if (response.error || !response.access_token) {
          if (pending && pending.id === tokenRequest) {
            pending.reject(new Error(response.error || "로그인 실패"));
            pending = null;
          }
          return;
        }
        const status = requiredScopeStatus(response, oauth2.hasGrantedAllScopes?.bind(oauth2));
        if (!pending || pending.id !== tokenRequest) return;
        const current = pending;
        pending = null;
        if (status === "drive" || status === "profile") {
          accessToken = "";
          expiry = 0;
          driveScopeGranted = false;
          persistTokens();
          current.reject(
            status === "drive"
              ? new MissingDriveScopeError()
              : new Error("이름과 구글 계정 권한이 필요해요. 다시 로그인할 때 계정 정보에 체크해 주세요."),
          );
          return;
        }
        acceptAccessToken(response.access_token, response.expires_in ?? 3600, status === "ok");
        current.resolve(accessToken);
      },
    });
  }
  return client;
}

export function clearToken() {
  const current = accessToken;
  accessToken = "";
  expiry = 0;
  driveScopeGranted = false;
  persistTokens();
  abandonTokenRequest();
  if (current && typeof window !== "undefined" && window.google?.accounts?.oauth2?.revoke) {
    window.google.accounts.oauth2.revoke(current);
  }
}

type SilentFlight = {
  id: number;
  promise: Promise<string>;
  resolve: (token: string) => void;
  settled: boolean;
};

let silentFlight: SilentFlight | null = null;

function tokenStillValid() {
  return Boolean(accessToken && Date.now() < expiry - 60_000);
}

/** 진행 중인 조용한 갱신을 그대로 쓸지, 이미 받은 토큰을 쓸지, 새로 받을지 정합니다. */
export function silentRefreshPlan(input: {
  flightOpen: boolean;
  flightId: number;
  activeId: number;
  tokenValid: boolean;
}): "share" | "useStored" | "start" {
  if (input.flightOpen && input.flightId === input.activeId) return "share";
  if (input.flightOpen && input.tokenValid && input.flightId !== input.activeId) return "useStored";
  return "start";
}

/** 더 새로운 로그인이 토큰을 저장했으면 오래된 갱신 실패 대신 그 토큰을 씁니다. */
export function supersededRefreshResult(input: { flightId: number; activeId: number; tokenValid: boolean }): "token" | "error" {
  if (input.flightId !== input.activeId && input.tokenValid) return "token";
  return "error";
}

function releaseSupersededSilent() {
  const flight = silentFlight;
  if (!flight || flight.settled) return;
  if (supersededRefreshResult({ flightId: flight.id, activeId: tokenRequest, tokenValid: tokenStillValid() }) !== "token") return;
  flight.settled = true;
  silentFlight = null;
  flight.resolve(accessToken);
}

function acceptAccessToken(token: string, expiresIn: number, driveOk: boolean) {
  accessToken = token;
  expiry = Date.now() + expiresIn * 1000;
  driveScopeGranted = driveOk;
  persistTokens();
  releaseSupersededSilent();
}

/** Drop the cached token without revoking it, then ask Google for a new one without the consent screen. */
export function refreshTokenSilently() {
  restoreStoredAccess();
  const plan = silentRefreshPlan({
    flightOpen: Boolean(silentFlight && !silentFlight.settled),
    flightId: silentFlight?.id ?? 0,
    activeId: tokenRequest,
    tokenValid: tokenStillValid(),
  });
  if (plan === "share" && silentFlight) return silentFlight.promise;
  if (plan === "useStored") return Promise.resolve(accessToken);
  accessToken = "";
  expiry = 0;
  driveScopeGranted = false;
  persistTokens();
  let resolveFlight: (token: string) => void = () => {};
  let rejectFlight: (error: Error) => void = () => {};
  const promise = new Promise<string>((resolve, reject) => {
    resolveFlight = resolve;
    rejectFlight = reject;
  });
  const flight: SilentFlight = { id: 0, promise, resolve: resolveFlight, settled: false };
  silentFlight = flight;
  void getToken(false).then(
    (token) => {
      if (flight.settled) return;
      flight.settled = true;
      if (silentFlight === flight) silentFlight = null;
      resolveFlight(token);
    },
    (error: unknown) => {
      if (flight.settled) return;
      restoreStoredAccess();
      const outcome = supersededRefreshResult({
        flightId: flight.id,
        activeId: tokenRequest,
        tokenValid: tokenStillValid(),
      });
      flight.settled = true;
      if (silentFlight === flight) silentFlight = null;
      if (outcome === "token") resolveFlight(accessToken);
      else rejectFlight(error instanceof Error ? error : new Error("로그인 실패"));
    },
  );
  flight.id = tokenRequest;
  return promise;
}

/** Drop any cached token and ask again with the consent screen, so an unchecked Drive box can be granted. */
export function beginConsent() {
  clearToken();
  return getToken(true);
}

function requestFreshToken(plan: Extract<TokenRequestPlan, { action: "request" }>) {
  tokenRequest += 1;
  const id = tokenRequest;
  return new Promise<string>((resolve, reject) => {
    pending = { id, resolve, reject };
    void ensureGoogle()
      .then(() => {
        if (!shouldApplyTokenResult(id, tokenRequest) || pending?.id !== id) {
          reject(new Error("로그인 요청을 멈췄습니다."));
          return;
        }
        const oauth2 = window.google?.accounts?.oauth2;
        const { clientId } = getClientConfig();
        if (!oauth2 || !clientId) throw new Error("구글 로그인을 시작하지 못했습니다.");
        const oneShot = oauth2.initTokenClient({
          client_id: clientId,
          scope: SCOPES,
          include_granted_scopes: true,
          callback: (response) => {
            if (!shouldApplyTokenResult(id, tokenRequest) || pending?.id !== id) return;
            const current = pending;
            pending = null;
            if (response.error || !response.access_token) {
              current.reject(new Error(response.error || "로그인 실패"));
              return;
            }
            const status = requiredScopeStatus(response, oauth2.hasGrantedAllScopes?.bind(oauth2));
            if (status === "drive" || status === "profile") {
              accessToken = "";
              expiry = 0;
              driveScopeGranted = false;
              persistTokens();
              current.reject(
                status === "drive"
                  ? new MissingDriveScopeError()
                  : new Error("이름과 구글 계정 권한이 필요해요. 다시 로그인할 때 계정 정보에 체크해 주세요."),
              );
              return;
            }
            acceptAccessToken(response.access_token, response.expires_in ?? 3600, status === "ok");
            current.resolve(accessToken);
          },
        });
        oneShot.requestAccessToken(requestOptions(plan));
      })
      .catch((error: unknown) => {
        if (pending?.id === id) pending = null;
        if (!shouldApplyTokenResult(id, tokenRequest)) return;
        reject(error instanceof Error ? error : new Error("로그인 실패"));
      });
  });
}

export function getToken(interactive: boolean, chooseAccount = false) {
  restoreStoredAccess();
  const plan = tokenRequestPlan({
    tokenValid: Boolean(accessToken && Date.now() < expiry - 60_000),
    interactive,
    loginHint: currentLoginHint(),
    chooseAccount,
  });
  if (plan.action === "reuse") return Promise.resolve(accessToken);
  const request = requestFreshToken(plan);
  if (interactive) return request;
  const id = tokenRequest;
  return withDeadline(request, SILENT_AUTH_MS, () => abandonTokenRequest(id));
}

export function profileFromUserInfo(data: { email?: string; name?: string; picture?: string; hd?: string }): User {
  if (!data.email) throw new Error("구글 계정을 받지 못했습니다.");
  return { email: data.email.toLowerCase(), name: data.name || data.email, picture: data.picture, hd: data.hd?.trim() || "" };
}

/** 워크스페이스 도메인(hd)이 있는 계정입니다. hd가 없거나 gmail.com·googlemail.com이면 개인 계정입니다. */
export function isSchoolGoogleAccount(user: { hd?: string } | null | undefined) {
  const hd = user?.hd?.trim().toLowerCase() || "";
  return hd !== "" && hd !== "gmail.com" && hd !== "googlemail.com";
}

/** 체험의 기본 관리자는 학교 계정입니다. demoAccount=personal 이면 개인 계정으로 봅니다. */
export function demoUserForQuery<T extends { hd?: string }>(user: T, params: { get(name: string): string | null }): T {
  if (params.get("demoAccount") === "personal") return { ...user, hd: "" };
  return { ...user, hd: user.hd?.trim() || "demo-school.kr" };
}

export async function fetchProfile(token: string): Promise<User> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new GoogleApiError(res.status, "사용자 정보를 가져오지 못했습니다.");
  return profileFromUserInfo((await res.json()) as { email?: string; name?: string; picture?: string; hd?: string });
}

export async function pickDriveFile(token: string, kind: "sheet" | "folder", title?: string) {
  const { apiKey, appId } = getClientConfig();
  if (!apiKey || !appId) {
    throw new Error("파일 선택에는 config.js의 GOOGLE_API_KEY와 GOOGLE_APP_ID가 필요합니다. 설치 안내서를 봐 주세요.");
  }
  await loadScript(GAPI);
  if (!window.gapi) throw new Error("구글 파일 선택을 불러오지 못했습니다.");
  await new Promise<void>((resolve) => window.gapi?.load("picker", () => resolve()));
  const google = window.google;
  if (!google?.picker) throw new Error("구글 파일 선택을 불러오지 못했습니다.");
  return new Promise<string>((resolve, reject) => {
    const viewId = kind === "sheet" ? google.picker.ViewId.SPREADSHEETS : google.picker.ViewId.FOLDERS;
    const mine = new google.picker.DocsView(viewId);
    const shared = new google.picker.DocsView(viewId);
    shared.setOwnedByMe?.(false);
    if (kind === "folder") {
      mine.setSelectFolderEnabled(true);
      shared.setSelectFolderEnabled(true);
      mine.setMimeTypes("application/vnd.google-apps.folder");
      shared.setMimeTypes("application/vnd.google-apps.folder");
    } else {
      mine.setMimeTypes("application/vnd.google-apps.spreadsheet");
      shared.setMimeTypes("application/vnd.google-apps.spreadsheet");
    }
    const picker = new google.picker.PickerBuilder()
      .setAppId(appId)
      .setOAuthToken(token)
      .setDeveloperKey(apiKey)
      .setTitle(title || (kind === "sheet" ? "학교안전점검 시트를 선택하세요" : "사진 폴더를 선택하세요"))
      .addView(mine)
      .addView(shared)
      .setCallback((data) => {
        if (data.action === google.picker.Action.PICKED && data.docs?.[0]) {
          resolve(data.docs[0].id);
          return;
        }
        if (data.action === google.picker.Action.CANCEL) reject(new Error("파일 선택을 취소했습니다."));
      })
      .build();
    picker.setVisible(true);
  });
}
