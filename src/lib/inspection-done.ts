/** 점검 완료는 그 기간에 체크리스트를 제출한 장소만 셉니다. 고장 신고만으로는 완료가 되지 않습니다. */

export type InspectionSheet = {
  locId: string;
  ym: string;
  status: string;
  test?: boolean;
};

function monthEnd(ym: string) {
  const [year, month] = ym.split("-").map(Number);
  const last = new Date(year, month, 0).getDate();
  return `${ym}-${String(last).padStart(2, "0")}`;
}

export function monthBounds(ym: string) {
  return { from: `${ym}-01`, to: monthEnd(ym) };
}

export function checklistCovers(sheet: InspectionSheet, from: string, to: string) {
  if (sheet.test || sheet.status !== "제출") return false;
  if (!/^\d{4}-\d{2}$/.test(sheet.ym)) return false;
  const start = `${sheet.ym}-01`;
  const end = monthEnd(sheet.ym);
  return start <= to && end >= from;
}

export function placeInspected(sheets: InspectionSheet[], locId: string, from: string, to: string) {
  return sheets.some((row) => row.locId === locId && checklistCovers(row, from, to));
}
