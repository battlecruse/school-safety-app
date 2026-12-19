"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  abandonTokenRequest,
  beginConsent,
  browserDisconnectPlan,
  clearLoginHint,
  clearToken,
  CONNECTION_KEY,
  demoUserForQuery,
  fetchProfile,
  isSchoolGoogleAccount,
  getToken,
  hasDriveScopeGrant,
  hasFreshAccessToken,
  readLoginHint,
  refreshTokenSilently,
  rememberSignedInEmail,
  retryInteractiveOn401,
  sessionEntryPlan,
  SILENT_AUTH_MS,
  listingFailureAction,
  loginBusyLabel,
  nextLoginScreen,
  pickDriveFile,
} from "@/lib/auth";
import { canAttachLoginEmail, explainShareFailure, findPersonByEmail, personEmails, personHasEmail, withAltEmail } from "@/lib/accounts";
import { adminSessionActive, isSchoolOwner } from "@/lib/access";
import { APP_VERSION, hasRemoteUpdate } from "@/lib/app-version";
import { withBase } from "@/lib/base-path";
import { hashPin, isPin, isStaffPin, localDay, locText, monthKey, nid, nowIso, validEmail } from "@/lib/format";
import {
  cleanRealName,
  isUsableRealName,
  renameOwnerByEmail,
  renameStaffByEmail,
  resolveSchoolIdentity,
  savedRealName,
  staffNameForEmail,
  writeSavedRealName,
} from "@/lib/display-name";
import { nextEvidenceDate } from "@/lib/report";
import { compressPhoto, sheetPreviewBlob } from "@/lib/photo";
import { blobToBase64, loadPhotoPreview, photoReaderEmails, savePhotoPreview } from "@/lib/photo-access";
import { driveDownload, explainGoogleError, GoogleApiError, needsDriveConsent, setApiTokenRefresher } from "@/lib/google-rest";
import { keepSubmittedDraft, planChecklistFaults, sameChecklistMonth, spreadFixNote } from "@/lib/checklist";
import { readHandoverResume, writeHandoverResume } from "@/lib/photo-copy";
import { DEMO_CONNECTION, buildDemo } from "@/lib/mock-data";
import {
  canAccess,
  copySchool,
  recopySchoolFiles,
  type HandoverResult,
  createSchoolBundle,
  ensureOwnPhotoFolder,
  findSchools,
  loadSchool,
  sheetOutage,
  rememberStaff,
  resolvePhotoFolder,
  appendAdminLog,
  saveLegal,
  saveMenu,
  saveLocations,
  lookupReportFolderName,
  saveReportPdf,
  savePeople,
  assertChecklistCurrent,
  blankLocation,
  ChecklistConflictError,
  saveChecklistEntry,
  saveRecords,
  STALE_MESSAGE,
  saveSettings,
  shareWithDomain,
  shareWithEmails,
  trashOldPhotos,
  uploadEvidenceFile,
  uploadPhoto,
} from "@/lib/school-data";
import { readDemoChecklists, readDemoRecords, writeDemoChecklists, writeDemoRecords } from "@/lib/demo-store";
import { mergeLocations } from "@/lib/place-edit";
import { CHECKER_KEY, CHECKER_MEMORY_MS, CHECKER_UNTIL_KEY, savedCheckerName } from "@/lib/duty";
import { normalizeFaultRecord } from "@/lib/fault-field";
import { runBusyTask } from "@/lib/busy-guard";
import { faultStatusLog } from "@/lib/fault-log";
import { clipFixNote, REPORT_FOLDER_NAME, type CheckAnswer, type Checklist, type Connection, type Fault, type FoundSchool, type LegalItem, type Location, type MenuItem, type Person, type SchoolSnapshot, type Settings, type User } from "@/lib/types";
import { askConfirm, ConfirmHost } from "./confirm";
import { AppProvider, useApp, type AppModel, type FaultDraft, type InstallPrompt, type Phase, type ReportBoot, type Tab } from "./context";
import { ChooseView, DriveScopeView, HandoverView, JoinView, LoadingView, OfflineView, SetupView, WelcomeView } from "./entry-views";
import { Toast } from "./bits";
import { Facility } from "./facility";

const ADMIN_UNTIL = "safety.adminUntil";

function clearAdminUntil() {
  try { sessionStorage.removeItem(ADMIN_UNTIL); } catch { /* 세션을 지우지 못해도 관리자 모드는 끕니다. */ }
}

type Bag = {
  demo: boolean;
  user: User | null;
  settings: Settings | null;
  locations: Location[];
  people: Person[];
  records: Fault[];
  checklists: Checklist[];
  legal: LegalItem[];
  menu: MenuItem[];
  connection: Connection | null;
  checkerName: string;
  link: Partial<Connection> | null;
  linkKind: "join" | "handover" | null;
};

function readConnection(): Connection | null {
  try {
    const raw = localStorage.getItem(CONNECTION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Connection;
    if (!parsed.spreadsheetId) return null;
    return {
      spreadsheetId: parsed.spreadsheetId,
      rootFolderId: parsed.rootFolderId || "",
      photoFolderId: parsed.photoFolderId || "",
    };
  } catch {
    return null;
  }
}

async function requestOldPhotoFolder(token: string) {
  try {
    const id = await pickDriveFile(token, "folder", "예전 안전점검사진 폴더를 선택하세요");
    return [id];
  } catch {
    return [];
  }
}

function describeCopy(result: HandoverResult) {
  const names = result.failed.map((file) => file.name).filter(Boolean);
  const listed = names.slice(0, 8).join(", ");
  const more = names.length > 8 ? ` 외 ${names.length - 8}개` : "";
  const missed = names.length ? ` 복사하지 못한 파일: ${listed}${more}. 예전 링크는 그대로 뒀습니다.` : "";
  return `기록 ${result.records}건을 복사했습니다. 사진·증빙·보고서 ${result.photosCopied}개를 내 드라이브로 복사했고, ${result.photosLinked}개는 예전 링크로 남겨 두었습니다.${missed} 옛 폴더는 지우지 마세요. 선생님 초대는 다시 해 주세요.`;
}

function writeConnection(connection: Connection | null) {
  if (!connection || connection.spreadsheetId.startsWith("demo")) localStorage.removeItem(CONNECTION_KEY);
  else localStorage.setItem(CONNECTION_KEY, JSON.stringify(connection));
}

function readQuery() {
  const params = new URLSearchParams(window.location.search);
  const kind = params.get("handover") ? "handover" : params.get("join") ? "join" : null;
  const link = kind ? { spreadsheetId: params.get(kind) || undefined, rootFolderId: params.get("root") || undefined } : null;
  return { params, kind: kind as Bag["linkKind"], link };
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("사진을 읽지 못했습니다."));
    reader.readAsDataURL(blob);
  });
}

function photoName(place: string, index: number) {
  const safe = place.replace(/[\\/:*?"<>|]/g, "").slice(0, 20) || "점검";
  return `${safe}-${localDay(new Date().toISOString())}-${index + 1}.jpg`;
}

async function publishInspectionPhoto(
  token: string,
  current: { settings: Settings | null; people: Person[]; user: User | null; connection: Connection | null },
  folderId: string,
  file: Blob,
  filename: string,
) {
  const readers = photoReaderEmails({
    adminEmail: current.settings?.adminEmail || "",
    people: current.people,
    uploaderEmail: current.user?.email || "",
  });
  const uploaded = await uploadPhoto({ token }, folderId, file, filename, readers);
  const sheetId = current.connection?.spreadsheetId;
  if (sheetId) {
    const preview = await sheetPreviewBlob(file).catch(() => null);
    if (preview) {
      const data = await blobToBase64(preview);
      await savePhotoPreview({ token }, sheetId, uploaded.id, data).catch(() => undefined);
    }
  }
  return uploaded;
}

setApiTokenRefresher(() => refreshTokenSilently());

function dataStamp(snapshot: Pick<SchoolSnapshot, "settings" | "locations" | "people" | "records" | "legal" | "checklists">) {
  return JSON.stringify({
    settings: snapshot.settings,
    locations: snapshot.locations,
    people: snapshot.people,
    records: snapshot.records,
    legal: snapshot.legal,
    checklists: snapshot.checklists,
  });
}

async function apiToken(interactive: boolean) {
  return getToken(interactive);
}

export function App() {
  const model = useSchoolApp();
  return (
    <AppProvider value={model}>
      <Frame />
    </AppProvider>
  );
}

function UpdateBanner({ onUpdate }: { onUpdate: () => void }) {
  return (
    <div className="updbar">
      <span>새 버전이 나왔어요</span>
      <button type="button" onClick={onUpdate}>업데이트</button>
    </div>
  );
}

function Frame() {
  const model = useApp();
  const screen = (() => {
  if (model.phase === "loading") return <LoadingView />;
  if (model.phase === "offline") return <OfflineView />;
  if (model.phase === "welcome") return <WelcomeView />;
  if (model.phase === "consent") return <DriveScopeView />;
  if (model.phase === "choose") return <PageWrap choose={<ChooseView />} />;
  if (model.phase === "setup") return <PageWrap choose={<SetupView />} />;
  if (model.phase === "join") return <PageWrap choose={<JoinView />} />;
  if (model.phase === "handover") return <PageWrap choose={<HandoverView />} />;
  return <Facility />;
  })();
  return (
    <>
      {screen}
      <ConfirmHost />
      <Toast text={model.notice} />
      {model.updateReady ? <UpdateBanner onUpdate={() => void model.applyUpdate()} /> : null}
    </>
  );
}

function PageWrap({ choose }: { choose: ReactNode }) {
  const model = useApp();
  return (
    <div className="min-h-dvh">
      {model.busy ? <p className="px-5 pt-4 text-sm text-primary">{model.busy}</p> : null}
      {model.error ? (
        <p className="mx-5 mt-3 rounded-xl bg-[var(--red-bg)] px-3 py-2 text-sm text-[var(--red-tx)]" role="alert">
          {model.error}
        </p>
      ) : null}
      {choose}
    </div>
  );
}

function useSchoolApp(): AppModel {
  const [phase, setPhase] = useState<Phase>("loading");
  const [demo, setDemo] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copyReport, setCopyReport] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [locations, setLocations] = useState<Location[]>([]);
  const [menu, setMenu] = useState<AppModel["menu"]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [records, setRecords] = useState<Fault[]>([]);
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [legal, setLegal] = useState<LegalItem[]>([]);
  const [connection, setConnection] = useState<Connection | null>(null);
  const [reportFolder, setReportFolder] = useState(REPORT_FOLDER_NAME);
  useEffect(() => {
    const root = connection?.rootFolderId;
    if (demo || !root) {
      setReportFolder(REPORT_FOLDER_NAME);
      return;
    }
    let live = true;
    void (async () => {
      try {
        const name = await lookupReportFolderName({ token: await apiToken(false) }, root);
        if (live) setReportFolder(name);
      } catch {
        if (live) setReportFolder(REPORT_FOLDER_NAME);
      }
    })();
    return () => {
      live = false;
    };
  }, [connection?.rootFolderId, demo]);
  const [found, setFound] = useState<FoundSchool[]>([]);
  const [tab, setTab] = useState<Tab>("home");
  const [reportBoot, setReportBoot] = useState<ReportBoot>(null);
  const [checkerName, setCheckerName] = useState("");
  const [adminMode, setAdminMode] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallPrompt | null>(null);
  const [linkKind, setLinkKind] = useState<Bag["linkKind"]>(null);
  const busyRef = useRef(false);
  const legalQueue = useRef<LegalItem[] | null>(null);
  const legalPump = useRef(false);
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const loadedStamp = useRef("");
  const adminRef = useRef(false);
  const adminRestored = useRef(false);
  useEffect(() => {
    if (phase !== "ready" || adminRestored.current) return;
    adminRestored.current = true;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(ADMIN_UNTIL);
    } catch {
      return;
    }
    if (adminSessionActive(raw)) {
      adminRef.current = true;
      setAdminMode(true);
      return;
    }
    if (raw) clearAdminUntil();
  }, [phase]);
  const waitingWorker = useRef<ServiceWorker | null>(null);
  const reloadOnControl = useRef(false);
  const [updateReady, setUpdateReady] = useState(false);
  adminRef.current = adminMode;
  const bag = useRef<Bag>({
    demo: false,
    user: null,
    settings: null,
    locations: [],
    people: [],
    records: [],
    checklists: [],
    legal: [],
    menu: [],
    connection: null,
    checkerName: "",
    link: null,
    linkKind: null,
  });

  const apply = useCallback((snapshot: SchoolSnapshot, profile: User, next: Connection, isDemo: boolean) => {
    let saved = "";
    try {
      saved = savedRealName(localStorage, profile.email);
    } catch {
      saved = "";
    }
    const identity = resolveSchoolIdentity({
      email: profile.email,
      googleName: profile.name,
      people: snapshot.people,
      savedName: saved,
      personalAccount: !isSchoolGoogleAccount(profile),
    });
    let remembered = "";
    try {
      remembered = savedCheckerName(snapshot.people, localStorage.getItem(CHECKER_KEY), localStorage.getItem(CHECKER_UNTIL_KEY));
    } catch {
      remembered = "";
    }
    const checker = identity.needsRealName ? "" : remembered || identity.name;
    bag.current = {
      ...bag.current,
      user: profile,
      settings: snapshot.settings,
      locations: snapshot.locations,
      people: snapshot.people,
      records: snapshot.records,
      checklists: snapshot.checklists || [],
      legal: snapshot.legal,
      menu: snapshot.menu,
      connection: next,
      demo: isDemo,
      checkerName: checker,
    };
    const records = (isDemo ? readDemoRecords(snapshot.records) : snapshot.records).map(normalizeFaultRecord);
    const checklists = isDemo ? readDemoChecklists(snapshot.checklists || []) : snapshot.checklists || [];
    bag.current.records = records;
    bag.current.checklists = checklists;
    setUser(profile);
    setSettings(snapshot.settings);
    setLocations(snapshot.locations);
    setMenu(snapshot.menu);
    setPeople(snapshot.people);
    setRecords(records);
    setChecklists(checklists);
    setLegal(snapshot.legal);
    setConnection(next);
    setDemo(isDemo);
    setCheckerName(checker);
    if (!isDemo) writeConnection(next);
    else localStorage.removeItem(CONNECTION_KEY);
    if (checker) localStorage.setItem(CHECKER_KEY, checker);
    if (!isDemo) loadedStamp.current = dataStamp(snapshot);
  }, []);

  const guard = useCallback(async (label: string, task: () => Promise<void>) => {
    setError(null);
    return runBusyTask({
      busy: busyRef,
      label,
      setBusy,
      task,
      onError: (error) => {
        if (needsDriveConsent(error)) {
          clearToken();
          setPhase("consent");
          setError(null);
          return;
        }
        const message = error instanceof GoogleApiError ? explainGoogleError(error) : error instanceof Error ? error.message : "저장하지 못했습니다.";
        setError(message);
      },
    });
  }, []);

  const openSnapshot = useCallback(
    async (next: Connection, profile: User, interactive: boolean) => {
      rememberSignedInEmail(profile.email);
      const token = await apiToken(interactive);
      try {
        const snapshot = await loadSchool({ token }, next.spreadsheetId);
        apply(snapshot, profile, next, false);
      } catch (error) {
        if (!(error instanceof GoogleApiError) || !retryInteractiveOn401(error.status, interactive)) throw error;
        const again = await apiToken(true);
        const snapshot = await loadSchool({ token: again }, next.spreadsheetId);
        apply(snapshot, profile, next, false);
      }
    },
    [apply],
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("demo") === "1" || !navigator.onLine) return;
    const saved = readConnection();
    const { kind } = readQuery();
    const entry = sessionEntryPlan({
      online: true,
      demo: false,
      hasConnection: Boolean(saved),
      blockedQuery: kind != null,
      tokenValid: hasFreshAccessToken(),
      loginHint: readLoginHint(localStorage),
    });
    if (entry === "welcome") {
      setPhase((current) => (current === "loading" ? "welcome" : current));
      return;
    }
    let cancel = false;
    const timer = window.setTimeout(() => {
      cancel = true;
      abandonTokenRequest();
      setPhase((current) => (current === "loading" ? "welcome" : current));
    }, SILENT_AUTH_MS);
    void (async () => {
      try {
        const token = await getToken(false);
        if (cancel || !saved) return;
        const profile = await fetchProfile(token);
        if (cancel) return;
        try {
          await openSnapshot(saved, profile, false);
        } catch (error) {
          if (cancel) return;
          if (!(error instanceof GoogleApiError) || error.status !== 401) throw error;
          const again = await refreshTokenSilently();
          if (cancel) return;
          const refreshed = await fetchProfile(again);
          if (cancel) return;
          await openSnapshot(saved, refreshed, false);
        }
        if (!cancel) setPhase("ready");
      } catch {
        if (!cancel) setPhase((current) => (current === "loading" ? "welcome" : current));
      } finally {
        window.clearTimeout(timer);
      }
    })();
    return () => {
      cancel = true;
      window.clearTimeout(timer);
      abandonTokenRequest();
    };
  }, [openSnapshot]);

  const pullLatest = useCallback(
    async (token: string) => {
      const current = bag.current;
      if (current.demo || !current.connection || !current.user) return;
      const snapshot = await loadSchool({ token }, current.connection.spreadsheetId);
      apply(snapshot, current.user, current.connection, false);
    },
    [apply],
  );

  const ensureFresh = useCallback(
    async (token: string) => {
      const current = bag.current;
      if (current.demo || !current.connection || !current.user) return;
      const snapshot = await loadSchool({ token }, current.connection.spreadsheetId);
      const stamp = dataStamp(snapshot);
      if (loadedStamp.current && stamp !== loadedStamp.current) {
        apply(snapshot, current.user, current.connection, false);
        throw new Error(STALE_MESSAGE);
      }
      loadedStamp.current = stamp;
    },
    [apply],
  );

  useEffect(() => {
    const onInstall = (event: Event) => {
      event.preventDefault();
      const promptEvent = event as Event & { prompt: () => Promise<void> };
      setInstallEvent({ prompt: () => promptEvent.prompt() });
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    const { params, kind, link: queryLink } = readQuery();
    // The URL and localStorage exist only in the browser, after the server render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLinkKind(kind);
    bag.current.link = queryLink;
    bag.current.linkKind = kind;
    void (async () => {
      if (!navigator.onLine) {
        setPhase("offline");
        return;
      }
      if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
        void navigator.serviceWorker.register(withBase("/sw.js"), { scope: withBase("/") }).then((reg) => {
        if (reg) {
          const watch = (worker: ServiceWorker | null) => {
            if (!worker) return;
            const onState = () => {
              if (worker.state !== "installed") return;
              if (navigator.serviceWorker.controller) {
                waitingWorker.current = worker;
                setUpdateReady(true);
              } else worker.postMessage({ type: "SKIP_WAITING" });
            };
            if (worker.state === "installed") onState();
            else worker.addEventListener("statechange", onState);
          };
          watch(reg.installing);
          watch(reg.waiting);
          reg.addEventListener("updatefound", () => watch(reg.installing));
        }
        }).catch(() => undefined);
      }
      if (params.get("demo") === "1") {
        const built = await buildDemo(params.get("account") === "workspace" ? "workspace" : "gmail");
        const staffPreview = params.get("as") === "staff";
        const emptyPreview = params.get("as") === "empty";
        const guestPreview = params.get("as") === "guest";
        const demoAdmin = demoUserForQuery(built.user, params);
        const demoUser = emptyPreview
          ? { email: "gwangyoung@example.com", name: "이광영", hd: "happy.school.kr" }
          : staffPreview
            ? { email: "lee@happy.school.kr", name: "이하은", hd: "happy.school.kr" }
            : guestPreview
              ? { email: "new.teacher@gmail.com", name: "배틀쿠르즈", hd: "" }
              : demoAdmin;
        const nick = params.get("demoGoogleName")?.trim() || "";
        const namedUser = nick ? { ...demoUser, name: nick } : demoUser;
        const snapshot = nick && params.get("demoNickSheet") === "1"
          ? {
              ...built.snapshot,
              people: built.snapshot.people.map((person) => (person.email === namedUser.email ? { ...person, name: nick } : person)),
              locations: built.snapshot.locations.map((loc) => (loc.ownerEmail === namedUser.email ? { ...loc, owner: nick } : loc)),
            }
          : built.snapshot;
        apply(snapshot, namedUser, DEMO_CONNECTION, true);
        const view = staffPreview ? null : params.get("view");
        if (view === "setup") setPhase("setup");
        else if (view === "welcome") setPhase("welcome");
        else if (view === "month") {
          setTab("dash");
          adminRef.current = true;
          try { sessionStorage.setItem(ADMIN_UNTIL, String(Date.now() + 8 * 60 * 60 * 1000)); } catch { /* 저장하지 못해도 이번 화면은 관리자 모드입니다. */ }
          setAdminMode(true);
          setPhase("ready");
        } else if (view === "admin") {
          setTab("admin");
          adminRef.current = true;
          try { sessionStorage.setItem(ADMIN_UNTIL, String(Date.now() + 8 * 60 * 60 * 1000)); } catch { /* 저장하지 못해도 이번 화면은 관리자 모드입니다. */ }
          setAdminMode(true);
          setPhase("ready");
        } else if (view === "handover") {
          setPhase("handover");
        } else if (view === "inspect" || view === "photo") {
          setTab("report");
          setReportBoot(view === "photo" ? "photo" : "menu");
          setPhase("ready");
        } else setPhase("ready");
        return;
      }
      const saved = readConnection();
      const entry = sessionEntryPlan({
        online: true,
        demo: false,
        hasConnection: Boolean(saved),
        blockedQuery: kind != null,
        tokenValid: hasFreshAccessToken(),
        loginHint: readLoginHint(localStorage),
      });
      if (entry !== "welcome") return;
      setPhase("welcome");
    })();
    return () => window.removeEventListener("beforeinstallprompt", onInstall);
  }, [apply]);

  useEffect(() => {
    const onControl = () => {
      if (reloadOnControl.current) window.location.reload();
    };
    if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("controllerchange", onControl);
    let timer = 0;
    const look = async () => {
      try {
        const res = await fetch(`${withBase("/version.json")}?t=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const body = (await res.json()) as { version?: string };
          if (hasRemoteUpdate(APP_VERSION, body.version)) setUpdateReady(true);
        }
      } catch {
        /* 오프라인이면 다음 확인 때 다시 봅니다. */
      }
      if (!("serviceWorker" in navigator)) return;
      const reg = await navigator.serviceWorker.getRegistration(withBase("/")).catch(() => undefined);
      await reg?.update().catch(() => undefined);
      if (reg?.waiting && navigator.serviceWorker.controller) {
        waitingWorker.current = reg.waiting;
        setUpdateReady(true);
      }
    };
    void look();
    timer = window.setInterval(() => void look(), 30 * 60 * 1000);
    const onVis = () => {
      if (document.visibilityState === "visible") void look();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
      if ("serviceWorker" in navigator) navigator.serviceWorker.removeEventListener("controllerchange", onControl);
    };
  }, []);

  const assertAdmin = useCallback(() => {
    if (!adminRef.current) throw new Error("관리자만 할 수 있어요. 관리자 버튼으로 들어와 주세요.");
  }, []);

  const login = useCallback(async () => {
    await guard(loginBusyLabel("auth"), async () => {
      const token = phaseRef.current === "consent" ? await beginConsent() : await getToken(true, true);
      const profile = await fetchProfile(token);
      rememberSignedInEmail(profile.email);
      bag.current.user = profile;
      setUser(profile);
      const saved = readConnection();
      if (saved && bag.current.linkKind == null) {
        setBusy(loginBusyLabel("open"));
        try {
          await openSnapshot(saved, profile, true);
          setPhase("ready");
          return;
        } catch (error) {
          if (needsDriveConsent(error) || sheetOutage(error)) throw error;
          /* 이 연결을 열 수 없으면 학교를 다시 찾습니다 */
        }
      }
      setBusy(loginBusyLabel("search"));
      let schools: FoundSchool[] = [];
      const freshAdmin = bag.current.linkKind == null && !readConnection();
      try {
        schools = await findSchools({ token: await apiToken(true) });
      } catch (error) {
        const action = listingFailureAction({
          driveScopeGranted: hasDriveScopeGrant(),
          freshAdmin,
          insufficientScope: needsDriveConsent(error),
        });
        if (action === "consent") throw error;
        if (action === "empty") schools = [];
        else throw error;
      }
      setFound(schools);
      const screen = nextLoginScreen(schools.length, bag.current.linkKind, freshAdmin);
      if (screen === "ready") {
        await openSnapshot(schools[0].connection, profile, true);
        setPhase("ready");
        return;
      }
      setPhase(screen);
    });
  }, [guard, openSnapshot]);

  const enterDemo = useCallback(
    async (kind: "gmail" | "workspace") => {
      const built = await buildDemo(kind);
      const params = new URLSearchParams(window.location.search);
      const demoUser = demoUserForQuery(built.user, params);
      const nick = params.get("demoGoogleName")?.trim() || "";
      apply(built.snapshot, nick ? { ...demoUser, name: nick } : demoUser, DEMO_CONNECTION, true);
      setPhase("ready");
      setTab("home");
      setNotice(null);
      setError(null);
    },
    [apply],
  );

  const leaveDemo = useCallback(() => {
    bag.current.demo = false;
    setDemo(false);
    clearAdminUntil();
    setPhase("welcome");
    setAdminMode(false);
    setTab("home");
  }, []);

  const createSchool = useCallback(
    async (schoolName: string, pin: string, office = "", realName = "") => {
      if (!isPin(pin)) return;
      const officeName = office.trim().slice(0, 60);
      const schoolRealName = cleanRealName(realName);
      await guard("드라이브에 학교 데이터를 만드는 중", async () => {
        if (!isUsableRealName(schoolRealName)) throw new Error("학교 서류에 쓸 실명을 적어 주세요. 이메일 주소는 이름으로 쓰지 않습니다.");
        const profile = bag.current.user;
        if (!profile) throw new Error("먼저 구글로 로그인해 주세요.");
        try { writeSavedRealName(localStorage, profile.email, schoolRealName); } catch { /* 이 기기에 실명을 남기지 못해도 시트에는 적습니다. */ }
        if (bag.current.demo) {
          if (bag.current.settings) {
            const next = { ...bag.current.settings, schoolName, office: officeName, adminEmail: profile.email, pinHash: await hashPin(pin, "demo") };
            bag.current.settings = next;
            setSettings(next);
          }
          setPhase("ready");
          setAdminMode(true);
          setTab("admin");
          setNotice("체험 모드라 구글 드라이브에는 저장되지 않습니다.");
          return;
        }
        const token = await apiToken(true);
        const created = await createSchoolBundle({ token }, { schoolName, admin: { ...profile, name: schoolRealName }, pin, office: officeName });
        await openSnapshot(created, profile, true);
        setPhase("ready");
        setAdminMode(true);
        setTab("home");
        setNotice("드라이브에 학교안전점검_데이터 폴더와 안전점검사진 폴더를 만들었습니다.");
      });
    },
    [guard, openSnapshot],
  );

  const openFound = useCallback(
    async (school: FoundSchool) => {
      await guard("기록을 불러오는 중", async () => {
        const profile = bag.current.user;
        if (!profile) throw new Error("먼저 로그인해 주세요.");
        await openSnapshot(school.connection, profile, true);
        setPhase("ready");
      });
    },
    [guard, openSnapshot],
  );

  const connectJoin = useCallback(async () => {
    await guard("점검 시트를 연결하는 중", async () => {
      if (bag.current.demo) {
        setPhase("ready");
        setNotice("체험 모드에서는 샘플 학교에 그대로 있습니다.");
        return;
      }
      const profile = bag.current.user;
      if (!profile) throw new Error("먼저 구글로 로그인해 주세요.");
      const token = await apiToken(true);
      const hint = bag.current.link;
      let sheetId = hint?.spreadsheetId || "";
      if (!sheetId || !(await canAccess({ token }, sheetId))) {
        const picked = await pickDriveFile(token, "sheet");
        if (hint?.spreadsheetId && picked !== hint.spreadsheetId) {
          throw new Error("고른 파일이 초대 링크의 점검 시트와 다릅니다.");
        }
        sheetId = picked;
      }
      const resolved = await resolvePhotoFolder({ token }, sheetId).catch(() => ({ rootFolderId: "", photoFolderId: "" }));
      const next: Connection = {
        spreadsheetId: sheetId,
        photoFolderId: "",
        rootFolderId: hint?.rootFolderId || resolved.rootFolderId,
      };
      await openSnapshot(next, profile, true);
      const saved = (() => {
        try { return savedRealName(localStorage, profile.email); } catch { return ""; }
      })();
      const identity = resolveSchoolIdentity({
        email: profile.email,
        googleName: profile.name,
        people: bag.current.people,
        savedName: saved,
        personalAccount: !isSchoolGoogleAccount(profile),
      });
      if (!identity.needsRealName && identity.name) {
        const peopleNext = await rememberStaff({ token }, sheetId, {
          name: identity.name,
          email: profile.email,
          fields: "",
          notify: true,
          phone: "",
          coAdmin: false,
          pinHash: "",
        });
        bag.current.people = peopleNext;
        setPeople(peopleNext);
      }
      adminRef.current = false;
      clearAdminUntil();
      setAdminMode(false);
      setTab("home");
      setPhase("ready");
      setNotice("시트를 연결했습니다. 사진은 선생님 드라이브의 안전점검사진 폴더에 저장됩니다.");
    });
  }, [guard, openSnapshot]);

  const runHandover = useCallback(
    async (pin: string, realName = "") => {
      if (!isPin(pin)) return;
      const schoolRealName = cleanRealName(realName);
      await guard("내 드라이브로 복사하는 중", async () => {
        if (!isUsableRealName(schoolRealName)) throw new Error("학교 서류에 쓸 실명을 적어 주세요. 이메일 주소는 이름으로 쓰지 않습니다.");
        if (bag.current.linkKind === "join" && !adminRef.current) {
          throw new Error("초대받은 선생님은 점검과 고장 알리기만 할 수 있어요.");
        }
        const profile = bag.current.user;
        if (!profile) throw new Error("먼저 구글로 로그인해 주세요.");
        try { writeSavedRealName(localStorage, profile.email, schoolRealName); } catch { /* 이 기기에 실명을 남기지 못해도 복사는 이어 갑니다. */ }
        setCopyReport(null);
        if (bag.current.demo) {
          for (const step of [12, 37, 80, 120]) {
            setBusy(`사진 복사 중 ${step}/120`);
            await new Promise((resolve) => window.setTimeout(resolve, 700));
          }
          const text = "체험 모드에서는 드라이브를 바꾸지 않습니다. 사진도 내 드라이브로 복사돼요. 예전 폴더는 그대로 두세요.";
          setCopyReport(text);
          setNotice(text);
          return;
        }
        const token = await apiToken(true);
        const hint = bag.current.link;
        let sheetId = hint?.spreadsheetId || bag.current.connection?.spreadsheetId || "";
        if (!sheetId || !(await canAccess({ token }, sheetId))) {
          const picked = await pickDriveFile(token, "sheet");
          if (hint?.spreadsheetId && picked !== hint.spreadsheetId) {
            throw new Error("고른 파일이 넘겨받기 링크의 시트와 다릅니다.");
          }
          sheetId = picked;
        }
        const saved = readHandoverResume(localStorage, sheetId, profile.email);
        const remember = (connection: Connection, progress: string) =>
          writeHandoverResume(localStorage, { sourceId: sheetId, email: profile.email, connection, progress });
        const result = await copySchool({ token }, sheetId, { ...profile, name: schoolRealName }, pin, {
          destination: saved?.connection,
          onDestination: (connection) => remember(connection, saved?.progress || ""),
          onProgress: (text) => {
            setBusy(text);
            const latest = readHandoverResume(localStorage, sheetId, profile.email);
            if (latest) remember(latest.connection, text);
          },
          requestFolderAccess: () => requestOldPhotoFolder(token),
        });
        await openSnapshot(result.connection, profile, true);
        remember(result.connection, "");
        const text = describeCopy(result);
        setCopyReport(text);
        setNotice(text);
        setPhase("handover");
      });
    },
    [guard, openSnapshot],
  );

  const recopyPhotos = useCallback(async () => {
    await guard("사진 다시 복사하는 중", async () => {
      const profile = bag.current.user;
      if (!profile) throw new Error("먼저 구글로 로그인해 주세요.");
      const adminEmail = bag.current.settings?.adminEmail || "";
      if (!adminRef.current && !isSchoolOwner(profile.email, adminEmail, bag.current.people)) {
        throw new Error("관리자만 사진을 다시 복사할 수 있어요.");
      }
      setCopyReport(null);
      if (bag.current.demo) {
        for (const step of [12, 37, 80, 120]) {
          setBusy(`사진 복사 중 ${step}/120`);
          await new Promise((resolve) => window.setTimeout(resolve, 700));
        }
        const text = "체험 모드에서는 사진을 다시 복사하지 않습니다. 사진도 내 드라이브로 복사돼요. 예전 폴더는 그대로 두세요.";
        setCopyReport(text);
        setNotice(text);
        setPhase("handover");
        return;
      }
      const current = bag.current.connection;
      if (!current) throw new Error("연결된 학교 데이터가 없어요.");
      const token = await apiToken(true);
      const result = await recopySchoolFiles({ token }, current, {
        onProgress: (text) => setBusy(text),
        requestFolderAccess: () => requestOldPhotoFolder(token),
      });
      const text = describeCopy(result);
      setCopyReport(text);
      setNotice(text);
      setPhase("handover");
    });
  }, [guard]);

  const persist = useCallback(async (patch: Partial<Bag>) => {
    Object.assign(bag.current, patch);
    if (patch.locations) setLocations(patch.locations);
    if (patch.people) setPeople(patch.people);
    if (patch.records) setRecords(patch.records);
    if (patch.checklists) setChecklists(patch.checklists);
    if (patch.legal) setLegal(patch.legal);
    if (patch.menu) setMenu(patch.menu);
    if (patch.settings) setSettings(patch.settings);
    if (patch.records && bag.current.demo) writeDemoRecords(patch.records);
    if (patch.checklists && bag.current.demo) writeDemoChecklists(patch.checklists);
  }, []);

  const noteAdmin = useCallback(async (action: string, detail = "", who?: string) => {
    const current = bag.current;
    if (current.demo || !current.connection) return;
    const email = current.user?.email.toLowerCase() || "";
    const actor = who || (email && isSchoolOwner(email, current.settings?.adminEmail || "", current.people) ? `소유자 ${email}` : current.checkerName || "알 수 없음");
    try {
      await appendAdminLog({ token: await apiToken(false) }, current.connection.spreadsheetId, actor, action, detail);
    } catch {
      /* 기록 실패가 원래 저장을 막지 않습니다. */
    }
  }, []);

  const saveSchoolSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const saved = await guard("저장하는 중", async () => {
        assertAdmin();
        const current = bag.current.settings;
        if (!current) return;
        const next = { ...current, ...patch };
        await persist({ settings: next });
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
          await saveSettings({ token }, bag.current.connection.spreadsheetId, next);
          await pullLatest(token);
        }
        setNotice("저장했습니다.");
        const detail = (fields: Record<string, string | number | boolean | undefined>) =>
          JSON.stringify(Object.fromEntries(Object.entries(fields).filter(([, value]) => value != null).map(([key, value]) => [key, String(value).slice(0, 60)])));
        if (["schoolName", "office", "officerName", "officerTitle", "yearMode", "checkDay", "defaultDueDays", "followDays"].some((key) => key in patch)) {
          await noteAdmin("학교 설정", detail({ school: patch.schoolName, office: patch.office, officerName: patch.officerName, officerTitle: patch.officerTitle, yearMode: patch.yearMode, checkDay: patch.checkDay, followDays: patch.followDays, defaultDueDays: patch.defaultDueDays }));
        }
        if ("authMode" in patch) await noteAdmin("본인 확인 방식", detail({ mode: patch.authMode }));
        if ("testMode" in patch) await noteAdmin("테스트 모드", patch.testMode ? "켬" : "끔");
        if ("coMail" in patch) await noteAdmin("공동관리자 설정", patch.coMail ? "켬" : "끔");
        if (["photoQuality", "cleanupYears", "previewMode", "notify", "notifyHour", "weekendNotify", "manualUrl"].some((key) => key in patch)) {
          await noteAdmin("설정 저장(기존 화면)", "");
        }
      });
      if (!saved) throw new Error("저장하지 못했습니다.");
    },
    [assertAdmin, ensureFresh, guard, noteAdmin, persist, pullLatest],
  );

  const salt = () => (bag.current.demo ? "demo" : bag.current.connection?.spreadsheetId || "");

  const model: AppModel = {
    phase,
    demo,
    busy,
    error,
    notice,
    user,
    settings,
    locations,
    menu,
    people,
    records,
    checklists,
    legal,
    connection,
    reportFolderName: reportFolder,
    found,
    tab,
    reportBoot,
    checkerName,
    needsRealName: (() => {
      if (!user) return false;
      let saved = "";
      try { saved = savedRealName(localStorage, user.email); } catch { saved = ""; }
      return resolveSchoolIdentity({ email: user.email, googleName: user.name, people, savedName: saved, personalAccount: !isSchoolGoogleAccount(user) }).needsRealName;
    })(),
    googleName: user?.name || "",
    adminMode,
    installEvent,
    hasInvite: linkKind === "join",
    hasHandover: linkKind === "handover",
    copyReport,
    clearError: () => setError(null),
    clearNotice: () => setNotice(null),
    login,
    enterDemo,
    leaveDemo,
    logout: () => {
      clearToken();
      try { clearLoginHint(localStorage); } catch { /* 힌트를 지우지 못해도 로그아웃은 합니다. */ }
      bag.current.user = null;
      setUser(null);
      clearAdminUntil();
      setAdminMode(false);
      setPhase("welcome");
    },
    switchAccount: async () => {
      if (bag.current.demo) {
        leaveDemo();
        return;
      }
      clearToken();
      try { clearLoginHint(localStorage); } catch { /* 힌트를 지우지 못해도 계정 선택은 엽니다. */ }
      bag.current.user = null;
      setUser(null);
      clearAdminUntil();
      setAdminMode(false);
      setPhase("welcome");
      await login();
    },
    disconnect: async () => {
      if (!(await askConfirm({ title: "연결을 끊을까요?", body: "이 브라우저에서만 연결을 끊어요. 드라이브의 기록은 지우지 않아요.", ok: "연결 끊기", danger: true }))) return;
      const leaving = browserDisconnectPlan();
      adminRef.current = false;
      if (leaving.clearTokens) clearToken();
      if (leaving.clearLoginHint) {
        try { clearLoginHint(localStorage); } catch { /* 힌트를 지우지 못해도 연결은 끊습니다. */ }
      }
      if (bag.current.demo) {
        leaveDemo();
        return;
      }
      if (leaving.clearConnection) writeConnection(null);
      bag.current.connection = null;
      bag.current.user = null;
      setConnection(null);
      setUser(null);
      if (leaving.clearAdminSession) clearAdminUntil();
      setAdminMode(false);
      setTab("home");
      setError(null);
      setNotice(null);
      setPhase(leaving.phase);
    },
    createSchool,
    saveRealName: async (name) => {
      const real = cleanRealName(name);
      if (!isUsableRealName(real)) {
        setError("실명을 두 글자 이상 적어 주세요. 이메일 주소는 이름으로 쓰지 않습니다.");
        return false;
      }
      const profileNow = bag.current.user;
      const previousNow = profileNow ? staffNameForEmail(bag.current.people, profileNow.email) : "";
      const sameNameNow = bag.current.people.filter((person) => person.name === real);
      if (profileNow && !previousNow && sameNameNow.length > 0) {
        setError("명단에 같은 이름이 있습니다. 이름 고르기에서 연락처 뒤 4자리나 PIN으로 확인한 뒤 이 계정을 연결해 주세요.");
        return false;
      }
      const ok = await guard("실명을 저장하는 중", async () => {
        const profile = bag.current.user;
        if (!profile) throw new Error("먼저 로그인해 주세요.");
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
        }
        const previous = staffNameForEmail(bag.current.people, profile.email);
        let peopleNext = previous
          ? renameStaffByEmail(bag.current.people, profile.email, real)
          : [...bag.current.people, { name: real, email: profile.email.toLowerCase(), fields: "", notify: true, phone: "", coAdmin: false, pinHash: "" }];
        const renamedPerson = previous ? findPersonByEmail(bag.current.people, profile.email) : undefined;
        const locationsNext = previous
          ? renameOwnerByEmail(bag.current.locations, profile.email, previous, real, renamedPerson ? personEmails(renamedPerson) : [])
          : bag.current.locations;
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          if (previous) {
            await savePeople({ token }, bag.current.connection.spreadsheetId, peopleNext);
            await saveLocations({ token }, bag.current.connection.spreadsheetId, locationsNext);
          } else {
            peopleNext = await rememberStaff({ token }, bag.current.connection.spreadsheetId, {
              name: real,
              email: profile.email,
              fields: "",
              notify: true,
              phone: "",
              coAdmin: false,
              pinHash: "",
            });
          }
          await pullLatest(token);
        }
        await persist({ people: peopleNext, locations: locationsNext });
        try { writeSavedRealName(localStorage, profile.email, real); } catch { /* 이 기기에 남기지 못해도 시트 실명은 씁니다. */ }
        const currentChecker = bag.current.checkerName;
        if (!currentChecker || currentChecker === previous || currentChecker === real) {
          bag.current.checkerName = real;
          setCheckerName(real);
          try {
            localStorage.setItem(CHECKER_KEY, real);
            localStorage.setItem(CHECKER_UNTIL_KEY, String(Date.now() + CHECKER_MEMORY_MS));
          } catch { /* 기억하지 못해도 이번 점검은 이어 갑니다. */ }
        }
        setNotice("실명을 저장했습니다. 점검 기록과 이름 고르기에 이 이름이 쓰입니다.");
      });
      return ok;
    },
    linkAltAccount: async (email, personName) => {
      return guard("다른 계정을 연결하는 중", async () => {
        const key = email.trim().toLowerCase();
        if (!validEmail(key)) throw new Error("구글 계정 이메일을 적어 주세요.");
        const profile = bag.current.user;
        if (!profile) throw new Error("먼저 로그인해 주세요.");
        const mine = findPersonByEmail(bag.current.people, profile.email);
        const admin = adminRef.current || isSchoolOwner(profile.email, bag.current.settings?.adminEmail || "", bag.current.people);
        if (!mine && !admin) throw new Error("이름 고르기에서 연락처나 PIN으로 확인한 뒤에 계정을 연결할 수 있습니다.");
        const targetName = (personName || mine?.name || "").trim();
        const matches = bag.current.people.filter((person) => person.name === targetName);
        if (matches.length !== 1) throw new Error(matches.length ? "같은 이름이 여러 명입니다. 관리자가 계정을 연결해 주세요." : "연결할 선생님을 명단에서 찾지 못했습니다.");
        const target = matches[0];
        if (!admin && mine && target.email !== mine.email) throw new Error("지금 로그인한 계정의 선생님에게만 다른 계정을 연결할 수 있습니다.");
        if (!admin && !canAttachLoginEmail(target, bag.current.settings?.adminEmail || "")) {
          throw new Error("관리자와 공동관리자 계정은 관리자가 초대한 주소만 연결됩니다.");
        }
        const taken = findPersonByEmail(bag.current.people, key);
        if (taken && taken.name !== target.name) throw new Error("그 계정은 이미 다른 선생님에게 연결되어 있습니다.");
        if (personHasEmail(target, key)) {
          setNotice("이미 이 선생님에게 연결된 계정입니다.");
          return;
        }
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
        }
        const next = bag.current.people.map((person) => (person.email === target.email && person.name === target.name ? withAltEmail(person, key) : person));
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await savePeople({ token }, bag.current.connection.spreadsheetId, next);
          if (adminRef.current || isSchoolOwner(profile.email, bag.current.settings?.adminEmail || "", bag.current.people)) {
            const errors = await shareWithEmails({ token }, bag.current.connection, [key]);
            if (errors.length) setError(errors[0]);
          }
          await pullLatest(token);
        }
        await persist({ people: next });
        setNotice(`${key} 계정을 ${target.name} 선생님에게 연결했습니다. 이 계정으로 로그인해도 같은 실명으로 점검합니다.`);
      });
    },
    linkVerifiedLogin: async (personEmail) => {
      return guard("계정을 연결하는 중", async () => {
        const profile = bag.current.user;
        if (!profile) throw new Error("먼저 로그인해 주세요.");
        const key = personEmail.trim().toLowerCase();
        const matches = bag.current.people.filter((person) => person.email.trim().toLowerCase() === key);
        if (matches.length !== 1) throw new Error("연결할 선생님을 명단에서 한 명으로 찾지 못했습니다.");
        const target = matches[0];
        if (!canAttachLoginEmail(target, bag.current.settings?.adminEmail || "")) {
          setNotice("관리자와 공동관리자의 다른 계정은 관리자가 초대한 뒤에 연결됩니다.");
          return;
        }
        const taken = findPersonByEmail(bag.current.people, profile.email);
        if (taken && taken.email !== target.email) throw new Error("이 계정은 이미 다른 선생님에게 연결되어 있습니다.");
        if (personHasEmail(target, profile.email)) return;
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
        }
        const next = bag.current.people.map((person) => (person.email === target.email && person.name === target.name ? withAltEmail(person, profile.email) : person));
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await savePeople({ token }, bag.current.connection.spreadsheetId, next);
          await pullLatest(token);
        }
        await persist({ people: next });
      });
    },
    openFound,
    connectJoin,
    runHandover,
    recopyPhotos,
    go: (next) => {
      setError(null);
      setPhase(next);
    },
    setTab: (next) => {
      if ((next === "dash" || next === "admin") && !adminRef.current) return;
      setTab(next);
    },
    setChecker: (name) => {
      bag.current.checkerName = name;
      setCheckerName(name);
      localStorage.setItem(CHECKER_KEY, name);
      localStorage.setItem(CHECKER_UNTIL_KEY, String(Date.now() + CHECKER_MEMORY_MS));
    },
    enterAdmin: () => {
      const email = bag.current.user?.email || "";
      const adminEmail = bag.current.settings?.adminEmail || "";
      if (!isSchoolOwner(email, adminEmail, bag.current.people)) return;
      adminRef.current = true;
      sessionStorage.setItem(ADMIN_UNTIL, String(Date.now() + 8 * 60 * 60 * 1000));
      setAdminMode(true);
      setTab("admin");
      void noteAdmin("관리자 모드 시작", "소유자", `소유자 ${email.toLowerCase()}`);
    },
    leaveAdmin: () => {
      adminRef.current = false;
      clearAdminUntil();
      setAdminMode(false);
      setTab("home");
    },
    unlockPin: async (pin) => {
      if (!isStaffPin(pin)) return false;
      const person = bag.current.people.find((p) => p.coAdmin && p.name === bag.current.checkerName);
      if (!person) return false;
      const ok = person.pinHash ? (await hashPin(pin, salt())) === person.pinHash : pin === "1234";
      if (!ok) return false;
      const initial = !person.pinHash;
      adminRef.current = true;
      sessionStorage.setItem(ADMIN_UNTIL, String(Date.now() + 8 * 60 * 60 * 1000));
      setAdminMode(true);
      setTab("admin");
      void noteAdmin("관리자 모드 시작", initial ? "공동관리자 초기 PIN" : "공동관리자 PIN", person.name);
      return true;
    },
    saveSchoolSettings,
    saveLocation: async (loc, linkText) => {
      await guard("장소를 저장하는 중", async () => {
        assertAdmin();
        const before = bag.current.locations;
        const nextLoc = loc.id ? loc : blankLocation(loc);
        const next = mergeLocations(bag.current.locations, nextLoc);
        const records = linkText
          ? bag.current.records.map((row) =>
              !row.locId && row.location === linkText ? { ...row, locId: nextLoc.id, location: locText(nextLoc) } : row,
            )
          : bag.current.records;
        const changedRecords = linkText
          ? records.filter((row) => bag.current.records.some((item) => item.id === row.id && item.locId !== row.locId))
          : [];
        await persist({ locations: next, records });
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
          await saveLocations({ token }, bag.current.connection.spreadsheetId, [nextLoc]);
          if (changedRecords.length) await saveRecords({ token }, bag.current.connection.spreadsheetId, changedRecords);
          await pullLatest(token);
        }
        if (linkText) await noteAdmin("직접입력 장소 추가", JSON.stringify({ name: linkText.slice(0, 60) }));
        else {
          const prev = before.find((item) => item.id === nextLoc.id);
          const onlyActive = prev && prev.active !== nextLoc.active && prev.place === nextLoc.place && prev.owner === nextLoc.owner && prev.cycle === nextLoc.cycle;
          await noteAdmin(onlyActive ? "장소 사용/사용 안 함" : "장소 저장", JSON.stringify({ id: nextLoc.id, place: nextLoc.place, on: nextLoc.active }));
        }
        setNotice(linkText ? "장소를 목록에 넣고 지난 기록을 연결했습니다." : "장소를 저장했습니다.");
      });
    },
    replaceLocations: async (next, audit) => {
      await guard("장소 목록을 저장하는 중", async () => {
        assertAdmin();
        await persist({ locations: next });
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
          await saveLocations({ token }, bag.current.connection.spreadsheetId, next);
          await pullLatest(token);
        }
        if (audit?.op === "placesApply") await noteAdmin("장소·담당자 엑셀 적용", JSON.stringify({ deactivate: audit.deactivate }));
        if (audit?.op === "replaceOwner") await noteAdmin("기존 관리 기능: replaceOwner", "");
        setNotice("장소 목록을 반영했습니다.");
      });
    },
    savePeople: async (next) => {
      await guard("담당자를 저장하는 중", async () => {
        assertAdmin();
        const before = bag.current.people;
        await persist({ people: next });
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
          await savePeople({ token }, bag.current.connection.spreadsheetId, next);
          await pullLatest(token);
        }
        for (const person of next) {
          const prev = before.find((row) => row.name === person.name);
          if (!prev) continue;
          if (prev.coAdmin !== person.coAdmin) {
            await noteAdmin("공동관리자 지정", `${person.name}${person.coAdmin ? " 지정" : " 해제"}`);
          }
          if (prev.pinHash && !person.pinHash) {
            await noteAdmin("공동관리자 PIN 초기화", `${person.name} · 초기 비밀번호로 들어온 뒤 본인 PIN을 정할 수 있음`);
          } else if (person.pinHash && person.pinHash !== prev.pinHash) {
            await noteAdmin(prev.pinHash ? "공동관리자 PIN 변경" : "공동관리자 PIN 만들기", "본인", person.name);
          }
        }
        setNotice("담당자를 저장했습니다.");
      });
    },
    saveLegal: async (next) => {
      legalQueue.current = next;
      const drain = async () => {
        if (legalPump.current) return;
        legalPump.current = true;
        try {
          while (legalQueue.current) {
            if (busyRef.current) {
              await new Promise((resolve) => window.setTimeout(resolve, 200));
              continue;
            }
            const batch = legalQueue.current;
            legalQueue.current = null;
            const saved = await guard("법정점검을 저장하는 중", async () => {
              assertAdmin();
              const payload = legalQueue.current ?? batch;
              legalQueue.current = null;
              await persist({ legal: payload });
              if (!bag.current.demo && bag.current.connection) {
                const token = await apiToken(false);
                if (legalQueue.current) return;
                await ensureFresh(token);
                if (legalQueue.current) return;
                await saveLegal({ token }, bag.current.connection.spreadsheetId, payload);
                if (legalQueue.current) return;
                await pullLatest(token);
              }
              if (legalQueue.current) return;
              await noteAdmin("기존 관리 기능: saveLegalRow", "");
            });
            if (!saved && busyRef.current) legalQueue.current = legalQueue.current ?? batch;
          }
        } finally {
          legalPump.current = false;
        }
        if (legalQueue.current) await drain();
      };
      await drain();
    },
    saveMenu: async (next) => {
      await guard("점검 메뉴를 저장하는 중", async () => {
        assertAdmin();
        const added = next.filter((item) => !bag.current.menu.some((row) => row.field === item.field && row.item === item.item));
        await persist({ menu: next });
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
          await saveMenu({ token }, bag.current.connection.spreadsheetId, next);
          await pullLatest(token);
        }
        await noteAdmin("기타 항목 메뉴 추가", added.map((item) => `${item.field} ${item.item}`).join(", "));
      });
    },
    readPhoto: async (fileId: string) => {
      if (bag.current.demo || !fileId) return null;
      try {
        const token = await apiToken(false);
        try {
          return await driveDownload(fetch, token, fileId);
        } catch {
          const sheetId = bag.current.connection?.spreadsheetId;
          if (!sheetId) return null;
          return await loadPhotoPreview({ token }, sheetId, fileId);
        }
      } catch {
        return null;
      }
    },
    saveReportFile: async (blob, filename) => {
      await guard("드라이브에 저장하는 중", async () => {
        assertAdmin();
        if (bag.current.demo) {
          setNotice("체험 모드에서는 드라이브에 저장하지 않습니다. 이 기기에 받기로 PDF를 받을 수 있습니다.");
          return;
        }
        if (!bag.current.connection?.rootFolderId) throw new Error("데이터 폴더가 없습니다.");
        const token = await apiToken(false);
        const saved = await saveReportPdf({ token }, bag.current.connection.rootFolderId, blob, filename);
        setReportFolder(saved.folderName);
        setNotice(`${saved.folderName} 폴더에 보고서를 저장했습니다.`);
      });
    },
    uploadEvidence: async (name, file, done) => {
      return guard("증빙을 올리는 중", async () => {
        assertAdmin();
        if (file.size > 10 * 1024 * 1024) throw new Error("파일이 너무 큽니다(약 10MB까지).");
        const pdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
        const image = file.type.startsWith("image/");
        if (!pdf && !image) throw new Error("PDF 또는 사진 파일만 올릴 수 있습니다.");
        const item = bag.current.legal.find((row) => row.name === name);
        if (!item) throw new Error("일정을 찾을 수 없습니다.");
        const day = done || localDay(new Date().toISOString());
        let evidence = item.evidence;
        if (!bag.current.demo && bag.current.connection?.rootFolderId) {
          const token = await apiToken(false);
          let blob: Blob = file;
          let mime = "application/pdf";
          if (image) {
            blob = (await compressPhoto(file, bag.current.settings?.photoQuality === "선명하게" ? "선명하게" : "기본")).blob;
            mime = "image/jpeg";
          }
          const safe = file.name.replace(/\.[^.]+$/, "").replace(/[\\/]/g, "_").slice(0, 60) || "증빙";
          const uploaded = await uploadEvidenceFile(
            { token },
            bag.current.connection.rootFolderId,
            name,
            blob,
            `${day}_${safe}${pdf ? ".pdf" : ".jpg"}`,
            mime,
          );
          evidence = uploaded.folderUrl;
        } else if (bag.current.demo) {
          evidence = "체험";
        }
        const next = bag.current.legal.map((row) =>
          row.name === name ? { ...row, last: day, next: item.months > 0 ? nextEvidenceDate(day, item.months) : row.next, evidence } : row,
        );
        await persist({ legal: next });
        if (!bag.current.demo && bag.current.connection) {
          const token = await apiToken(false);
          await ensureFresh(token);
          await saveLegal({ token }, bag.current.connection.spreadsheetId, next);
          await pullLatest(token);
        }
        await noteAdmin("기존 관리 기능: uploadEvidence", "");
        const moved = item.months > 0 ? `. 다음 예정일을 ${item.months}개월 뒤로 옮겼습니다.` : ".";
        setNotice(`${name} 증빙을 올렸습니다${moved}${bag.current.demo ? " 체험 모드라 드라이브에는 올리지 않았습니다." : ""}`);
      });
    },
    shareEmails: async (emails) => {
      await guard("초대하는 중", async () => {
        assertAdmin();
        const current = bag.current;
        if (current.demo) {
          setNotice("체험 모드에서는 초대를 보내지 않습니다. 링크만 복사해 볼 수 있습니다.");
          return;
        }
        if (!current.connection) throw new Error("연결된 학교 데이터가 없습니다.");
        const token = await apiToken(false);
        const errors = await shareWithEmails({ token }, current.connection, emails);
        if (errors.length) setError(errors.slice(0, 2).join(" "));
        else setNotice("초대를 보냈습니다. 선생님은 링크를 열고 점검 시트를 한 번만 고르면 됩니다.");
      });
    },
    shareDomain: async () => {
      await guard("학교 계정과 공유하는 중", async () => {
        assertAdmin();
        const email = bag.current.settings?.adminEmail || "";
        const domain = email.split("@")[1] || "";
        if (!domain || domain === "gmail.com" || domain === "googlemail.com") {
          throw new Error("개인 구글 계정은 학교 전체 공유를 쓸 수 없습니다. 구글 계정으로 초대해 주세요.");
        }
        if (bag.current.demo) {
          setNotice(`체험 모드에서는 ${domain}에 실제로 공유하지 않습니다.`);
          return;
        }
        if (!bag.current.connection) throw new Error("연결된 학교 데이터가 없습니다.");
        const token = await apiToken(false);
        try {
          await shareWithDomain({ token }, bag.current.connection, domain);
        } catch (error) {
          throw new Error(explainShareFailure(domain, error).replace(`${domain}: `, ""));
        }
        setNotice(`${domain} 전체와 공유했습니다. 개인 지메일 선생님은 계정으로 따로 초대해 주세요. 선생님은 링크로 들어와 시트를 한 번 고릅니다.`);
      });
    },
    saveFaults: async (drafts: FaultDraft[]) => {
      await guard("관리자에게 전달하는 중", async () => {
        const current = bag.current;
        const name = current.checkerName || "점검자";
        const added: Fault[] = [];
        for (let index = 0; index < drafts.length; index += 1) {
          const draft = drafts[index];
          let beforeId = "";
          let beforeUrl = "";
          if (draft.photo) {
            setBusy("사진을 올리는 중");
            if (current.demo) {
              beforeId = nid("ph");
              beforeUrl = await blobToDataUrl(draft.photo);
            } else if (current.connection) {
              const token = await apiToken(false);
              const owner = isSchoolOwner(current.user?.email || "", current.settings?.adminEmail || "", current.people);
              const folder = await ensureOwnPhotoFolder({ token }, owner ? current.connection.photoFolderId : "");
              const uploaded = await publishInspectionPhoto(token, current, folder, draft.photo, photoName(draft.location, index));
              beforeId = uploaded.id;
              beforeUrl = uploaded.url;
            }
          }
          added.push({
            id: nid("r"),
            at: nowIso(),
            checker: name,
            locType: draft.locType,
            location: draft.location,
            field: draft.field,
            item: draft.item,
            etc: draft.etc,
            memo: draft.memo,
            status: "접수",
            due: draft.due,
            owner: draft.owner,
            ownerEmail: draft.ownerEmail,
            beforeId,
            beforeUrl,
            afterId: "",
            afterUrl: "",
            doneAt: "",
            doneNote: "",
            fixNote: clipFixNote(draft.fixNote || ""),
            locId: draft.locId,
            urgent: draft.urgent,
            method: draft.method,
            test: Boolean(current.settings?.testMode),
          });
        }
        const note = clipFixNote(drafts[0]?.fixNote || "");
        const ym = added[0] ? monthKey(added[0].at) : "";
        const testing = Boolean(current.settings?.testMode);
        const locIds = [...new Set(drafts.map((draft) => draft.locId).filter(Boolean))];
        const prior = locIds.reduce((rows, locId) => spreadFixNote(rows, locId, ym, note, "fill", testing), current.records);
        const next = [...prior, ...added];
        const changed = next.filter((row) => !current.records.some((old) => old.id === row.id && old.fixNote === row.fixNote && old.status === row.status));
        await persist({ records: next });
        if (!current.demo && current.connection && changed.length) {
          const token = await apiToken(false);
          await saveRecords({ token }, current.connection.spreadsheetId, changed);
          await pullLatest(token);
        }
        setNotice(added.some((row) => row.urgent) ? "긴급 내용을 관리자에게 전달했어요. 관리자 화면에 바로 보여요." : "관리자에게 전달했어요.");
      });
    },
    updateFault: async (id, patch) => {
      await guard(patch.status === "완료" ? "조치 완료 저장 중…" : "저장 중…", async () => {
        const current = bag.current;
        let afterId = "";
        let afterUrl = "";
        if (patch.after) {
          setBusy("사진을 올리는 중");
          if (current.demo) {
            afterId = nid("ph");
            afterUrl = await blobToDataUrl(patch.after);
          } else if (current.connection) {
            const token = await apiToken(false);
            const owner = isSchoolOwner(current.user?.email || "", current.settings?.adminEmail || "", current.people);
            const folder = await ensureOwnPhotoFolder({ token }, owner ? current.connection.photoFolderId : "");
            const row = current.records.find((item) => item.id === id);
            const uploaded = await publishInspectionPhoto(token, current, folder, patch.after, photoName(row?.location || "조치", 0));
            afterId = uploaded.id;
            afterUrl = uploaded.url;
          }
        }
        const target = current.records.find((row) => row.id === id);
        if (!target) return;
        const note = patch.fixNote !== undefined ? clipFixNote(patch.fixNote) : undefined;
        const base = note !== undefined ? spreadFixNote(current.records, target.locId, monthKey(target.at), note, "replace", target.test) : current.records;
        const next = base.map((row) => {
          if (row.id !== id) return row;
          return {
            ...row,
            status: patch.status,
            doneNote: patch.note || row.doneNote,
            fixNote: note !== undefined ? note : row.fixNote,
            plan: patch.plan !== undefined ? patch.plan : row.plan,
            doneAt: patch.status === "완료" ? nowIso() : row.doneAt,
            afterId: afterId || row.afterId,
            afterUrl: afterUrl || row.afterUrl,
          };
        });
        const changed = next.filter((row, index) => row.fixNote !== current.records[index]?.fixNote || row.plan !== current.records[index]?.plan || row.id === id);
        await persist({ records: next });
        if (!current.demo && current.connection && changed.length) {
          const token = await apiToken(false);
          if (adminMode) await ensureFresh(token);
          await saveRecords({ token }, current.connection.spreadsheetId, changed);
          await pullLatest(token);
        }
        const entry = faultStatusLog({
          demo: current.demo,
          previous: target.status,
          next: patch.status,
          note: patch.note,
          checkerName: current.checkerName,
          userName: current.checkerName || "",
          email: current.user?.email || "",
        });
        if (entry) await noteAdmin(entry.action, entry.detail, entry.who);
        setNotice(patch.status === "완료" ? "완료로 저장했어요. 수고하셨어요." : "처리 중으로 바꿨어요.");
      });
    },
    setFaultMethod: async (id, method) => {
      await guard("처리 방법을 저장하는 중", async () => {
        const current = bag.current;
        const next = current.records.map((row) => (row.id === id ? { ...row, method } : row));
        await persist({ records: next });
        if (!current.demo && current.connection) {
          const changed = next.filter((row) => row.id === id);
          const token = await apiToken(false);
          if (adminMode) await ensureFresh(token);
          await saveRecords({ token }, current.connection.spreadsheetId, changed);
          await pullLatest(token);
        }
      });
    },
    saveFixNote: async (id, fixNote, plan) => {
      await guard("저장 중…", async () => {
        const current = bag.current;
        const note = clipFixNote(fixNote);
        const target = current.records.find((row) => row.id === id);
        if (!target) return;
        const next = spreadFixNote(current.records, target.locId, monthKey(target.at), note, "replace", target.test).map((row) => (row.id === id ? { ...row, fixNote: note, ...(plan !== undefined ? { plan } : {}) } : row));
        const changed = next.filter((row, index) => row.fixNote !== current.records[index]?.fixNote || row.plan !== current.records[index]?.plan);
        await persist({ records: next });
        if (!current.demo && current.connection && changed.length) {
          const token = await apiToken(false);
          if (adminMode) await ensureFresh(token);
          await saveRecords({ token }, current.connection.spreadsheetId, changed);
          await pullLatest(token);
        }
        setNotice("조치·수정 내용을 저장했어요.");
      });
    },
    saveChecklist: async (input) => {
      let saved: CheckAnswer[] | null = null;
      await guard(input.submit ? "점검을 저장하는 중" : "임시 저장 중", async () => {
        const current = bag.current;
        const loc = current.locations.find((item) => item.id === input.locId);
        if (!loc) throw new Error("장소를 찾지 못했습니다.");
        const name = current.checkerName || "점검자";
        const testing = Boolean(current.settings?.testMode);
        const slotRows = current.checklists.filter((row) => row.locId === input.locId && row.ym === input.ym && Boolean(row.test) === testing);
        const prev = slotRows[0];
        const knownIds = slotRows.map((row) => row.id);
        if (!keepSubmittedDraft(prev, input.submit) && !current.demo && current.connection) {
          const token = await apiToken(false);
          try {
            await assertChecklistCurrent({ token }, current.connection.spreadsheetId, { locId: input.locId, ym: input.ym, test: testing }, prev ?? null, knownIds);
          } catch (error) {
            if (error instanceof ChecklistConflictError) await pullLatest(token);
            throw error;
          }
        }
        const answers = [];
        for (const row of input.answers) {
          const photos = [...row.photos];
          for (let index = 0; index < (row.files?.length || 0); index += 1) {
            const file = row.files?.[index];
            if (!file) continue;
            setBusy("사진을 올리는 중");
            if (current.demo) {
              photos.push({ id: nid("ph"), url: await blobToDataUrl(file) });
            } else if (current.connection) {
              const token = await apiToken(false);
              const owner = isSchoolOwner(current.user?.email || "", current.settings?.adminEmail || "", current.people);
              const folder = await ensureOwnPhotoFolder({ token }, owner ? current.connection.photoFolderId : "");
              const uploaded = await publishInspectionPhoto(token, current, folder, file, photoName(`${loc.place}-${row.itemId}`, index));
              photos.push({ id: uploaded.id, url: uploaded.url });
            }
          }
          answers.push({ itemId: row.itemId, mark: row.mark, memo: row.memo.slice(0, 80), spot: (row.spot || "").slice(0, 40), photos });
        }
        if (keepSubmittedDraft(prev, input.submit)) {
          setNotice("임시 저장했어요. 이미 낸 점검은 그대로 두고, 다시 제출하면 바뀝니다.");
          saved = answers;
          return;
        }
        const nextCheck: Checklist = {
          id: prev?.id || nid("c"),
          locId: input.locId,
          ym: input.ym,
          checker: name,
          answers,
          fixNote: clipFixNote(input.fixNote),
          submittedAt: input.submit ? nowIso() : "",
          status: input.submit ? "제출" : "임시",
          test: testing,
        };
        let records = current.records;
        if (input.submit) {
          const plan = planChecklistFaults({
            existing: records,
            loc,
            locationText: locText(loc),
            ym: input.ym,
            checker: name,
            fixNote: nextCheck.fixNote,
            answers,
            previous: prev?.status === "제출" ? prev.answers : [],
            now: nowIso(),
            test: testing,
            people: current.people,
          });
          const created: Fault[] = plan.create.map((row) => ({ ...row, id: nid("r") }));
          records = records.map((row) => {
            const hit = plan.updates.find((item) => item.id === row.id);
            if (!hit) return row;
            return {
              ...row,
              ...(hit.status ? { status: hit.status } : {}),
              ...(hit.memo !== undefined ? { memo: hit.memo } : {}),
              ...(hit.beforeId !== undefined ? { beforeId: hit.beforeId, beforeUrl: hit.beforeUrl || "" } : {}),
            };
          });
          records = [...records, ...created];
          const monthRows = records.filter((row) => row.locId === loc.id && row.test === testing && sameChecklistMonth(row.at, input.ym));
          if (!answers.some((row) => row.mark === "X") && !monthRows.length) {
            records = [...records, {
              id: nid("r"),
              at: nowIso(),
              checker: name,
              locType: loc.type,
              location: locText(loc),
              field: "전체",
              item: "이상 없음",
              etc: "",
              memo: "",
              status: "양호",
              due: "",
              owner: loc.owner,
              ownerEmail: loc.ownerEmail,
              beforeId: "",
              beforeUrl: "",
              afterId: "",
              afterUrl: "",
              doneAt: "",
              doneNote: "",
              fixNote: nextCheck.fixNote,
              locId: loc.id,
              urgent: false,
              method: "",
              test: testing,
            }];
          }
          records = spreadFixNote(records, loc.id, input.ym, nextCheck.fixNote, "fill", testing);
        }
        const changedRecords = records.filter((row) => {
          const old = current.records.find((item) => item.id === row.id);
          return !old || old.status !== row.status || old.fixNote !== row.fixNote || old.memo !== row.memo || old.beforeId !== row.beforeId || old.beforeUrl !== row.beforeUrl;
        });
        let storedCheck = nextCheck;
        if (!current.demo && current.connection) {
          const token = await apiToken(false);
          try {
            storedCheck = await saveChecklistEntry({ token }, current.connection.spreadsheetId, nextCheck, prev ?? null, knownIds);
          } catch (error) {
            if (error instanceof ChecklistConflictError) await pullLatest(token);
            throw error;
          }
          if (changedRecords.length) {
            try {
              await saveRecords({ token }, current.connection.spreadsheetId, changedRecords);
            } catch (error) {
              await pullLatest(token).catch(() => undefined);
              throw error;
            }
          }
        }
        const storedLists = [...current.checklists.filter((row) => row.id !== storedCheck.id), storedCheck];
        await persist({ checklists: storedLists, records });
        if (!current.demo && current.connection) {
          const token = await apiToken(false);
          await pullLatest(token);
        }
        setNotice(input.submit ? "점검을 제출했어요." : "임시 저장했어요. 이어서 할 수 있어요.");
        saved = answers;
      });
      return saved;
    },
    trashOld: async () => {
      const years = bag.current.settings?.cleanupYears ?? 0;
      if (!years) throw new Error("사진 정리가 꺼져 있습니다.");
      let text = "";
      const cleaned = await guard("사진을 휴지통으로 옮기는 중", async () => {
        assertAdmin();
        if (bag.current.demo) {
          const cutoff = new Date();
          cutoff.setFullYear(cutoff.getFullYear() - years);
          let count = 0;
          const next = bag.current.records.map((record) => {
            if (new Date(record.at).getTime() >= cutoff.getTime()) return record;
            if (record.beforeId) count += 1;
            if (record.afterId) count += 1;
            return { ...record, beforeId: "", beforeUrl: "", afterId: "", afterUrl: "" };
          });
          await persist({ records: next });
          text = `체험 데이터에서 사진 ${count}장을 정리했습니다.`;
          return;
        }
        if (!bag.current.connection) throw new Error("연결된 학교 데이터가 없습니다.");
        const token = await apiToken(false);
        await ensureFresh(token);
        const result = await trashOldPhotos({ token }, bag.current.connection.spreadsheetId, years);
        const snapshot = await loadSchool({ token }, bag.current.connection.spreadsheetId);
        await persist({ records: snapshot.records });
        text = `휴지통으로 ${result.trashed}장을 옮겼습니다.`;
        if (result.failed) text += ` ${result.failed}장은 올린 선생님 계정에서만 지울 수 있습니다.`;
      });
      if (!cleaned) throw new Error("사진을 정리하지 못했습니다.");
      setNotice(text);
      return text;
    },
    install: async () => {
      await installEvent?.prompt();
      setInstallEvent(null);
    },
    refresh: async () => {
      const current = bag.current;
      if (current.demo) {
        setNotice("체험 화면을 다시 그렸습니다.");
        return;
      }
      if (!current.connection || !current.user) return;
      await guard("기록을 불러오는 중", async () => {
        await openSnapshot(current.connection as Connection, current.user as User, false);
        setNotice("최신 기록을 불러왔습니다.");
      });
    },
    updateReady,
    applyUpdate: async () => {
      reloadOnControl.current = true;
      const reg = "serviceWorker" in navigator ? await navigator.serviceWorker.getRegistration(withBase("/")).catch(() => undefined) : undefined;
      const worker = waitingWorker.current || reg?.waiting || null;
      if (worker) worker.postMessage({ type: "SKIP_WAITING" });
      window.setTimeout(() => window.location.reload(), worker ? 1200 : 0);
    },
  };

  return model;
}

