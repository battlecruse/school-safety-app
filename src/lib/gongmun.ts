import { hanDate, type MonthSnapshot } from "./month-result";

export type GongmunDraft = {
  title: string;
  bodyText: string;
  filenameBase: string;
};

export const DEFAULT_RELATED = "학교안전사고 예방 및 보상에 관한 법률 제4조 및 같은 법 시행령 제6조";

function faultStatus(status: string) {
  if (status === "수리중") return "조치중";
  return status;
}

function faultLines(snapshot: MonthSnapshot) {
  if (!snapshot.faults.length) return "해당 없음.";
  const shown = snapshot.faults.slice(0, 8);
  const lines = shown.map((row, index) => {
    const content = row.etc || row.item || "이상";
    const action = row.doneNote ? ` · 조치: ${row.doneNote}` : "";
    return `${index + 1}) ${row.location} · ${content} (${faultStatus(row.status)}${action})`;
  });
  const extra = snapshot.faults.length - shown.length;
  if (extra > 0) lines.push(`외 ${extra}건은 붙임 참조`);
  return lines.join("\n    ");
}

function planText(snapshot: MonthSnapshot) {
  const done = snapshot.openFaults === 0 ? "발견된 사항에 대한 조치는 완료하였습니다." : `미조치 ${snapshot.openFaults}건은 담당 교원 및 필요한 경우 업체를 통해 기한 내 조치하고, 완료 후 기록하겠습니다.`;
  const missed = snapshot.missedPlaces > 0 ? ` 미점검 ${snapshot.missedPlaces}개 장소는 담당자에게 안내하여 점검을 마치겠습니다.` : "";
  return `${done}${missed}`;
}

export function seoulDay(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function buildGongmun(input: {
  snapshot: MonthSnapshot;
  pdfFilename: string;
  receiver?: string;
  related?: string;
  sender?: string;
  drafter?: string;
  today?: string;
}): GongmunDraft {
  const [year, month] = input.snapshot.ym.split("-").map(Number);
  const title = `${year}년 ${month}월 학교 시설 안전점검 결과 보고`;
  const school = input.snapshot.school;
  const receiver = input.receiver?.trim() || "내부결재";
  const related = input.related?.trim() || DEFAULT_RELATED;
  const sender = input.sender?.trim() || `${school}장`;
  const drafter = input.drafter?.trim() || "";
  const enacted = hanDate(input.today || seoulDay());
  const snap = input.snapshot;
  const bodyText = [
    school,
    "",
    `수신: ${receiver}`,
    "",
    `제목: ${title}`,
    "",
    `1. 관련: ${related}`,
    "",
    `2. 위 관련에 따라 ${year}년 ${month}월 학교 시설 안전점검 결과를 다음과 같이 보고합니다.`,
    "",
    "  가. 목적: 학교 시설의 안전 상태를 점검하고 발견한 사항을 조치하기 위함",
    "",
    `  나. 기간: ${hanDate(snap.from)}부터 ${hanDate(snap.to)}까지`,
    "",
    `  다. 대상: 교내·교외 시설 ${snap.activePlaces}개 장소`,
    "      (담당 교원 점검, 활성 장소 기준)",
    "",
    "  라. 결과 요약",
    `    1) 점검 완료: ${snap.checkedPlaces}개 장소(${snap.completionPct}%), 미점검 ${snap.missedPlaces}개 장소`,
    `    2) 이상 없음: ${snap.okPlaces}개 장소`,
    `    3) 이상 발견: ${snap.badPlaces}개 장소, ${snap.faultRecords}건`,
    `       (조치 완료 ${snap.doneFaults}건, 미조치 ${snap.openFaults}건)`,
    "",
    "  마. 주요 발견 사항",
    `    ${faultLines(snap)}`,
    "",
    "  바. 조치 계획",
    `    ${planText(snap)}`,
    "",
    `붙임  ${input.pdfFilename} 1부.  끝.`,
    "",
    `시행일: ${enacted}`,
    "",
    sender,
    "",
    `기안: ${drafter}`,
  ].join("\n");
  return {
    title,
    bodyText,
    filenameBase: `${year}년_${month}월_학교시설_안전점검_결과보고_그록`,
  };
}
