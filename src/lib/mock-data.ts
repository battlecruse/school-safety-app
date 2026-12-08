import { applicableItems } from "./checklist";
import { guideItemById } from "@/data/inspectionGuide";
import { menuRows, sampleLegal, sampleLocations } from "./catalog";
import { addDays, hashPin, localDay, monthKey } from "./format";
import { defaultSettings, type AccountKind, type Checklist, type Fault, type Person, type SchoolSnapshot, type User } from "./types";

export const DEMO_CONNECTION = {
  spreadsheetId: "demo-sheet",
  rootFolderId: "demo-root",
  photoFolderId: "demo-photos",
};

const GMAIL: User = { email: "safety.admin@gmail.com", name: "김민지", hd: "demo-school.kr" };
const WORKSPACE: User = { email: "kim@happy.school.kr", name: "김민지", hd: "happy.school.kr" };

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(8, 12, 0, 0);
  return d.toISOString();
}

export async function buildDemo(kind: AccountKind = "gmail") {
  const user = kind === "workspace" ? WORKSPACE : GMAIL;
  const locations = sampleLocations().map((loc) => {
    const email =
      loc.owner === "김민지"
        ? user.email
        : loc.owner === "박서준"
          ? "park@happy.school.kr"
          : loc.owner === "이하은"
            ? "lee@happy.school.kr"
            : loc.owner === "최도윤"
              ? "choi@happy.school.kr"
              : "jung@happy.school.kr";
    return { ...loc, ownerEmail: email };
  });
  const pinHash = await hashPin("1234", "demo");
  const people: Person[] = [
    { name: "김민지", email: user.email, fields: "전체", notify: true, phone: "01012341234", coAdmin: false, pinHash: "" },
    { name: "박서준", email: "park@happy.school.kr", fields: "건축·소방", notify: true, phone: "01055555678", coAdmin: true, pinHash },
    { name: "이하은", email: "lee@happy.school.kr", fields: "설비", notify: true, phone: "01077779012", coAdmin: false, pinHash: "" },
    { name: "최도윤", email: "choi@happy.school.kr", fields: "전기·가스", notify: true, phone: "01022223456", coAdmin: false, pinHash: "" },
    { name: "정하늘", email: "jung@happy.school.kr", fields: "교외시설", notify: false, phone: "01088880000", coAdmin: false, pinHash: "" },
    { name: "이광영", email: "gwangyoung@example.com", fields: "", notify: false, phone: "", coAdmin: false, pinHash: "" },
  ];
  const today = localDay(new Date().toISOString());
  const records: Fault[] = [
    {
      id: "r-ok-office",
      at: daysAgo(0),
      checker: "김민지",
      locType: "교내",
      location: "본관 1층 교무실",
      field: "전체",
      item: "이상 없음",
      etc: "",
      memo: "",
      status: "양호",
      due: "",
      owner: "김민지",
      ownerEmail: user.email,
      beforeId: "",
      beforeUrl: "",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      fixNote: "",
      locId: "L001",
      urgent: false,
      method: "",
      test: false,
    },
    {
      id: "r-class-crack",
      at: daysAgo(0),
      checker: "김민지",
      locType: "교내",
      location: "본관 2층 1학년 1반",
      field: "교실",
      item: guideItemById("1.1.1")?.title.slice(0, 80) || "바닥",
      etc: "",
      memo: "바닥 균열이 보여요",
      status: "접수",
      due: addDays(today, 5),
      owner: "박서준",
      ownerEmail: "park@happy.school.kr",
      beforeId: "",
      beforeUrl: "guide/1.1.1-1.webp",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      fixNote: "",
      locId: "L003",
      urgent: false,
      method: "",
      test: false,
      guideItemId: "1.1.1",
    },
    {
      id: "r-outlet",
      at: daysAgo(1),
      checker: "최도윤",
      locType: "교내",
      location: "본관 3층 과학실",
      field: "전기",
      item: "콘센트 파손·탄 자국",
      etc: "",
      memo: "실험대 옆 콘센트가 흔들립니다.",
      status: "접수",
      due: addDays(today, 5),
      owner: "최도윤",
      ownerEmail: "choi@happy.school.kr",
      beforeId: "",
      beforeUrl: "",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      fixNote: "",
      locId: "L005",
      urgent: true,
      method: "자체 조치",
      plan: "정밀안전진단",
      test: false,
    },
    {
      id: "r-lab-ext",
      at: daysAgo(0),
      checker: "김민지",
      locType: "교내",
      location: "본관 3층 과학실",
      field: "실험실",
      item: guideItemById("2.2.2")?.title.slice(0, 80) || "소화기",
      etc: "",
      memo: "소화기 위치가 실험대에 가려져 있습니다",
      status: "접수",
      due: addDays(today, 5),
      owner: "최도윤",
      ownerEmail: "choi@happy.school.kr",
      beforeId: "",
      beforeUrl: "guide/2.2.2-1.webp",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      fixNote: "실험대 콘센트 덮개를 다시 고정했습니다.",
      locId: "L005",
      urgent: false,
      method: "",
      plan: "보수보강",
      test: false,
      guideItemId: "2.2.2",
    },
    {
      id: "r-ok-meal",
      at: daysAgo(0),
      checker: "이하은",
      locType: "교내",
      location: "별관 1층 급식실",
      field: "급식실",
      item: "이상 없음",
      etc: "",
      memo: "",
      status: "양호",
      due: "",
      owner: "이하은",
      ownerEmail: "lee@happy.school.kr",
      beforeId: "",
      beforeUrl: "",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      fixNote: "",
      locId: "L006",
      urgent: false,
      method: "",
      test: false,
    },
    {
      id: "r-tile",
      at: daysAgo(3),
      checker: "박서준",
      locType: "교내",
      location: "본관 2층 화장실",
      field: "건축",
      item: "계단·복도 바닥재 들뜸·파손(미끄럼)",
      etc: "",
      memo: "세면대 앞 타일이 들떠 있습니다.",
      status: "수리중",
      due: addDays(today, 2),
      owner: "박서준",
      ownerEmail: "park@happy.school.kr",
      beforeId: "",
      beforeUrl: "",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "업체 연락함",
      fixNote: "화장실 세면대 수도꼭지 누수를 수리하고 물받이를 다시 고정했습니다.",
      locId: "L004",
      urgent: false,
      method: "업체 수리",
      plan: "보수보강",
      test: false,
    },
    {
      id: "r-free",
      at: daysAgo(2),
      checker: "김민지",
      locType: "교내",
      location: "본관 뒤 자전거 보관대",
      field: "건축",
      item: "기타(직접 입력)",
      etc: "거치대가 기울어짐",
      memo: "",
      status: "접수",
      due: addDays(today, 4),
      owner: "김민지",
      ownerEmail: user.email,
      beforeId: "",
      beforeUrl: "",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      fixNote: "",
      locId: "",
      urgent: false,
      method: "자체 조치",
      plan: "현지시정",
      test: false,
    },
    {
      id: "r-test",
      at: daysAgo(0),
      checker: "박서준",
      locType: "교내",
      location: "본관 1층 교무실",
      field: "소방",
      item: "소화기 압력 불량",
      etc: "",
      memo: "테스트 기록",
      status: "접수",
      due: "",
      owner: "박서준",
      ownerEmail: "park@happy.school.kr",
      beforeId: "",
      beforeUrl: "",
      afterId: "",
      afterUrl: "",
      doneAt: "",
      doneNote: "",
      fixNote: "",
      locId: "L001",
      urgent: false,
      method: "",
      test: true,
    },
  ];
  const ym = monthKey(new Date());
  const marked = (id: string, locId: string, area: string, special: Record<string, { mark: "O" | "T" | "X"; memo?: string; photo?: string; spot?: string }>, fixNote = ""): Checklist => ({
    id,
    locId,
    ym,
    checker: "김민지",
    status: "제출",
    submittedAt: daysAgo(0),
    fixNote,
    answers: applicableItems(area, "").map((item) => {
      const row = special[item.id];
      return {
        itemId: item.id,
        mark: row?.mark || "O",
        memo: row?.memo || "",
        ...(row?.spot ? { spot: row.spot } : {}),
        photos: row?.photo ? [{ id: "", url: row.photo }] : [],
      };
    }),
  });
  const checklists: Checklist[] = [
    marked("c-class", "L003", "교실", {
      "1.1.1": { mark: "X", memo: "바닥 균열이 보여요", photo: "guide/1.1.1-1.webp", spot: "앞문쪽 창틀 아래" },
      "1.2.3": { mark: "T", memo: "콘센트 먼지가 있어요", photo: "guide/1.2.3-1.webp" },
    }),
    marked("c-lab", "L005", "실험실", {
      "2.2.2": { mark: "X", memo: "소화기 위치가 실험대에 가려져 있습니다", photo: "guide/2.2.2-1.webp" },
      "2.2.3": { mark: "T", memo: "시약장 잠금이 헐겁습니다", photo: "guide/2.2.3-1.webp" },
    }, "실험대 콘센트 덮개를 다시 고정했습니다."),
    marked("c-meal", "L006", "급식실", {}),
    marked("c-office", "L001", "관리실", {}),
  ];
  const snapshot: SchoolSnapshot = {
    settings: defaultSettings({
      schoolName: "현덕초등학교",
      adminEmail: user.email,
      pinHash,
      photoFolderId: DEMO_CONNECTION.photoFolderId,
      office: "경기도평택교육지원청",
    }),
    locations,
    menu: menuRows(),
    people,
    records,
    checklists,
    legal: sampleLegal().map((item, index) =>
      index === 0 ? { ...item, next: addDays(today, 10), owner: "박서준", ownerEmail: "park@happy.school.kr" } : item,
    ),
  };
  return { snapshot, user, connection: DEMO_CONNECTION };
}
