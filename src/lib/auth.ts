import type { User } from "./types";
import { GoogleApiError } from "./google-rest";

const SCOPES = [
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/drive.file",
].join(" ");

const GIS = "https://accounts.google.com/gsi/client";
const GAPI = "https://apis.google.com/js/api.js";

export const CONNECTION_KEY = "safety.connection.v1";

let accessToken = "";
let expiry = 0;
let client: { requestAccessToken: (options: { prompt: "" | "consent" }) => void } | null = null;
let pending: { resolve: (token: string) => void; reject: (error: Error) => void } | null = null;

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
    client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (response) => {
        if (response.error || !response.access_token) {
          pending?.reject(new Error(response.error || "로그인 실패"));
          pending = null;
          return;
        }
        accessToken = response.access_token;
        expiry = Date.now() + (response.expires_in ?? 3600) * 1000;
        pending?.resolve(accessToken);
        pending = null;
      },
    });
  }
  return client;
}

export function clearToken() {
  const current = accessToken;
  accessToken = "";
  expiry = 0;
  if (current && window.google?.accounts?.oauth2?.revoke) {
    window.google.accounts.oauth2.revoke(current);
  }
}

export function getToken(interactive: boolean) {
  if (accessToken && Date.now() < expiry - 60_000) return Promise.resolve(accessToken);
  return new Promise<string>((resolve, reject) => {
    pending = { resolve, reject };
    void ensureGoogle()
      .then((tokenClient) => tokenClient.requestAccessToken({ prompt: interactive ? "consent" : "" }))
      .catch((error: unknown) => {
        pending = null;
        reject(error instanceof Error ? error : new Error("로그인 실패"));
      });
  });
}

export async function fetchProfile(token: string): Promise<User> {
  const res = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new GoogleApiError(res.status, "사용자 정보를 가져오지 못했습니다.");
  const data = (await res.json()) as { email?: string; name?: string; picture?: string };
  if (!data.email) throw new Error("구글 계정 이메일을 받지 못했습니다.");
  return { email: data.email.toLowerCase(), name: data.name || data.email, picture: data.picture };
}

export async function pickDriveFile(token: string, kind: "sheet" | "folder") {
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
      .setTitle(kind === "sheet" ? "학교안전점검 시트를 선택하세요" : "사진 폴더를 선택하세요")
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
