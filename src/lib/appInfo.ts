import { APP_VERSION } from "./app-version";

export const APP_NAME = "학교 시설 안전점검";

/** 비어 있으면 화면에는 이메일만 나옵니다. */
export const DEVELOPER_NAME = "";

export const DEVELOPER_EMAIL = "lky12258@gmail.com";

export function developerContact(name = DEVELOPER_NAME, email = DEVELOPER_EMAIL) {
  const who = name.trim();
  return who ? `${who} · ${email}` : email;
}

export function shortVersion(version = APP_VERSION) {
  return /^[0-9a-f]{8,64}$/i.test(version) ? version.slice(0, 7) : version;
}
