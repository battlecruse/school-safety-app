import type { User } from "./types";
import { CALENDAR_EVENTS_SCOPE } from "./calendar";
import { GoogleApiError, MissingDriveScopeError } from "./google-rest";

export const EMAIL_SCOPE = "https://www.googleapis.com/auth/userinfo.email";
export const PROFILE_SCOPE = "https://www.googleapis.com/auth/userinfo.profile";
export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";

/** 로그인에 항상 요청하는 범위. 캘린더 범위는 여기 넣지 않습니다. */
export const LOGIN_SCOPES = [EMAIL_SCOPE, PROFILE_SCOPE, DRIVE_FILE_SCOPE];
const SCOPES = LOGIN_SCOPES.join(" ");

const GIS = "https://accounts.google.com/gsi/client";
const GAPI = "https://apis.google.com/js/api.js";

export const CONNECTION_KEY = "safety.connection.v1";
export const LOGIN_HINT_KEY = "safety.loginHint";

export type AccessTokenRequest = { prompt: "" | "consent"; hint?: string; login_hint?: string };

export type TokenRequestPlan =
  | { action: "reuse" }
  | { action: "request"; prompt: "" | "consent"; hint: string; login_hint: string };

/** 유효한 토큰은 그대로 씁니다. 없을 때는 마지막 계정으로 조용히 받고, 동의 화면은 그다음에만 엽니다. */
export function tokenRequestPlan(input: { tokenValid: boolean; interactive: boolean; loginHint: string }): TokenRequestPlan {
  if (input.tokenValid) return { action: "reuse" };
  const hint = input.loginHint.trim().toLowerCase();
  const prompt = input.interactive ? "consent" : "";
  return { action: "request", prompt, hint, login_hint: hint };
}

/** 캘린더 범위는 한 번 받은 토큰이 유효하면 다시 묻지 않습니다. 없거나 만료되면 조용히 갱신하고, 그때도 실패할 때만 동의 화면을 엽니다. */
export function calendarAuthSteps(input: { tokenValid: boolean; allowPrompt: boolean }): Array<"reuse" | "silent" | "consent"> {
  if (input.tokenValid) return ["reuse"];
  if (input.allowPrompt) return ["silent", "consent"];
  return ["silent"];
}

export function readLoginHint(storage: { getItem(key: string): string | null }) {
  return storage.getItem(LOGIN_HINT_KEY)?.trim().toLowerCase() || "";
}

export function writeLoginHint(storage: { setItem(key: string, value: string): void }, email: string) {
  const hint = email.trim().toLowerCase();
  if (!hint.includes("@")) return;
  storage.setItem(LOGIN_HINT_KEY, hint);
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
let calendarToken = "";
let calendarExpiry = 0;
let client: { requestAccessToken: (options: AccessTokenRequest) => void } | null = null;
let calendarClient: { requestAccessToken: (options: AccessTokenRequest) => void } | null = null;
let pending: { resolve: (token: string) => void; reject: (error: Error) => void } | null = null;
let calendarPending: ((ok: boolean) => void) | null = null;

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
          pending?.reject(new Error(response.error || "로그인 실패"));
          pending = null;
          return;
        }
        const status = requiredScopeStatus(response, oauth2.hasGrantedAllScopes?.bind(oauth2));
        if (status === "drive" || status === "profile") {
          accessToken = "";
          expiry = 0;
          driveScopeGranted = false;
          pending?.reject(
            status === "drive"
              ? new MissingDriveScopeError()
              : new Error("이름과 구글 계정 권한이 필요해요. 다시 로그인할 때 계정 정보에 체크해 주세요."),
          );
          pending = null;
          return;
        }
        accessToken = response.access_token;
        expiry = Date.now() + (response.expires_in ?? 3600) * 1000;
        driveScopeGranted = status === "ok";
        pending?.resolve(accessToken);
        pending = null;
      },
    });
  }
  return client;
}

export function calendarAccessToken() {
  if (calendarToken && Date.now() < calendarExpiry - 60_000) return calendarToken;
  return "";
}

function rememberCalendarToken(token: string, expiresIn: number | undefined, scope: string | undefined) {
  calendarToken = token;
  calendarExpiry = Date.now() + (expiresIn ?? 3600) * 1000;
  if (scope?.includes(DRIVE_FILE_SCOPE)) {
    accessToken = token;
    expiry = calendarExpiry;
    driveScopeGranted = true;
  }
}

function calendarScopeGranted(response: { access_token?: string; scope?: string }, hasGrantedAllScopes?: ScopeChecker) {
  if (hasGrantedAllScopes?.(response, CALENDAR_EVENTS_SCOPE)) return true;
  const granted = grantedSet(response);
  if (granted.size === 0) return Boolean(response.access_token);
  return granted.has(CALENDAR_EVENTS_SCOPE);
}

/** 유효한 캘린더 토큰이 있으면 요청하지 않습니다. 설정 저장은 조용한 갱신만 하고, 자동 등록을 켤 때만 동의 화면까지 갑니다. */
export async function ensureCalendarEventsAccess(allowPrompt: boolean) {
  const steps = calendarAuthSteps({ tokenValid: Boolean(calendarAccessToken()), allowPrompt });
  if (steps[0] === "reuse") return true;
  for (const step of steps) {
    if (step === "reuse") continue;
    const ok = await requestCalendarEventsScope(step === "consent");
    if (ok || calendarAccessToken()) return true;
  }
  return false;
}

/** 관리자가 자동 등록을 켤 때만 캘린더 일정 범위를 추가로 받습니다. 로그인 범위는 바꾸지 않습니다. */
export function requestCalendarEventsScope(interactive: boolean) {
  return new Promise<boolean>((resolve) => {
    void ensureGoogle()
      .then(() => {
        const oauth2 = window.google?.accounts?.oauth2;
        const { clientId } = getClientConfig();
        if (!oauth2 || !clientId) {
          resolve(false);
          return;
        }
        if (!calendarClient) {
          calendarClient = oauth2.initTokenClient({
            client_id: clientId,
            scope: CALENDAR_EVENTS_SCOPE,
            include_granted_scopes: true,
            callback: (response) => {
              const ok = !response.error && Boolean(response.access_token) && calendarScopeGranted(response, oauth2.hasGrantedAllScopes?.bind(oauth2));
              if (ok && response.access_token) rememberCalendarToken(response.access_token, response.expires_in, response.scope);
              calendarPending?.(ok);
              calendarPending = null;
            },
          });
        }
        calendarPending = resolve;
        const plan = tokenRequestPlan({ tokenValid: false, interactive, loginHint: currentLoginHint() });
        calendarClient.requestAccessToken(plan.action === "request" ? requestOptions(plan) : { prompt: "" });
      })
      .catch(() => resolve(false));
  });
}

export function clearToken() {
  const current = accessToken;
  accessToken = "";
  expiry = 0;
  driveScopeGranted = false;
  calendarToken = "";
  calendarExpiry = 0;
  if (current && window.google?.accounts?.oauth2?.revoke) {
    window.google.accounts.oauth2.revoke(current);
  }
}

/** Drop the cached token without revoking it, then ask Google for a new one without the consent screen. */
export function refreshTokenSilently() {
  accessToken = "";
  expiry = 0;
  return getToken(false);
}

/** Drop any cached token and ask again with the consent screen, so an unchecked Drive box can be granted. */
export function beginConsent() {
  clearToken();
  return getToken(true);
}

export function getToken(interactive: boolean) {
  const plan = tokenRequestPlan({
    tokenValid: Boolean(accessToken && Date.now() < expiry - 60_000),
    interactive,
    loginHint: currentLoginHint(),
  });
  if (plan.action === "reuse") return Promise.resolve(accessToken);
  return new Promise<string>((resolve, reject) => {
    pending = { resolve, reject };
    void ensureGoogle()
      .then((tokenClient) => tokenClient.requestAccessToken(requestOptions(plan)))
      .catch((error: unknown) => {
        pending = null;
        reject(error instanceof Error ? error : new Error("로그인 실패"));
      });
  });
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

/** 학교 계정이고 자동 등록이 켜져 있을 때만 캘린더에 반영합니다. */
export function calendarSyncActive(calendarSync: boolean, user: { hd?: string } | null | undefined) {
  return calendarSync && isSchoolGoogleAccount(user);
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
    const view = new google.picker.DocsView(
      kind === "sheet" ? google.picker.ViewId.SPREADSHEETS : google.picker.ViewId.FOLDERS,
    );
    if (kind === "folder") {
      view.setSelectFolderEnabled(true);
      view.setMimeTypes("application/vnd.google-apps.folder");
    } else {
      view.setMimeTypes("application/vnd.google-apps.spreadsheet");
    }
    const picker = new google.picker.PickerBuilder()
      .setAppId(appId)
      .setOAuthToken(token)
      .setDeveloperKey(apiKey)
      .setTitle(title || (kind === "sheet" ? "학교안전점검 시트를 선택하세요" : "사진 폴더를 선택하세요"))
      .addView(view)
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
