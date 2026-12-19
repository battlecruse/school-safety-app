export type PhotoQuality = "기본" | "선명하게";
export type AccountKind = "gmail" | "workspace";
export type FaultStatus = "접수" | "수리중" | "완료" | "양호";
export type YearMode = "school" | "cal";
export type AuthMode = "phone4" | "pin";
export type PreviewMode = "셀이미지" | "링크";

export type User = {
  email: string;
  name: string;
  picture?: string;
  /** 구글 워크스페이스 도메인. 개인 계정은 비어 있습니다. */
  hd?: string;
};

export type Settings = {
  schoolName: string;
  adminEmail: string;
  pinHash: string;
  photoFolderId: string;
  checkDay: number;
  followDays: number;
  defaultDueDays: number;
  notify: boolean;
  notifyHour: number;
  weekendNotify: boolean;
  previewMode: PreviewMode;
  etcPromote: number;
  yearMode: YearMode;
  authMode: AuthMode;
  testMode: boolean;
  photoQuality: PhotoQuality;
  cleanupYears: number;
  coMail: boolean;
  manualUrl: string;
  /** 관할 교육지원청. 비어 있으면 아직 없는 학교입니다. */
  office: string;
  /** 총괄표·기안문 담당자 이름. 비어 있으면 로그인한 이름이나 점검자를 씁니다. */
  officerName: string;
  /** 담당자 직위. 이름이 있을 때만 앞에 붙습니다. */
  officerTitle: string;
  /** 시트에 남아 있는 예전 값입니다. 앱은 사용하지 않습니다. */
  calendarSync: boolean;
  /** 시트에 남아 있는 예전 일정 번호입니다. 앱은 사용하지 않습니다. */
  calendarEventIds: Record<string, string>;
  version: string;
};

export type Location = {
  id: string;
  type: "교내" | "교외";
  building: string;
  floor: string;
  place: string;
  owner: string;
  ownerEmail: string;
  fav: boolean;
  active: boolean;
  deputy: string;
  deputyEmail: string;
  deputyStart: string;
  deputyEnd: string;
  fields: string;
  cycle: string;
  note: string;
  created: string;
  /** 점검 안내 분야. 예전 시트에는 없습니다. */
  guideArea: string;
  /** 이 장소에서 빼는 안내 항목 id. 비어 있으면 분야 항목을 모두 봅니다. */
  skipItems?: string;
};

export type MenuItem = {
  field: string;
  no: number;
  item: string;
  on: boolean;
};

export type Person = {
  name: string;
  email: string;
  fields: string;
  notify: boolean;
  phone: string;
  coAdmin: boolean;
  pinHash: string;
  /** 같은 선생님이 쓰는 다른 구글 계정. 쉼표로 여러 개. 예전 시트에는 없을 수 있습니다. */
  altEmail?: string;
};

export type Fault = {
  id: string;
  at: string;
  checker: string;
  locType: string;
  location: string;
  field: string;
  item: string;
  etc: string;
  memo: string;
  status: FaultStatus;
  due: string;
  owner: string;
  ownerEmail: string;
  beforeId: string;
  beforeUrl: string;
  afterId: string;
  afterUrl: string;
  doneAt: string;
  doneNote: string;
  locId: string;
  urgent: boolean;
  method: string;
  test: boolean;
  /** 점검할 때 적는 조치·수정 내용. 예전 행에는 없습니다. */
  fixNote: string;
  /** 체크리스트 항목 id. 예전 신고에는 없습니다. */
  guideItemId?: string;
  /** 관리자가 고른 조치 구분. 비어 있으면 총괄표가 제안값을 씁니다. */
  plan?: "" | "현지시정" | "보수보강" | "정밀안전진단";
};

export type LegalItem = {
  name: string;
  months: number;
  last: string;
  next: string;
  owner: string;
  ownerEmail: string;
  evidence: string;
  note: string;
};

export type Connection = {
  spreadsheetId: string;
  rootFolderId: string;
  photoFolderId: string;
};

export type FoundSchool = {
  connection: Connection;
  schoolName: string;
  adminEmail: string;
};

export type CheckMark = "O" | "T" | "X";

export type CheckPhoto = { id: string; url: string };

export type CheckAnswer = {
  itemId: string;
  mark: CheckMark | "";
  memo: string;
  /** 담당자가 △·✕에 적는 위치·부위. 비워도 됩니다. */
  spot?: string;
  photos: CheckPhoto[];
};

export type Checklist = {
  id: string;
  locId: string;
  ym: string;
  checker: string;
  answers: CheckAnswer[];
  fixNote: string;
  submittedAt: string;
  status: "임시" | "제출";
  /** 시험 모드에서 낸 점검. 한눈에와 통계의 실제 제출과 따로 둔다. */
  test?: boolean;
};

export type SchoolSnapshot = {
  settings: Settings;
  locations: Location[];
  menu: MenuItem[];
  people: Person[];
  records: Fault[];
  legal: LegalItem[];
  checklists: Checklist[];
};

export const FIELDS = ["소방", "건축", "전기", "가스", "설비", "교외시설"] as const;
export const METHODS = ["자체 조치", "업체 수리", "예산 필요"] as const;
export const OK_ITEM = "이상 없음";

export function clipFixNote(value: string) {
  return value.replace(/\r\n/g, "\n").slice(0, 300);
}

export const APP_MARKER = "학교안전점검";
export const DATA_VERSION = "6.17.0";
export const DATA_FOLDER_NAME = "학교안전점검_데이터";
export const PHOTO_FOLDER_NAME = "안전점검사진";
export const EVIDENCE_FOLDER_NAME = "증빙서류";
export const REPORT_FOLDER_NAME = "안전점검보고서PDF";
export const REPORT_FOLDER_LEGACY = "안전점검보고서PDF_그록";
export const SHEET_FILE_NAME = "학교안전점검";

export const SHEET_SETTINGS = "설정";
export const SHEET_MENU = "메뉴";
export const SHEET_LOCATIONS = "위치";
export const SHEET_PEOPLE = "담당자";
export const SHEET_RECORDS = "점검기록";
export const SHEET_MONTH = "월별점검현황";
export const SHEET_LEGAL = "법정점검일정";
export const SHEET_AUDIT = "관리기록";
export const SHEET_CHECKS = "체크리스트";
/** 점검 사진 축소본. 예전 시트에는 없고, 있을 때만 읽습니다. */
export const SHEET_PREVIEWS = "사진보기";

export function defaultSettings(partial: Partial<Settings> & Pick<Settings, "schoolName" | "adminEmail">): Settings {
  return {
    pinHash: "",
    photoFolderId: "",
    checkDay: 4,
    followDays: 2,
    defaultDueDays: 7,
    notify: true,
    notifyHour: 8,
    weekendNotify: false,
    previewMode: "셀이미지",
    etcPromote: 2,
    yearMode: "school",
    authMode: "phone4",
    testMode: false,
    photoQuality: "기본",
    cleanupYears: 0,
    coMail: false,
    manualUrl: "",
    office: "",
    officerName: "",
    officerTitle: "",
    calendarSync: false,
    calendarEventIds: {},
    version: DATA_VERSION,
    ...partial,
  };
}
