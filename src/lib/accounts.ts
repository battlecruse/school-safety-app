/** 한 사람의 기본 계정과 다른 구글 계정을 같이 봅니다. */

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function splitAccountEmails(value: string) {
  return value
    .split(/[\s,;]+/)
    .map(normalizeEmail)
    .filter((email) => email.includes("@"));
}

export function personEmails(person: { email?: string; altEmail?: string }) {
  const emails = new Set<string>();
  for (const email of splitAccountEmails(person.email || "")) emails.add(email);
  for (const email of splitAccountEmails(person.altEmail || "")) emails.add(email);
  return [...emails];
}

export function personHasEmail(person: { email?: string; altEmail?: string }, email: string) {
  const key = normalizeEmail(email);
  return Boolean(key.includes("@")) && personEmails(person).includes(key);
}

export function findPersonByEmail<T extends { email?: string; altEmail?: string }>(people: T[], email: string) {
  return people.find((person) => personHasEmail(person, email));
}

/** 기본 이메일은 그대로 두고, 다른 계정만 덧붙입니다. */
export function withAltEmail<T extends { email: string; altEmail?: string }>(person: T, email: string): T {
  const key = normalizeEmail(email);
  if (!key.includes("@") || personHasEmail(person, key)) return person;
  const next = [...splitAccountEmails(person.altEmail || ""), key];
  return { ...person, altEmail: next.join(", ") };
}

export function explainShareFailure(email: string, error: unknown) {
  const raw = error instanceof Error ? error.message : "공유 실패";
  if (/shareOutNotAllowed|domainPolicy|cannotShare|external.?shar|sharing.*not.?allowed/i.test(raw)) {
    return `${email}: 학교 공유 정책 때문에 이 계정으로 초대하지 못했습니다. 학교 관리자에게 외부 공유를 허용해 달라고 하거나, 학교 계정으로 초대해 주세요.`;
  }
  return `${email}: ${raw}`;
}

/** 이름 고르기로 계정을 이어도 되는 사람인지 봅니다. 관리자와 공동관리자는 관리자가 초대한 계정만 씁니다. */
export function canAttachLoginEmail(
  person: { email?: string; altEmail?: string; coAdmin?: boolean },
  adminEmail: string,
) {
  if (person.coAdmin) return false;
  const admin = normalizeEmail(adminEmail);
  if (admin && personHasEmail(person, admin)) return false;
  return true;
}
