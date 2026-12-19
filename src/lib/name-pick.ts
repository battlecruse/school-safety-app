import { phoneTail } from "./format";

/** 확인한 점검자가 있으면 이름 확인 화면을 다시 띄우지 않습니다. */
export function nameGateVisible(needsRealName: boolean, checkerName: string) {
  return needsRealName && !checkerName.trim();
}

/** 같은 이름이 여러 명이면 계정이나 연락처로 줄을 구분합니다. */
export function rosterChipLabel(
  people: { name: string; email: string; phone: string }[],
  index: number,
) {
  const person = people[index];
  if (!person) return "";
  if (people.filter((row) => row.name === person.name).length < 2) return person.name;
  if (person.email) return `${person.name} · ${person.email}`;
  if (person.phone) return `${person.name} · 연락처 ${phoneTail(person.phone)}`;
  return `${person.name} · 계정 없음`;
}

/** 고른 줄만 돌려줍니다. 같은 이름이어도 다른 줄을 쓰지 않습니다. */
export function rosterRowAt<T>(people: T[], index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= people.length) return undefined;
  return people[index];
}

/** 명단에 없는 계정은 연락처나 개인 PIN이 있을 때만 그 줄로 확인할 수 있습니다. */
export function unlinkedProofReady(person: { phone: string; pinHash: string }, pinMode: boolean) {
  return pinMode ? Boolean(person.pinHash) : Boolean(person.phone);
}

export const ADMIN_LINK_NOTICE = "관리자와 공동관리자 계정은 관리자가 초대한 뒤에 연결됩니다. 이번 점검은 확인한 이름으로 시작합니다.";
