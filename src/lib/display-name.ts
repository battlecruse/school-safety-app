import { personHasEmail } from "./accounts";

export const REAL_NAME_KEY = "safety.realName.v1";

export type NameSource = "sheet" | "saved" | "google" | "none";

export type SchoolIdentity = {
  name: string;
  source: NameSource;
  needsRealName: boolean;
  googleName: string;
};

/** 학교 서류에 쓸 이름만 남깁니다. */
export function cleanRealName(value: string) {
  return value.replace(/\s+/g, " ").trim().slice(0, 40);
}

export function isUsableRealName(value: string) {
  const name = cleanRealName(value);
  if (name.length < 2) return false;
  if (name.includes("@")) return false;
  return true;
}

export function staffNameForEmail(people: { name: string; email: string; altEmail?: string }[], email: string) {
  const key = email.trim().toLowerCase();
  if (!key.includes("@")) return "";
  const hit = people.find((person) => personHasEmail(person, key) && person.name.trim());
  return hit ? cleanRealName(hit.name) : "";
}

export function readSavedRealNames(storage: { getItem(key: string): string | null } | null): Record<string, string> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(REAL_NAME_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw) as Record<string, unknown>;
    const next: Record<string, string> = {};
    for (const [email, name] of Object.entries(data)) {
      if (typeof name === "string" && isUsableRealName(name)) next[email.trim().toLowerCase()] = cleanRealName(name);
    }
    return next;
  } catch {
    return {};
  }
}

export function savedRealName(storage: { getItem(key: string): string | null } | null, email: string) {
  return readSavedRealNames(storage)[email.trim().toLowerCase()] || "";
}

export function writeSavedRealName(
  storage: { getItem(key: string): string | null; setItem(key: string, value: string): void } | null,
  email: string,
  name: string,
) {
  if (!storage) return;
  const key = email.trim().toLowerCase();
  const real = cleanRealName(name);
  if (!key.includes("@") || !isUsableRealName(real)) return;
  const next = { ...readSavedRealNames(storage), [key]: real };
  storage.setItem(REAL_NAME_KEY, JSON.stringify(next));
}

/**
 * 학교 명단의 실명을 먼저 쓰고, 없으면 이 기기에 적어 둔 실명을 씁니다.
 * 구글 계정 이름만 있으면 공식 기록에 바로 쓰지 않고 실명을 묻습니다.
 * 명단 이름이 구글 계정 이름과 같으면, 예전에 닉네임이 들어간 경우라 한 번 확인합니다.
 */
export function resolveSchoolIdentity(input: {
  email: string;
  googleName: string;
  people: { name: string; email: string; altEmail?: string }[];
  savedName: string;
  personalAccount?: boolean;
}): SchoolIdentity {
  const googleName = cleanRealName(input.googleName);
  const sheet = staffNameForEmail(input.people, input.email);
  const saved = cleanRealName(input.savedName);
  if (sheet && isUsableRealName(sheet)) {
    const confirmed = Boolean(saved && saved === sheet);
    const sameAsGoogle = Boolean(googleName && sheet === googleName);
    return { name: sheet, source: "sheet", needsRealName: Boolean(input.personalAccount && sameAsGoogle && !confirmed), googleName };
  }
  if (saved && isUsableRealName(saved)) {
    if (blocksUnlinkedRosterName(input.people, input.email, saved)) return { name: "", source: "none", needsRealName: true, googleName };
    return { name: saved, source: "saved", needsRealName: false, googleName };
  }
  return { name: "", source: googleName ? "google" : "none", needsRealName: true, googleName };
}

/** 명단에 없는 계정이 명단 실명을 적어도, 연락처나 PIN 확인 전에는 그 이름으로 들어가지 않습니다. */
export function blocksUnlinkedRosterName(
  people: { name: string; email: string; altEmail?: string }[],
  loginEmail: string,
  typedName: string,
) {
  const real = cleanRealName(typedName);
  if (!loginEmail.trim().toLowerCase().includes("@") || !isUsableRealName(real)) return false;
  if (staffNameForEmail(people, loginEmail)) return false;
  return people.some((person) => cleanRealName(person.name) === real);
}

/** 공식 기록에 쓸 이름. 실명이 없으면 빈 문자열입니다. */
export function officialName(identity: SchoolIdentity, checkerName = "") {
  const checker = cleanRealName(checkerName);
  if (checker && isUsableRealName(checker) && !identity.needsRealName) return checker;
  if (identity.name && isUsableRealName(identity.name) && !identity.needsRealName) return identity.name;
  if (checker && isUsableRealName(checker) && checker !== identity.googleName) return checker;
  return "";
}

export function renameStaffByEmail<T extends { name: string; email: string; altEmail?: string }>(people: T[], email: string, nextName: string) {
  const key = email.trim().toLowerCase();
  const name = cleanRealName(nextName);
  return people.map((person) => (personHasEmail(person, key) ? { ...person, name } : person));
}

export function renameOwnerByEmail<T extends { owner: string; ownerEmail: string; deputy?: string; deputyEmail?: string }>(
  rows: T[],
  email: string,
  previousName: string,
  nextName: string,
  emails: string[] = [],
) {
  const keys = new Set([email, ...emails].map((value) => value.trim().toLowerCase()).filter((value) => value.includes("@")));
  const name = cleanRealName(nextName);
  const prev = cleanRealName(previousName);
  return rows.map((row) => {
    const ownerEmail = row.ownerEmail.trim().toLowerCase();
    const deputyEmail = (row.deputyEmail || "").trim().toLowerCase();
    const ownerHit = (ownerEmail && keys.has(ownerEmail)) || Boolean(!ownerEmail && prev && row.owner === prev);
    const deputyHit = (deputyEmail && keys.has(deputyEmail)) || Boolean(prev && row.deputy === prev && !deputyEmail);
    if (!ownerHit && !deputyHit) return row;
    return {
      ...row,
      owner: ownerHit ? name : row.owner,
      deputy: deputyHit ? name : row.deputy,
    };
  });
}
