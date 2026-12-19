"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from "react";
import { APP_NAME, DEVELOPER_NAME, shortVersion } from "@/lib/appInfo";
import { addDays, clampCount, CYCLES, formatWhen, hashPin, handoverUrl, inviteUrl, localDay, locText, monthKey, nid, periodOf, phoneTail, placeCycle, placeDialogTitle, placeUrl, todayStamp, validEmail, yearBounds, yearLabel, type CycleState } from "@/lib/format";
import { monthSnapshot, reminderText } from "@/lib/month-result";
import { basePath } from "@/lib/base-path";
import { createLatestSchedule, legalDateDraft, legalDateVerdict } from "@/lib/legal-date";
import { blobToDataUrl, buildGian, buildMonthResult, findingPhotoId, gianHtml, placeFixNote, sheetPreviewHtml, suggestPlan, summaryHtml } from "@/lib/result-report";
import { embedReportFonts, htmlToPdf } from "@/lib/pdf";
import { buildReport, recentMonths } from "@/lib/report";
import { applyPlaceDiff, diffPlaces, parseCsv, parsePlaceRows, PLACE_TEMPLATE } from "@/lib/places-import";
import { compressPhoto } from "@/lib/photo";
import { blankLocation } from "@/lib/school-data";
import { canAttachLoginEmail, personEmails, personHasEmail } from "@/lib/accounts";
import { ADMIN_LINK_NOTICE, nameGateVisible, rosterChipLabel, rosterRowAt, unlinkedProofReady } from "@/lib/name-pick";
import { isSchoolOwner } from "@/lib/access";
import { FIELDS, type Fault, type Location, type Person } from "@/lib/types";
import { DeveloperCredit, LegalLinks, QrImage } from "./bits";
import { askConfirm } from "./confirm";
import { DocPreview } from "./doc-preview";
import { AlertTriangle, BarChart3, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Clock, FolderOpen, Home as HomeIcon, Inbox, Lock, LogOut, MapPin, MessageSquare, RefreshCw, Settings, Shield, Star, Trees, User, Wrench } from "lucide-react";
import { FieldMark } from "./field-mark";
import { methodOpen, methodView, methodWrite, personName } from "@/lib/format";
import { AdminReports } from "./reports";
import { qualityOf, useApp, type Tab } from "./context";
import { guideGroupsFor, PLACE_GUIDE_OPTIONS, isPlaceGuideId, suggestGuideArea } from "@/data/inspectionGuide";
import { skipIds } from "@/lib/checklist";
import { assignedPlaceIds, bannedPlaceNames, checklistMark, dutyGroups, faultsForStatusView, methodChipCounts, sortFaultQueue, type FaultStatusView } from "@/lib/duty";
import { fieldChartCounts } from "@/lib/fault-field";
import { ChecklistBoard } from "./checklist-board";
import { StoredPhoto } from "./stored-photo";
import { GuideSheet } from "./guide-sheet";
import { ManualSheet } from "./manual-sheet";
import { Report, bootWizard, emptyWizard, type Wizard } from "./report-wizard";
import { alignHistory, bindScreenHistory, bootScreenHistory, commitScreen, goBack, historyTop, isApplyingHistory, subscribeScreen, type AppScreen } from "@/lib/screen-history";
import { Button, Field, Input, Modal, TextArea } from "./ui";

type OpenFilter = "all" | "mine" | "over" | "new" | "rep" | "urg";

function AdminHint({ onOpen }: { onOpen: () => void }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem("safety.adminHint") !== "0";
    } catch {
      return true;
    }
  });
  if (!open) return null;
  return (
    <div className="card hint">
      <p>관리자 화면 열기</p>
      <button className="mini" type="button" onClick={onOpen}>열기</button>
      <button className="mini" type="button" onClick={() => { try { localStorage.setItem("safety.adminHint", "0"); } catch { /* 이 기기에 기억하지 못해도 이번 화면에서는 닫혀요. */ } setOpen(false); }}>닫기</button>
    </div>
  );
}

export function Facility() {
  const app = useApp();
  const [ask, setAsk] = useState<{ title: string; msg: string; ok: string; run: () => void } | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [locEdit, setLocEdit] = useState<Location | null>(null);
  const [locAdding, setLocAdding] = useState(false);
  const [adm, setAdm] = useState<"dash" | "places" | "set">("dash");
  const [filter, setFilter] = useState<OpenFilter>(app.adminMode ? "all" : "mine");
  const [method, setMethod] = useState("");
  const [compressing, setCompressing] = useState(false);
  const [wizard, setWizard] = useState<Wizard>(() => bootWizard(app.reportBoot, app.locations));
  const [recent, setRecent] = useState<string[]>([]);
  const [manualOpen, setManualOpen] = useState(false);
  const [guideBrowse, setGuideBrowse] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [viewAs, setViewAs] = useState("");
  const [statMonth, setStatMonth] = useState(monthKey(new Date()));
  const openScroll = useRef(false);
  const historyReady = useRef(false);
  const locHold = useRef<{ loc: Location; adding: boolean } | null>(null);
  const askHold = useRef(ask);
  if (locEdit) locHold.current = { loc: locEdit, adding: locAdding };
  if (ask) askHold.current = ask;
  const screenNow = (): AppScreen => ({
    tab: app.tab,
    adm,
    mode: wizard.mode,
    step: app.tab === "report" ? wizard.step : 0,
    done: app.tab === "report" && wizard.done,
    openId: "",
    hintId: "",
    fold: "",
    formGuide: false,
    guide: guideBrowse,
    manual: manualOpen,
    name: nameOpen,
    pin: pinOpen,
    qr: qrOpen,
    loc: Boolean(locEdit),
    ask: Boolean(ask),
    confirm: false,
  });
  if (!historyReady.current) {
    historyReady.current = true;
    bootScreenHistory(screenNow());
  }
  useEffect(() => bindScreenHistory(), []);
  useEffect(() => subscribeScreen((screen) => {
    if (screen.tab !== app.tab) app.setTab(screen.tab as Tab);
    if (screen.adm === "dash" || screen.adm === "places" || screen.adm === "set") setAdm(screen.adm);
    if (screen.guide !== guideBrowse) setGuideBrowse(screen.guide);
    if (screen.manual !== manualOpen) setManualOpen(screen.manual);
    if (screen.name !== nameOpen) setNameOpen(screen.name);
    if (screen.pin !== pinOpen) setPinOpen(screen.pin);
    if (screen.qr !== qrOpen) setQrOpen(screen.qr);
    if (screen.ask) {
      if (askHold.current) setAsk(askHold.current);
      else alignHistory({ ask: false });
    } else if (ask) setAsk(null);
    if (screen.loc) {
      const held = locHold.current;
      if (held) {
        setLocEdit(held.loc);
        setLocAdding(held.adding);
      } else alignHistory({ loc: false });
    } else if (locEdit) {
      setLocEdit(null);
      setLocAdding(false);
    }
    if (screen.tab === "report") {
      setWizard((current) => current.step === screen.step && current.mode === screen.mode && current.done === screen.done
        ? current
        : { ...current, step: screen.step || 1, mode: screen.mode === "check" ? "check" : "fault", done: screen.done });
    }
  }), [app, adm, ask, guideBrowse, locEdit, manualOpen, nameOpen, pinOpen, qrOpen, wizard.done, wizard.mode, wizard.step]);
  useEffect(() => {
    commitScreen({
      tab: app.tab,
      adm,
      mode: wizard.mode,
      step: app.tab === "report" ? wizard.step : 0,
      done: app.tab === "report" && wizard.done,
      guide: guideBrowse,
      manual: manualOpen,
      name: nameOpen,
      pin: pinOpen,
      qr: qrOpen,
      loc: Boolean(locEdit),
      ask: Boolean(ask),
    });
  }, [adm, app.tab, ask, guideBrowse, locEdit, manualOpen, nameOpen, pinOpen, qrOpen, wizard.done, wizard.mode, wizard.step]);
  useEffect(() => {
    setFilter(app.adminMode ? "all" : "mine");
  }, [app.adminMode]);
  useEffect(() => {
    if (!openScroll.current || app.tab !== "open") return;
    openScroll.current = false;
    requestAnimationFrame(() => document.getElementById("open-methods")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [app.tab]);

  if (!app.settings || !app.user) return null;
  const settings = app.settings;
  const mineIds = myLocationIds(app.locations, app.people, app.checkerName);
  const open = app.records.filter((r) => (r.status === "접수" || r.status === "수리중") && !r.test);
  const hour = new Date().getHours();
  const hi = hour < 11 ? "좋은 아침이에요" : hour < 17 ? "안녕하세요" : "오늘도 수고 많으셨어요";
  const owner = isSchoolOwner(app.user.email, settings.adminEmail, app.people);

  const confirm = (title: string, msg: string, ok: string, run: () => void) => setAsk({ title, msg, ok, run });
  const pickedLoc = (id: string) => {
    const loc = app.locations.find((item) => item.id === id);
    if (!loc) return null;
    return { id: loc.id, type: loc.type, text: locText(loc), field: loc.type === "교외" ? "교외시설" : "" };
  };
  const openChecklist = (id: string) => {
    const loc = pickedLoc(id);
    if (!loc) return;
    setWizard({ ...emptyWizard(), mode: "check", step: 2, loc, field: loc.field });
    app.setTab("report");
  };
  const openReport = (id: string) => {
    const loc = pickedLoc(id);
    if (!loc) return;
    setWizard({ ...emptyWizard(), mode: "fault", step: 2, loc, field: loc.field });
    app.setTab("report");
  };

  const yl = yearLabel(settings.yearMode);
  const mineOpen = open.filter((row) => row.owner === app.checkerName || row.ownerEmail === app.user?.email).length;
  const head = headerCopy(app.tab, settings.schoolName, yl, wizard, open.length, mineOpen, statMonth);
  return (
    <div className="app">
      <div className="stage">
      <header className={`hd${app.tab === "home" ? " home" : ""}`}>
        <div className="hd-in">
          {app.tab === "home" ? (
            <>
              <div className="hd-top">
                <div className="hd-tt">
                  <small><span className="yr">{yl}</span> 시설 안전점검</small>
                  <b className={settings.schoolName.length > 7 ? "long" : ""}><Shield size={22} strokeWidth={2} aria-hidden /><span>{settings.schoolName} 안전점검</span></b>
                </div>
                <div className="hd-tools">
                  <ModeBadge admin={app.adminMode} />
                  {app.adminMode ? <button className="hd-act" type="button" aria-label="QR·링크" onClick={() => setQrOpen(true)}>QR</button> : null}
                  <button className={`hd-act word${app.adminMode ? " leave" : ""}`} type="button" aria-label={app.adminMode ? "나가기" : "관리자"} onClick={() => (app.adminMode ? app.leaveAdmin() : setPinOpen(true))}>
                    {app.adminMode ? <><LogOut size={18} aria-hidden /> 나가기</> : <><Lock size={18} aria-hidden /> 관리자</>}
                  </button>
                </div>
              </div>
              <div className="hello">
                {!app.adminMode && app.checkerName && mineIds.length ? (
                  `${app.checkerName} 선생님 · 담당 장소 ${mineIds.length}곳`
                ) : (
                  <>
                    {hi}
                    <small>{safetyTitle(settings.checkDay)}</small>
                  </>
                )}
              </div>
              <div className="sumchips">
                <span className={`sumchip${open.some((row) => row.due && row.due < localDay(new Date().toISOString())) ? " warn" : ""}`}>미조치 <b>{open.length}</b></span>
                <span className={`sumchip${lateCount(app.locations, app.records, settings.checkDay, mineIds, app.adminMode, app.checklists) ? " warn" : ""}`}><Clock size={18} strokeWidth={2} aria-hidden /> 점검 지연 <b>{lateCount(app.locations, app.records, settings.checkDay, mineIds, app.adminMode, app.checklists)}</b></span>
                <span className="sumchip"><Check size={18} strokeWidth={2} aria-hidden /> 이번 주기 점검률 <b>{pct(app.locations, app.records, settings.checkDay, mineIds, app.adminMode, app.checklists)}%</b></span>
              </div>
            </>
          ) : (
            <>
              <div className="hd-top">
                <button className="hd-back" type="button" aria-label="뒤로" onClick={() => {
                  if (!goBack((screen) => screen.tab === app.tab)) {
                    if (app.tab === "report" && wizard.step > 1 && !wizard.done) setWizard({ ...wizard, step: wizard.step - 1 });
                    else app.setTab("home");
                  }
                }}>←</button>
                <div className="hd-tt">
                  <small>{head.small}</small>
                  <b>{head.title}</b>
                </div>
                <div className="hd-tools">
                  <ModeBadge admin={app.adminMode} />
                  {app.adminMode ? <button className="hd-act" type="button" aria-label="QR·링크" onClick={() => setQrOpen(true)}>QR</button> : null}
                  {app.tab === "admin" && app.adminMode ? (
                    <>
                      <button className="hd-act icon" type="button" aria-label="사용설명서" onClick={() => setManualOpen(true)}><BookOpen size={18} strokeWidth={2} aria-hidden /></button>
                      <button className="hd-act icon" type="button" aria-label="점검 안내" onClick={() => setGuideBrowse(true)}><ClipboardList size={18} strokeWidth={2} aria-hidden /></button>
                    </>
                  ) : null}
                  {app.adminMode ? (
                    <button className="hd-act word leave" type="button" aria-label="나가기" onClick={() => app.leaveAdmin()}><LogOut size={18} aria-hidden /> 나가기</button>
                  ) : (
                    <button className="hd-act word" type="button" aria-label="관리자" onClick={() => setPinOpen(true)}><Lock size={18} aria-hidden /> 관리자</button>
                  )}
                </div>
              </div>
              {app.tab === "report" && !wizard.done ? (
                <div className="steps">
                  {(wizard.mode === "fault" ? ["장소", "항목", "사진"] : ["장소", "항목"]).map((label, index) => (
                    <div key={label} className={wizard.step === index + 1 ? "on" : wizard.step > index + 1 ? "done" : ""}><i /><span>{index + 1}. {label}</span></div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </header>

      <main className="wrap">
      {app.busy ? <p className="px-4 pt-3 text-sm text-primary">{app.busy}</p> : null}
      {compressing ? <p className="px-4 pt-2 text-sm text-primary">사진 줄이는 중</p> : null}
      {app.error ? (
        <p className="mx-4 mt-3 rounded-xl bg-[var(--red-bg)] px-3 py-2 text-sm text-[var(--red-tx)]" role="alert">
          {app.error}
          <button className="ml-2 underline" onClick={app.clearError}>닫기</button>
        </p>
      ) : null}
        {nameGateVisible(app.needsRealName, app.checkerName) ? (
          <section className="card">
            <h2 className="text-lg font-semibold">{app.people.some((person) => personHasEmail(person, app.user?.email || "")) ? "실명을 적어 주세요" : "이름을 확인해 주세요"}</h2>
            <p className="note">{app.people.some((person) => personHasEmail(person, app.user?.email || ""))
              ? `구글 계정 이름${app.googleName ? ` (${app.googleName})` : ""}은 학교 기록에 쓰지 않습니다. 담당자 명단의 실명이나, 직접 적은 실명을 씁니다.`
              : "명단에 있는 선생님이면 이름을 고르고 연락처 뒤 4자리나 PIN으로 확인해 주세요. 명단에 없으면 실명을 적어 주세요. 구글 계정 이름은 학교 기록에 쓰지 않습니다."}</p>
            <Button className="mt-3" onClick={() => setNameOpen(true)}>{app.people.some((person) => personHasEmail(person, app.user?.email || "")) ? "실명 적기" : "이름 확인하기"}</Button>
          </section>
        ) : !app.checkerName && !app.adminMode ? (
          <NameGate onPick={() => setNameOpen(true)} />
        ) : app.tab === "home" ? (
          <>
          {owner && !app.adminMode ? <AdminHint onOpen={() => setPinOpen(true)} /> : null}
          <Home
            viewAs={viewAs}
            onEndView={() => {
              setViewAs("");
              setPinOpen(true);
            }}
            onCheck={() => app.setTab("check")}
            onReport={() => {
              setWizard({ ...emptyWizard(), mode: "fault" });
              app.setTab("report");
            }}
            onMine={() => {
              setFilter("mine");
              app.setTab("open");
            }}
            onSwitch={() => setNameOpen(true)}
            onOk={(id) => openChecklist(id)}
            onBad={(id) => openReport(id)}
            onQr={() => setQrOpen(true)}
            onManual={() => setManualOpen(true)}
            onGuide={() => setGuideBrowse(true)}
          />
          </>
        ) : null}
        {app.tab === "home" ? <DeveloperCredit /> : null}

        {app.checkerName && app.tab === "check" ? (
          <CheckList
            onPick={() => setNameOpen(true)}
            onOk={(id) => openChecklist(id)}
            onBad={(id) => openReport(id)}
          />
        ) : null}

        {app.tab === "report" ? (
          <Report
            wizard={wizard}
            setWizard={setWizard}
            recent={recent}
            remember={(id) => setRecent((prev) => [id, ...prev.filter((item) => item !== id)].slice(0, 4))}
            compressing={compressing}
            setCompressing={setCompressing}
            onHome={() => app.setTab("home")}
          />
        ) : null}

        {app.tab === "open" ? (
          <OpenList filter={filter} setFilter={setFilter} method={method} setMethod={setMethod} compressing={compressing} setCompressing={setCompressing} />
        ) : null}

        {app.tab === "dash" && app.adminMode ? <Dash ym={statMonth} onYm={setStatMonth} /> : null}

        {app.tab === "admin" && !app.adminMode ? (
          <section className="rounded-2xl bg-card p-6 text-center shadow-sm">
            <p className="mt-2 font-semibold">관리자 모드에서만 볼 수 있어요</p>
            <p className="mt-1 text-sm text-muted-foreground">관리자 버튼으로 들어올 수 있어요.</p>
            <Button className="mt-4" onClick={() => setPinOpen(true)}>관리자 모드로</Button>
          </section>
        ) : null}

        {app.tab === "admin" && app.adminMode ? (
          <Admin
            adm={adm}
            setAdm={setAdm}
            onEdit={(loc) => { setLocAdding(false); setLocEdit(loc); }}
            onAdd={() => { setLocAdding(true); setLocEdit(blankLocation({ place: "" })); }}
            onOpenUndecided={() => {
              setFilter("all");
              setMethod("open");
              openScroll.current = true;
              app.setTab("open");
            }}
            onViewAs={(name) => {
              app.setChecker(name);
              setViewAs(name);
              app.leaveAdmin();
            }}
            onManual={() => setManualOpen(true)}
            onGuide={() => setGuideBrowse(true)}
          />
        ) : null}
      </main>
      </div>

      <nav className="nav" aria-label="메뉴">
        <div className="nav-in">
          {(
            [
              ["home", "home", "홈"],
              ["report", "report", "고장 알리기"],
              ["open", "open", "처리현황"],
              ["dash", "dash", "통계"],
              ["admin", "admin", "관리"],
            ] as const
          ).filter(([id]) => app.adminMode || (id !== "dash" && id !== "admin")).map(([id, icon, label]) => (
            <button
              key={id}
              type="button"
              className={app.tab === id ? "on" : ""}
              onClick={() => {
                if (id === "report") setWizard({ ...emptyWizard(), mode: "fault" });
                app.setTab(id);
              }}
            >
              <i>{navIcon(icon)}</i>
              {label}
              {id === "open" && !app.adminMode && open.length ? <span className="cnt">{open.some((row) => row.due && row.due < localDay(new Date().toISOString())) ? open.filter((row) => row.due && row.due < localDay(new Date().toISOString())).length : open.length}</span> : null}
            </button>
          ))}
        </div>
      </nav>

      <Modal open={Boolean(ask)} title={ask?.title || ""} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.ask)) setAsk(null); }}>
        <p className="whitespace-pre-wrap">{ask?.msg}</p>
        <div className="btns">
          <button className="btn ghost" type="button" onClick={() => { if (!goBack((screen) => screen.ask)) setAsk(null); }}>취소</button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              const run = ask?.run;
              if (!goBack((screen) => screen.ask)) setAsk(null);
              run?.();
            }}
          >
            {ask?.ok || "확인"}
          </button>
        </div>
      </Modal>

      <ManualSheet open={manualOpen} admin={app.adminMode} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.manual)) setManualOpen(false); }} />
      <GuideSheet open={guideBrowse} browse title="점검 안내" onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.guide)) setGuideBrowse(false); }} />
      <Modal open={qrOpen} title="선생님 초대 QR" onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.qr)) setQrOpen(false); }}>
        {app.connection ? (
          <div className="space-y-2 text-sm">
            <QrImage text={inviteUrl(app.connection)} label="초대 QR" />
            <Button className="w-full" variant="outline" onClick={() => void navigator.clipboard.writeText(inviteUrl(app.connection!))}>초대 링크 복사</Button>
            <Button className="w-full" variant="outline" onClick={() => void navigator.clipboard.writeText(`${settings.schoolName} 안전점검\n${inviteUrl(app.connection!)}`)}>안내문 복사</Button>
          </div>
        ) : (
          <p>연결된 학교 데이터가 없어요.</p>
        )}
      </Modal>
      <Modal open={pinOpen} title={app.adminMode ? "관리자 모드" : "관리자 모드로 전환"} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.pin)) setPinOpen(false); }}>
        <PinBox
          owner={owner}
          onClose={() => { if (!goBack((screen) => screen.pin)) setPinOpen(false); }}
        />
      </Modal>
      <Modal open={nameOpen} title="이름 고르기" onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.name)) setNameOpen(false); }}>
        <NamePick onDone={() => { if (!goBack((screen) => screen.name)) setNameOpen(false); }} />
      </Modal>
      <Modal open={Boolean(locEdit)} title={placeDialogTitle(locAdding)} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.loc)) { setLocEdit(null); setLocAdding(false); } }}>
        {locEdit ? <LocForm initial={locEdit} adding={locAdding} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.loc)) { setLocEdit(null); setLocAdding(false); } }} /> : null}
      </Modal>
    </div>
  );
}

function ModeBadge({ admin }: { admin: boolean }) {
  return (
    <span className={`modebadge ${admin ? "admin" : "inspector"}`} role="status">
      <i className="mode-dot" aria-hidden />
      {admin ? <Shield size={14} strokeWidth={2.2} aria-hidden /> : null}
      {admin ? "관리자 모드" : "점검 담당자 모드"}
    </span>
  );
}

function navIcon(id: string) {
  const props = { size: 22, strokeWidth: 2, "aria-hidden": true as const };
  if (id === "home") return <HomeIcon {...props} />;
  if (id === "report") return <AlertTriangle {...props} />;
  if (id === "open") return <Wrench {...props} />;
  if (id === "dash") return <BarChart3 {...props} />;
  return <Settings {...props} />;
}

function headerCopy(tab: Tab, school: string, year: string, wizard: Wizard, openCount: number, mineOpen: number, statMonth: string) {
  const [statYear, statMon] = statMonth.split("-");
  if (tab === "report" && wizard.mode === "fault") {
    const title = wizard.done ? "관리자에게 전달했어요" : wizard.step === 1 ? "어디가 고장났나요?" : wizard.step === 2 ? "무엇이 고장났나요?" : "사진과 메모";
    return { small: wizard.done ? "전달 완료" : "고장 알리기", title };
  }
  if (tab === "report") return { small: wizard.done ? "점검 완료" : "이번 달 점검", title: wizard.done ? "제출했어요" : wizard.step === 1 ? "어디를 점검하나요?" : "항목을 점검해 주세요" };
  if (tab === "check") return { small: `${school} · ${year}`, title: "내 점검 목록" };
  if (tab === "open") return { small: `미조치 ${openCount}건 · 내 담당 ${mineOpen}건`, title: "처리 현황" };
  if (tab === "dash") return { small: `${school} 안전점검`, title: `${statYear}년 ${Number(statMon)}월 통계` };
  return { small: `${school} · ${year}`, title: "관리" };
}

function safetyTitle(checkDay: number) {
  const now = new Date();
  const month = now.getMonth() + 1;
  const day = Math.min(28, Math.max(1, checkDay || 4));
  const official = new Date(now.getFullYear(), month - 1, day);
  const shifted = new Date(official);
  while ((shifted.getDay() || 7) >= 6) shifted.setDate(shifted.getDate() + 1);
  if (shifted.getTime() !== official.getTime()) {
    return `${month}월 안전점검의 날 (${shifted.getMonth() + 1}/${shifted.getDate()}, 주말이라 미룸)`;
  }
  return `${month}월 안전점검의 날 (${month}/${day})`;
}

function myLocationIds(locations: Location[], people: Person[], name: string) {
  const person = people.find((item) => item.name === name) || { name, email: "", fields: "" };
  return assignedPlaceIds(locations, person);
}

function isBanned(records: Fault[], loc: Location) {
  const name = locText(loc);
  return records.some((fault) => {
    if (!fault.urgent || fault.test) return false;
    if (fault.status !== "접수" && fault.status !== "수리중") return false;
    return fault.locId === loc.id || fault.location === name || (loc.place && fault.location.endsWith(loc.place));
  });
}

function lateCount(locations: Location[], records: Fault[], checkDay: number, mine: string[], admin: boolean, checklists: Parameters<typeof placeCycle>[4]) {
  const scope = locations.filter((loc) => loc.active && (admin || mine.includes(loc.id)));
  return scope.filter((loc) => placeCycle(loc, records, checkDay, new Date(), checklists).state === "over").length;
}

function pct(locations: Location[], records: Fault[], checkDay: number, mine: string[], admin: boolean, checklists: Parameters<typeof placeCycle>[4]) {
  const scope = locations.filter((loc) => loc.active && (admin || mine.includes(loc.id)));
  if (!scope.length) return 0;
  const done = scope.filter((loc) => placeCycle(loc, records, checkDay, new Date(), checklists).state === "done").length;
  return Math.round((done * 100) / scope.length);
}

function NameGate({ onPick }: { onPick: () => void }) {
  const app = useApp();
  return (
    <section className="rounded-2xl bg-card p-6 text-center shadow-sm">
      <p className="text-3xl"><Shield size={32} strokeWidth={2} className="mx-auto" aria-hidden /></p>
      <h2 className="mt-2 text-lg font-semibold">안녕하세요, 선생님</h2>
      <p className="mt-2 text-sm text-muted-foreground">학교 명단의 실명과 휴대폰 뒷자리 4개만 넣으면 내 점검 장소가 바로 나와요. 구글 계정 닉네임은 쓰지 않아요.</p>
      <Button className="mt-4" onClick={onPick}>내 점검 시작하기</Button>
      <p className="note">
        <button className="linkb" type="button" onClick={() => void app.switchAccount()}>다른 계정으로 로그인</button>
      </p>
      <p className="note">
        <button className="linkb" type="button" onClick={() => void app.disconnect()}>이 브라우저에서 학교 연결 끊기</button>
      </p>
    </section>
  );
}

function RealNameCard() {
  const app = useApp();
  const [realName, setRealName] = useState(app.checkerName);
  const [msg, setMsg] = useState("");
  return (
    <div className="mt-3">
      <Field label="내 실명">
        <Input maxLength={40} value={realName} placeholder="예: 김민지" aria-label="내 실명" onChange={(e) => setRealName(e.target.value)} />
      </Field>
      <p className="note">구글 계정 이름{app.googleName ? ` (${app.googleName})` : ""}은 점검 기록에 쓰지 않습니다. 여기 적은 실명이 이름 고르기와 공식 기록에 들어갑니다.</p>
      {msg ? <p className="mt-2 text-sm text-destructive">{msg}</p> : null}
      <button
        className="btn ghost mt-2"
        type="button"
        onClick={() => {
          void app.saveRealName(realName).then((ok) => {
            if (!ok) setMsg("명단에 같은 이름이 있으면 이름 고르기에서 연락처나 PIN으로 확인해 주세요.");
          }).catch((error: unknown) => setMsg(error instanceof Error ? error.message : "실명을 저장하지 못했습니다."));
        }}
      >
        실명 저장
      </button>
    </div>
  );
}

function AltAccountCard() {
  const app = useApp();
  const mine = app.people.find((person) => personHasEmail(person, app.user?.email || ""));
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <div className="mt-3">
      <Field label="내 다른 구글 계정">
        <Input value={email} placeholder="개인 지메일 또는 학교 계정" aria-label="내 다른 구글 계정" onChange={(e) => setEmail(e.target.value)} />
      </Field>
      <p className="note">
        지금 로그인한 계정은 {app.user?.email || "없음"}입니다.
        {mine ? ` 연결된 계정: ${personEmails(mine).join(", ")}.` : " 이름 고르기에서 연락처나 PIN으로 확인하면 이 계정이 그 실명에 연결됩니다."}
        {" "}개인 지메일과 학교 계정을 둘 다 쓰면 여기에 다른 주소를 적어 주세요. 관리자는 그 계정도 시트에 초대합니다.
      </p>
      {msg ? <p className="mt-2 text-sm text-destructive">{msg}</p> : null}
      <button
        className="btn ghost mt-2"
        type="button"
        disabled={Boolean(app.busy) || !validEmail(email) || !mine}
        onClick={() => {
          void app.linkAltAccount(email, mine?.name || app.checkerName).then((ok) => {
            if (ok) setEmail("");
            else setMsg("계정을 연결하지 못했습니다.");
          }).catch((error: unknown) => setMsg(error instanceof Error ? error.message : "계정을 연결하지 못했습니다."));
        }}
      >
        다른 계정 연결
      </button>
    </div>
  );
}

function NamePick({ onDone }: { onDone: () => void }) {
  const app = useApp();
  const [name, setName] = useState(app.checkerName);
  const [pickedIndex, setPickedIndex] = useState(-1);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [realName, setRealName] = useState("");
  const people = app.people.filter((p) => p.name);
  const pinMode = app.settings?.authMode === "pin";
  const linked = Boolean(app.user?.email && app.people.some((person) => personHasEmail(person, app.user?.email || "")));
  const pointToRoster = (typed: string) => {
    const real = typed.replace(/\s+/g, " ").trim();
    const hits = people.flatMap((person, index) => (person.name === real ? [index] : []));
    if (!hits.length) return false;
    if (hits.length === 1) {
      setName(people[hits[0]].name);
      setPickedIndex(hits[0]);
      setMsg("명단에 같은 이름이 있습니다. 위에서 이름을 고르고 연락처 뒤 4자리나 PIN으로 확인해 주세요.");
    } else {
      setMsg("같은 이름이 여러 명입니다. 위에서 계정이나 연락처까지 보고 내 이름을 고른 뒤 확인해 주세요.");
    }
    return true;
  };
  const finishVerified = async (person: Person, rowIndex: number) => {
    const signedIn = app.user?.email || "";
    const alreadyLinked = Boolean(signedIn && app.people.some((row) => personHasEmail(row, signedIn)));
    if (signedIn && !alreadyLinked && canAttachLoginEmail(person, app.settings?.adminEmail || "")) {
      const linkedNow = await app.linkVerifiedLogin(rowIndex);
      if (!linkedNow) {
        setMsg("계정을 연결하지 못했습니다.");
        return;
      }
    } else if (signedIn && !alreadyLinked) {
      app.showNotice(ADMIN_LINK_NOTICE);
    }
    app.setChecker(person.name);
    onDone();
  };
  if (app.needsRealName && linked) {
    return (
      <div>
        <p className="text-muted-foreground">점검 기록과 이름 고르기에는 학교 서류에 쓸 실명을 씁니다. 구글 계정 이름은 쓰지 않아요.</p>
        {app.googleName ? <p className="note">구글 계정 이름: {app.googleName}</p> : null}
        <Field label="실명">
          <Input className="mt-1" maxLength={40} value={realName} placeholder="예: 김민지" aria-label="실명" onChange={(e) => setRealName(e.target.value)} />
        </Field>
        {app.people.some((person) => personHasEmail(person, app.user?.email || "") && person.name === app.googleName) ? (
          <button className="btn ghost mt-3" type="button" onClick={() => void app.saveRealName(app.googleName).then((ok) => { if (ok) onDone(); })}>이 이름이 실명입니다</button>
        ) : null}
        {msg ? <p className="mt-2 text-destructive">{msg}</p> : null}
        <Button
          className="mt-3 w-full"
          onClick={() => {
            void app.saveRealName(realName).then((ok) => { if (ok) onDone(); else setMsg("실명을 저장하지 못했습니다."); }).catch((error: unknown) => setMsg(error instanceof Error ? error.message : "실명을 저장하지 못했습니다."));
          }}
        >
          실명 저장하고 계속하기
        </Button>
      </div>
    );
  }
  return (
    <div>
      <p className="text-muted-foreground">{app.needsRealName ? "명단에 있으면 이름을 고르고 확인해 주세요. 명단에 없으면 아래에 실명을 적어 주세요." : "한 번 확인하면 이 기기에서 30일 동안 기억해요. 이름은 학교 명단의 실명입니다."}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {people.map((p, index) => (
          <button key={`${index}|${p.email}|${p.name}|${p.phone}`} className={`chip${pickedIndex === index ? " on" : ""}`} type="button" onClick={() => { setName(p.name); setPickedIndex(index); setMsg(""); }}>
            {rosterChipLabel(people, index)}
          </button>
        ))}
      </div>
      {app.needsRealName ? (
        <div className="mt-3">
          <Field label="명단에 없으면 실명">
            <Input maxLength={40} value={realName} placeholder="예: 김민지" aria-label="실명" onChange={(e) => setRealName(e.target.value)} />
          </Field>
          <button
            className="btn ghost mt-2"
            type="button"
            onClick={() => {
              if (pointToRoster(realName)) return;
              void app.saveRealName(realName).then((ok) => { if (ok) onDone(); else setMsg("실명을 저장하지 못했습니다."); }).catch((error: unknown) => setMsg(error instanceof Error ? error.message : "실명을 저장하지 못했습니다."));
            }}
          >
            실명 저장하고 계속하기
          </button>
        </div>
      ) : <RealNameCard />}
      <Input className="mt-3" inputMode="numeric" maxLength={4} placeholder={pinMode ? "개인 PIN" : "연락처 뒤 4자리"} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label={pinMode ? "개인 PIN" : "연락처 뒤 4자리"} />
      {msg ? <p className="mt-2 text-destructive">{msg}</p> : null}
      <Button
        className="mt-3 w-full"
        onClick={() => {
          const picked = pickedIndex >= 0 ? pickedIndex : people.findIndex((p) => p.name === name && people.filter((row) => row.name === name).length === 1);
          const person = rosterRowAt(people, picked);
          const rowIndex = person ? app.people.indexOf(person) : -1;
          if (!person || rowIndex < 0) return setMsg("내 이름을 눌러 주세요");
          if (!/^\d{4}$/.test(code)) return setMsg("숫자 4자리를 넣어 주세요");
          const signedIn = app.user?.email || "";
          const alreadyLinked = Boolean(signedIn && app.people.some((row) => personHasEmail(row, signedIn)));
          const ok = pinMode ? false : (Boolean(person.phone) && phoneTail(person.phone) === code) || (!person.phone && code === "1234");
          const proven = pinMode ? false : Boolean(person.phone) && phoneTail(person.phone) === code;
          if (!ok && pinMode) {
            void verifyPin(person, code, app.demo ? "demo" : app.connection?.spreadsheetId || "").then((good) => {
              if (!good) setMsg("개인 PIN이 맞지 않아요");
              else if (person.pinHash) void finishVerified(person, rowIndex);
              else if (!alreadyLinked && !unlinkedProofReady(person, true)) setMsg("개인 PIN이 없는 이름은 관리자가 PIN을 넣거나 계정을 초대한 뒤에 확인할 수 있습니다.");
              else {
                app.setChecker(person.name);
                onDone();
              }
            });
            return;
          }
          if (!ok) return setMsg(pinMode ? "개인 PIN이 맞지 않아요" : "연락처 뒤 4자리가 맞지 않아요");
          if (proven) {
            void finishVerified(person, rowIndex);
            return;
          }
          if (!alreadyLinked && !unlinkedProofReady(person, false)) return setMsg("연락처가 없는 이름은 관리자가 연락처를 넣거나 계정을 초대한 뒤에 확인할 수 있습니다.");
          app.setChecker(person.name);
          onDone();
        }}
      >
        내 점검 시작하기
      </Button>
    </div>
  );
}

async function verifyPin(person: Person, code: string, salt: string) {
  const { hashPin } = await import("@/lib/format");
  if (!person.pinHash) return code === "1234";
  return (await hashPin(code, salt)) === person.pinHash;
}

function Home({
  viewAs,
  onEndView,
  onCheck,
  onReport,
  onMine,
  onSwitch,
  onOk,
  onBad,
  onQr,
  onManual,
  onGuide,
}: {
  viewAs: string;
  onEndView: () => void;
  onCheck: () => void;
  onReport: () => void;
  onMine: () => void;
  onSwitch: () => void;
  onOk: (id: string) => void;
  onBad: (id: string) => void;
  onQr: () => void;
  onManual: () => void;
  onGuide: () => void;
}) {
  const app = useApp();
  const settings = app.settings!;
  const mine = app.locations.filter((loc) => myLocationIds(app.locations, app.people, app.checkerName).includes(loc.id));
  const left = mine.filter((loc) => placeCycle(loc, app.records, settings.checkDay, new Date(), app.checklists).state !== "done");
  const openMine = app.records.filter((r) => (r.status === "접수" || r.status === "수리중") && !r.test && (r.owner === app.checkerName || r.ownerEmail === app.user?.email)).length;
  const banned = bannedPlaceNames(app.locations, app.records);
  const link = app.connection ? inviteUrl(app.connection) : "";
  return (
    <div>
      {viewAs ? (
        <div className="alert" style={{ background: "var(--orange-bg)", color: "var(--orange-tx)" }}>
          <span className="em"><User size={20} strokeWidth={2} aria-hidden /></span>
          <div>선생님 화면으로 보는 중 · {viewAs} <button className="linkb" type="button" onClick={onEndView}>관리자로 돌아가기</button></div>
        </div>
      ) : null}
      {banned.length ? (
        <div className="alert red"><AlertTriangle size={20} strokeWidth={2} aria-hidden /><div>사용 금지 장소 {banned.length}곳 · {banned.join(", ")}<br /><small>긴급 수리가 끝날 때까지 학생 출입을 막아 주세요.</small></div></div>
      ) : null}
      <div className="two-col">
        <div className="col">
          <div className="acts">
            <button className="act" type="button" onClick={onCheck}>
              <span className="ic green"><Check size={22} strokeWidth={2} aria-hidden /></span>
              <span className="tx"><b>내 점검 목록</b><small>{mine.length ? `내 장소 ${mine.length - left.length}/${mine.length} 완료${left.length ? ` · ${left.length}곳 남음` : ""}` : "담당 장소가 아직 없어요"}</small></span>
              {left.length ? <span className="cnt">{left.length}</span> : null}
              <span className="go">›</span>
            </button>
            <button className="act primary" type="button" onClick={onReport}>
              <span className="ic"><AlertTriangle size={22} strokeWidth={2} aria-hidden /></span>
              <span className="tx"><b>고장 알리기</b><small>사진과 위치를 남기면 관리자에게 전달돼요</small></span>
              <span className="go">›</span>
            </button>
            <button className="act" type="button" onClick={onMine}>
              <span className="ic orange"><Wrench size={22} strokeWidth={2} aria-hidden /></span>
              <span className="tx"><b>내 처리할 일</b><small>{openMine ? `내가 맡은 고장 ${openMine}건` : "맡은 고장이 없어요"}</small></span>
              {openMine ? <span className="cnt">{openMine}</span> : null}
              <span className="go">›</span>
            </button>
          </div>
          {app.adminMode && link ? (
            <div className="share">
              <button type="button" onClick={onQr}>QR 보여주기</button>
              <button type="button" onClick={() => void navigator.clipboard.writeText(`${settings.schoolName} 안전점검\n${link}`)}>메신저용 링크 복사</button>
            </div>
          ) : null}
        </div>
        <div className="col">
          <div className="sec-t"><span className="inl"><User size={20} strokeWidth={2} aria-hidden /> {mine.length && app.checkerName ? `${app.checkerName} 선생님 담당` : "내 담당 장소"}</span> <small><button className="linkb" type="button" onClick={onSwitch}>{mine.length && app.checkerName ? <><RefreshCw size={16} strokeWidth={2} aria-hidden /> 다른 사람으로 접속</> : "이름 고르기"}</button></small></div>
          <div className="card" style={{ padding: "4px 14px" }}>
            {mine.length ? mine.slice(0, 6).map((loc) => <PlaceRow key={loc.id} loc={loc} onOk={onOk} onBad={onBad} />) : <div className="empty" style={{ padding: "18px 6px" }}><div className="art"><FolderOpen size={22} strokeWidth={2} aria-hidden /></div>이름을 고르면 내 담당 장소만 먼저 보여 드려요.</div>}
          </div>
          {left.length ? <p className="note">남은 {left.length}곳은 장소마다 [점검]에서 항목을 골라 제출해요.</p> : null}
        </div>
      </div>
      <div className="manrow">
        <button className="manb" type="button" onClick={onManual}><BookOpen size={18} strokeWidth={2} aria-hidden /> 사용설명서</button>
        <button className="manb" type="button" onClick={onGuide}><ClipboardList size={18} strokeWidth={2} aria-hidden /> 점검 안내</button>
      </div>
      {app.adminMode ? null : (
        <p className="note" style={{ textAlign: "center" }}>
          <button className="linkb" type="button" onClick={() => void app.disconnect()}>이 브라우저에서 학교 연결 끊기</button>
        </p>
      )}
    </div>
  );
}

function PlaceRow({ loc, onOk, onBad }: { loc: Location; onOk: (id: string) => void; onBad: (id: string) => void }) {
  const app = useApp();
  const st = placeCycle(loc, app.records, app.settings?.checkDay || 4, new Date(), app.checklists);
  const done = st.state === "done";
  const banned = isBanned(app.records, loc);
  return (
    <div className={`row prow st-${st.state}`}>
      <div className="nm"><span className="inl">{banned ? <AlertTriangle size={16} strokeWidth={2} aria-hidden /> : null}{loc.type === "교외" ? <Trees size={16} strokeWidth={2} aria-hidden /> : <MapPin size={16} strokeWidth={2} aria-hidden />} {locText(loc)}</span>
        <small>{[st.period, done ? `${localDay(st.last).slice(5).replace("-", "/")} ${st.lastBy}` : "아직 기록 없음"].filter(Boolean).join(" · ")}</small>
        <div className="pills">
          {done ? <span className="pill ok">{st.lastBad ? "점검·이상있음" : "완료"}</span> : st.state === "over" ? <span className="pill red">점검 지연 {-st.dday}일</span> : st.state === "soon" ? <span className="pill bad">{st.dday === 0 ? "오늘까지" : `D-${st.dday}`}</span> : <span className="pill gray">D-{st.dday}</span>}
          <span className="pill m">{cycleIcon(st.cycle)} {st.cycle}</span>
          {loc.fields ? <span className="pill gray">{loc.fields}</span> : null}
        </div>
      </div>
      <div className="acts2 v">
        {done ? null : <button className="mini ok" type="button" data-ok={loc.id} disabled={Boolean(app.busy)} onClick={() => onOk(loc.id)}>점검</button>}
        <button className="mini bad" type="button" onClick={() => onBad(loc.id)}><span className="inl"><AlertTriangle size={16} strokeWidth={2} aria-hidden /> 이상있음</span></button>
      </div>
    </div>
  );
}

function CheckList({ onPick, onOk, onBad }: { onPick: () => void; onOk: (id: string) => void; onBad: (id: string) => void }) {
  const app = useApp();
  const mine = app.locations.filter((loc) => myLocationIds(app.locations, app.people, app.checkerName).includes(loc.id));
  const left = mine.filter((loc) => placeCycle(loc, app.records, app.settings?.checkDay || 4, new Date(), app.checklists).state !== "done");
  const done = mine.length - left.length;
  const pctMine = mine.length ? Math.round((done * 100) / mine.length) : 0;
  if (!mine.length) {
    return (
      <div>
        <section className="card">
          <div className="mehead">
            <span className="me-av">?</span>
            <div className="me-tx">
              <b>이름을 골라 주세요</b>
              <small>담당 장소가 정해지지 않았어요</small>
            </div>
            <button className="mini" type="button" onClick={onPick}>고르기</button>
          </div>
          <p className="note">아무 장소나 점검할 수 있어요</p>
        </section>
        <div className="empty">
          <div className="art"><FolderOpen size={22} strokeWidth={2} aria-hidden /></div>
          <b>담당 장소가 아직 없어요</b>
          고장은 [고장 알리기]에서 어느 장소든 고를 수 있어요.
        </div>
      </div>
    );
  }
  return (
    <div>
      <section className="card">
        <div className="mehead">
          <span className="me-av">{(app.checkerName || "?").slice(0, 1)}</span>
          <div className="me-tx">
            <b>{app.checkerName} 선생님</b>
            <small>담당 장소 {mine.length}곳 · 이번 주기 {done}곳 완료</small>
          </div>
          <button className="mini" type="button" onClick={onPick}>바꾸기</button>
        </div>
      </section>
      <section className="card">
        <div className="prog-h"><b>내 점검 진행률</b><span>{done}/{mine.length} · {pctMine}%</span></div>
        <div className="pbar big"><i style={{ width: `${pctMine}%` }} /></div>
        {left.length ? (
          <p className="note">남은 {left.length}곳은 아래 [점검]에서 항목마다 표시한 뒤 제출해요.</p>
        ) : (
          <div className="note" style={{ textAlign: "center" }}>이번 주기 내 장소 점검을 모두 마쳤어요.</div>
        )}
      </section>
      <div className="sec-t"><span className="inl"><MapPin size={18} strokeWidth={2} aria-hidden /> 내 담당 장소</span></div>
      <div className="card" style={{ padding: "4px 14px" }}>
        {mine.map((loc) => (
          <PlaceRow key={loc.id} loc={loc} onOk={onOk} onBad={onBad} />
        ))}
      </div>
      {app.adminMode ? <OtherPlaces onOk={onOk} onBad={onBad} /> : null}
    </div>
  );
}

function OtherPlaces({ onOk, onBad }: { onOk: (id: string) => void; onBad: (id: string) => void }) {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<"all" | "todo" | "over">("all");
  const checkDay = app.settings?.checkDay || 4;
  const rows = app.locations.filter((loc) => loc.active).filter((loc) => {
    const status = placeCycle(loc, app.records, checkDay, new Date(), app.checklists);
    if (kind === "todo" && status.state === "done") return false;
    if (kind === "over" && status.state !== "over") return false;
    const text = `${locText(loc)} ${loc.owner}`;
    return !query.trim() || text.includes(query.trim());
  });
  const buildings = [...new Set(rows.map((loc) => (loc.type === "교외" ? "교외" : loc.building || "기타")))];
  return (
    <section className="card">
      <h2 className="font-semibold">다른 장소도 점검</h2>
      <Input className="mt-2" type="search" value={query} placeholder="장소·담당자 검색" aria-label="다른 장소 검색" onChange={(event) => setQuery(event.target.value)} />
      <div className="mt-2 flex flex-wrap gap-2 text-sm">
        {(
          [
            ["all", "전체"],
            ["todo", "이번 주기 미점검"],
            ["over", "점검 지연"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={`rounded-full px-3 py-1 ${kind === id ? "bg-primary text-primary-foreground" : "bg-[var(--gray-bg)]"}`} onClick={() => setKind(id)}>{label}</button>
        ))}
      </div>
      {buildings.map((building) => (
        <div key={building} className="mt-3">
          <p className="text-sm font-semibold">{building}</p>
          {rows.filter((loc) => (loc.type === "교외" ? "교외" : loc.building || "기타") === building).map((loc) => (
            <PlaceRow key={loc.id} loc={loc} onOk={onOk} onBad={onBad} />
          ))}
        </div>
      ))}
      <p className="note">목록에 없는 장소는 [고장 알리기]에서 직접 입력한 뒤, 관리자가 장소를 만들면 항목 점검을 할 수 있어요.</p>
    </section>
  );
}

function statusBadge(status: string, urgent = false) {
  if (urgent && status !== "완료" && status !== "양호") return "긴급";
  if (status === "수리중") return "처리 중";
  if (status === "접수") return "접수";
  if (status === "완료") return "완료";
  if (status === "양호") return "이상없음";
  return status;
}

const METHOD_FILTERS = [
  ["", "전체"],
  ["self", "자체 수리"],
  ["office", "교육청 요청"],
  ["open", "미정"],
] as const;

function methodMatches(stored: string, pick: string) {
  if (pick === "self") return methodView(stored) === "self";
  if (pick === "office") return methodView(stored) === "office";
  if (pick === "open") return methodOpen(stored);
  return true;
}

function methodLabel(stored: string) {
  if (methodView(stored) === "self") return "자체 수리";
  if (methodView(stored) === "office") return "교육청 요청";
  return "미정";
}

function OpenList({
  filter,
  setFilter,
  method,
  setMethod,
  compressing,
  setCompressing,
}: {
  filter: OpenFilter;
  setFilter: (f: OpenFilter) => void;
  method: string;
  setMethod: (value: string) => void;
  compressing: boolean;
  setCompressing: (v: boolean) => void;
}) {
  const app = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const [statusView, setStatusView] = useState<FaultStatusView>("open");
  const sawOpen = useRef(false);
  useEffect(() => subscribeScreen((screen) => setOpenId(screen.openId || null)), []);
  useEffect(() => {
    if (!sawOpen.current) {
      sawOpen.current = true;
      const top = historyTop();
      if (top?.openId) {
        setOpenId(top.openId);
        return;
      }
    }
    commitScreen({ openId: openId || "" });
    return () => { commitScreen({ openId: "" }); };
  }, [openId]);
  const today = localDay(new Date().toISOString());
  const rows = sortFaultQueue(
    app.records.filter((row) => !row.test && (row.status === "접수" || row.status === "수리중" || row.status === "완료")),
    (row) => checklistMark(row.guideItemId || "", app.checklists),
  );
  const queued = faultsForStatusView(rows, statusView);
  const matches = (row: Fault, pick: OpenFilter) => {
    if (pick === "mine") return row.owner === app.checkerName || row.ownerEmail === app.user?.email;
    if (pick === "over") return Boolean(row.due && row.due < today) && row.status !== "완료";
    if (pick === "new") return row.status === "접수";
    if (pick === "rep") return row.status === "수리중";
    if (pick === "urg") return row.urgent && row.status !== "완료";
    return true;
  };
  const pool = queued.filter((row) => matches(row, filter));
  const list = pool.filter((row) => !method || methodMatches(row.method, method));
  const methods = methodChipCounts(pool);
  const current = rows.find((r) => r.id === openId);
  const counts: Record<OpenFilter, number> = {
    all: queued.length,
    mine: queued.filter((row) => matches(row, "mine")).length,
    over: queued.filter((row) => matches(row, "over")).length,
    new: queued.filter((row) => matches(row, "new")).length,
    rep: queued.filter((row) => matches(row, "rep")).length,
    urg: queued.filter((row) => matches(row, "urg")).length,
  };
  const statusCounts: Record<FaultStatusView, number> = {
    open: faultsForStatusView(rows, "open").length,
    done: faultsForStatusView(rows, "done").length,
    all: rows.length,
  };
  return (
    <div className="page-shell">
      <div className="filter-stack">
        <div className="filter-row">
          <span className="filter-lab">상태</span>
          <div className="tabs lv1" role="tablist" aria-label="처리 상태">
            {(
              [
                ["open", "미조치"],
                ["done", "완료"],
                ["all", "전체"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={statusView === id} className={statusView === id ? "on" : ""} onClick={() => setStatusView(id)}>{label} <span className="n">{statusCounts[id]}</span></button>
            ))}
          </div>
        </div>
        <div className="filter-row">
          <span className="filter-lab">진행·담당</span>
          <div className="tabs lv2 fade-end" role="tablist" aria-label="처리 범위">
            {(
              [
                ["all", "전체"],
                ["mine", "내 담당"],
                ["over", "조치 기한 지남"],
                ["new", "접수"],
                ["rep", "처리 중"],
                ["urg", "긴급"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>{label} <span className="n">{counts[id]}</span></button>
            ))}
          </div>
        </div>
        <div className="filter-row">
          <span className="filter-lab">처리 구분</span>
          <div className="tabs lv3" id="open-methods">
            {METHOD_FILTERS.map(([id, label]) => (
              <button key={id || "all"} type="button" className={method === id ? "on" : ""} onClick={() => setMethod(id)}>{label} <span className="n">{methods[id]}</span></button>
            ))}
          </div>
        </div>
      </div>
      <div className="olist">
        {list.map((r) => {
          const days = r.due ? Math.round((Date.parse(r.due) - Date.parse(today)) / 86400000) : null;
          return (
            <button key={r.id} type="button" className={`oc${r.urgent ? " urgent" : ""}`} onClick={() => setOpenId(r.id)}>
              {r.beforeUrl ? <StoredPhoto className="th" id={r.beforeId} url={r.beforeUrl} alt="" /> : <span className="th"><FieldMark field={r.field} /></span>}
              <span className="bd">
                <span className="t">{r.etc || r.item}</span>
                <span className="m">{r.location} · 담당 {r.owner || "-"} · 알림 {formatWhen(r.at)} · {r.checker}{r.locId ? null : <span className="chip">직접 입력</span>}</span>
                <span className="pills">
                  {r.urgent ? <span className="pill urg">긴급</span> : null}
                  <span className={`pill ${r.status === "수리중" ? "rep" : r.status === "완료" ? "ok" : "new"}`}>{statusBadge(r.status, false)}</span>
                  {r.status === "완료" ? null : days === null ? <span className="pill gray">기한 없음</span> : days < 0 ? <span className="pill red">조치 기한 지남</span> : days === 0 ? <span className="pill red">오늘 마감</span> : days <= 7 ? <span className="pill bad">D-{days}</span> : <span className="pill gray">D-{days}</span>}
                  {r.method ? <span className="pill m">{methodLabel(r.method)}</span> : null}
                </span>
              </span>
            </button>
          );
        })}
        {!list.length ? (
          filter === "mine" && counts.mine === 0 ? (
            <div className="empty">
              <div className="art"><Check size={22} strokeWidth={2} aria-hidden /></div>
              내가 맡은 고장이 없어요.
              {counts.all > 0 ? <button className="mini" type="button" onClick={() => { setFilter("all"); setMethod(""); }}>전체 {counts.all}건 보기</button> : null}
            </div>
          ) : (
            <div className="empty"><div className="art"><Check size={22} strokeWidth={2} aria-hidden /></div>이 조건에 맞는 고장이 없어요.</div>
          )
        ) : null}
      </div>
      {current ? (
        <div className="sheet-bg" onClick={() => { if (!isApplyingHistory() && !goBack((screen) => screen.openId === openId)) setOpenId(null); }}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={current.etc || current.item} onClick={(event) => event.stopPropagation()}>
            <h3>
              <FieldMark field={current.field} /> {current.etc || current.item}
              <button className="xbtn" type="button" aria-label="닫기" onClick={() => { if (!isApplyingHistory() && !goBack((screen) => screen.openId === openId)) setOpenId(null); }}>✕</button>
            </h3>
            <FaultDetail row={current} compressing={compressing} setCompressing={setCompressing} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.openId === openId)) setOpenId(null); }} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FaultDetail({
  row,
  compressing,
  setCompressing,
  onClose,
}: {
  row: Fault;
  compressing: boolean;
  setCompressing: (v: boolean) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const [note, setNote] = useState(row.doneNote);
  const [fixNote, setFixNote] = useState(row.fixNote);
  const [plan, setPlan] = useState<"" | "현지시정" | "보수보강" | "정밀안전진단">(row.plan || "");
  const suggested = suggestPlan({ plan: "", urgent: row.urgent, status: row.status, mark: "✕", method: row.method });
  const [after, setAfter] = useState<Blob | undefined>();
  const [thumb, setThumb] = useState(row.afterUrl);
  const today = localDay(new Date().toISOString());
  const days = row.due ? Math.round((Date.parse(row.due) - Date.parse(today)) / 86400000) : null;
  const duePill = days === null ? "기한 없음" : days < 0 ? `점검 지연 ${-days}일` : days === 0 ? "오늘 마감" : `D-${days}`;
  return (
    <div>
      <div className="pills">
        {row.urgent ? <span className="pill urg">긴급·사용 금지</span> : null}
        <span className={`pill ${row.status === "수리중" ? "rep" : "new"}`}>{statusBadge(row.status, false)}</span>
        <span className={`pill ${days !== null && days <= 0 ? "red" : "gray"}`}>{duePill}</span>
      </div>
      <div className="kv">
        <div><b>위치</b> {row.location}</div>
        <div><b>분야</b> {row.field}</div>
        <div><b>담당자</b> {row.owner || "-"}</div>
        <div><b>조치기한</b> {row.due || "-"}</div>
        <div><b>알림</b> {formatWhen(row.at)} · {row.checker}</div>
        {row.memo ? <div><b>메모</b> {row.memo}</div> : null}
      </div>
      <div className="pair">
        <figure>
          <div className="ph">{row.beforeUrl ? <StoredPhoto id={row.beforeId} url={row.beforeUrl} alt="조치 전" /> : "사진 없음"}</div>
          조치 전
        </figure>
        <figure>
          <label className="ph">
            {thumb ? <StoredPhoto id={thumb === row.afterUrl ? row.afterId : ""} url={thumb} alt="조치 후" /> : "조치 후 사진 찍기"}
            <input
              className="sr-only"
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="조치 후 사진"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setCompressing(true);
                void compressPhoto(file, qualityOf(app.settings), `조치 후 · ${todayStamp()} · ${row.location}`)
                  .then(({ blob }) => {
                    setAfter(blob);
                    setThumb(URL.createObjectURL(blob));
                  })
                  .finally(() => setCompressing(false));
              }}
            />
          </label>
          조치 후 (완료 시 필수)
        </figure>
      </div>
      <Field label="진행 메모 (예: 업체 연락함)">
        <TextArea placeholder="예: 업체 연락함" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="총괄표에 들어갈 조치 내용">
        <TextArea rows={3} maxLength={300} placeholder="예: 화장실 세면대 수도꼭지 누수를 수리했습니다." value={fixNote} onChange={(e) => setFixNote(e.target.value.slice(0, 300))} />
        <p className="note">점검 총괄표 ‘조치 내용’ 칸에 들어가요. {fixNote.length}/300</p>
      </Field>
      <Field label="조치 구분">
        <select className="h-11 w-full rounded-xl border border-border bg-card px-3" aria-label="조치 구분" value={plan} onChange={(event) => setPlan(event.target.value as "" | "현지시정" | "보수보강" | "정밀안전진단")}>
          <option value="">제안: {suggested}</option>
          <option value="현지시정">현지시정</option>
          <option value="보수보강">보수보강</option>
          <option value="정밀안전진단">정밀안전진단</option>
        </select>
      </Field>
      <button className="mini" type="button" disabled={Boolean(app.busy)} onClick={() => void app.saveFixNote(row.id, fixNote, plan)}>이 내용 저장</button>
      {app.adminMode ? <MethodPick row={row} /> : null}
      {row.status !== "수리중" ? (
        <Button className="mt-2 w-full" variant="outline" disabled={Boolean(app.busy)} onClick={() => void app.updateFault(row.id, { status: "수리중", note, fixNote, plan, stamp: "" })}>
          처리 중으로 바꾸기
        </Button>
      ) : null}
      <button className="btn green" type="button" disabled={!after || compressing || Boolean(app.busy)} onClick={() => void app.updateFault(row.id, { status: "완료", note, fixNote, plan, after, stamp: `조치 후 · ${todayStamp()} · ${row.location}` }).then(onClose)}>
        {after ? "조치 완료" : "조치 후 사진을 찍으면 완료할 수 있어요"}
      </button>
    </div>
  );
}

const SUMMARY_MONTHLY_KEY = "safety.summaryMonthly";

function readMonthlyChoice() {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(SUMMARY_MONTHLY_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMonthlyChoice(on: boolean) {
  try {
    localStorage.setItem(SUMMARY_MONTHLY_KEY, on ? "1" : "0");
  } catch {
    /* 이 기기에 남기지 못해도 이번 화면의 선택은 유지합니다. */
  }
}

function MonthReportEntry({ ym, label, onClose }: { ym: string; label: string; onClose: () => void }) {
  const app = useApp();
  const settings = app.settings!;
  const [photos, setPhotos] = useState(true);
  const [monthly, setMonthly] = useState(readMonthlyChoice);
  const [view, setView] = useState<"summary" | "gian">("summary");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [html, setHtml] = useState("");
  const readPhoto = useRef(app.readPhoto);
  readPhoto.current = app.readPhoto;
  const result = useMemo(() => buildMonthResult({
    school: settings.schoolName,
    ym,
    locations: app.locations,
    records: app.records,
    checklists: app.checklists,
    author: personName(app.checkerName) || "",
    officerName: settings.officerName,
    officerTitle: settings.officerTitle,
    today: localDay(new Date().toISOString()),
  }), [app.checklists, app.checkerName, app.locations, app.records, settings.officerName, settings.officerTitle, settings.schoolName, ym]);
  const body = useMemo(() => buildGian(result, settings.office || "", { monthly }), [monthly, result, settings.office]);
  useEffect(() => {
    let live = true;
    setHtml("");
    void (async () => {
      const embedded = new Map<string, string>();
      if (view === "summary" && photos && !app.demo) {
        for (const row of result.findings) {
          const slots = [
            { key: `${row.key}:before`, id: findingPhotoId(row), url: row.photo },
            { key: `${row.key}:after`, id: row.afterPhotoId, url: row.afterPhoto },
          ];
          for (const slot of slots) {
            if (!slot.id || !/^https?:\/\//.test(slot.url)) continue;
            const blob = await readPhoto.current(slot.id);
            if (!blob) continue;
            embedded.set(slot.key, await blobToDataUrl(blob));
          }
        }
      }
      const raw = view === "gian"
        ? gianHtml(result.title, body)
        : summaryHtml(result, { origin: window.location.origin, photos, embedded });
      const next = sheetPreviewHtml(await embedReportFonts(raw));
      if (live) setHtml(next);
    })().catch((error: unknown) => {
      if (live) setNote(error instanceof Error ? error.message : "미리보기를 그리지 못했습니다.");
    });
    return () => {
      live = false;
    };
  }, [app.demo, body, photos, result, view]);
  function chooseMonthly(next: boolean) {
    setMonthly(next);
    writeMonthlyChoice(next);
  }
  async function pdfOf(kind: "summary" | "gian" | "month") {
    if (kind === "month") {
      const report = buildReport({
        school: settings.schoolName,
        yearMode: settings.yearMode,
        locations: app.locations,
        records: app.records,
        kind: "month",
        ym,
        today: localDay(new Date().toISOString()),
        author: result.author,
        fontBase: `${window.location.origin}${basePath()}`,
        checklists: app.checklists,
      });
      downloadBlob(await htmlToPdf(await embedReportFonts(report.html)), report.filename);
      return report.filename;
    }
    const embedded = new Map<string, string>();
    if (kind === "summary" && photos && !app.demo) {
      for (const row of result.findings) {
        const slots = [
          { key: `${row.key}:before`, id: findingPhotoId(row), url: row.photo },
          { key: `${row.key}:after`, id: row.afterPhotoId, url: row.afterPhoto },
        ];
        for (const slot of slots) {
          if (!slot.id || !/^https?:\/\//.test(slot.url)) continue;
          const blob = await app.readPhoto(slot.id);
          if (!blob) continue;
          embedded.set(slot.key, await blobToDataUrl(blob));
        }
      }
    }
    const raw = kind === "summary"
      ? summaryHtml(result, { origin: window.location.origin, photos, embedded })
      : gianHtml(result.title, body);
    const filename = kind === "summary" ? result.summaryFile : result.gianFile;
    downloadBlob(await htmlToPdf(await embedReportFonts(raw)), filename);
    return filename;
  }
  async function save(kind: "summary" | "gian" | "month" | "both") {
    setBusy("PDF 만드는 중…");
    setNote("");
    try {
      if (kind === "both") {
        await pdfOf("summary");
        await pdfOf("month");
        setNote("점검 총괄표와 월간보고서를 받았어요.");
      } else {
        await pdfOf(kind);
        setNote(kind === "summary" ? "점검 총괄표 PDF를 받았어요." : kind === "gian" ? "기안문 PDF를 받았어요." : "월간보고서 PDF를 받았어요.");
      }
    } catch (error) {
      setNote(error instanceof Error ? error.message : "PDF를 만들지 못했습니다.");
    } finally {
      setBusy("");
    }
  }
  return (
    <DocPreview
      html={html}
      title={`${label} 점검 총괄표`}
      frameTitle={view === "gian" ? "기안문 미리보기" : "점검 총괄표 미리보기"}
      onClose={onClose}
      toolbar={
        <>
          <button className="btn sm" type="button" disabled={Boolean(busy)} onClick={() => void save("summary")}>PDF 받기</button>
          <button className="btn ghost sm" type="button" onClick={() => setView((current) => current === "gian" ? "summary" : "gian")}>기안문</button>
        </>
      }
      footer={
        <div className="docprev-foot-row">
          <label className="note"><input type="checkbox" checked={monthly} aria-label="월간보고서도 붙임에 포함" onChange={(event) => chooseMonthly(event.target.checked)} /> 월간보고서도 붙임에 포함</label>
          <label className="note"><input type="checkbox" checked={photos} onChange={(event) => setPhotos(event.target.checked)} /> 사진 축소본 넣기</label>
          {monthly ? <button className="mini" type="button" disabled={Boolean(busy)} onClick={() => void save("month")}>월간보고서 PDF</button> : null}
          {monthly ? <button className="mini" type="button" disabled={Boolean(busy)} onClick={() => void save("both")}>한 번에 받기</button> : null}
          {view === "gian" ? <button className="mini" type="button" disabled={Boolean(busy)} onClick={() => void save("gian")}>기안문 PDF 받기</button> : null}
          {view === "gian" ? <button className="mini" type="button" onClick={() => void navigator.clipboard.writeText(body).then(() => setNote("기안문 본문을 복사했어요."))}>본문 복사</button> : null}
          {busy || note ? <span className="note">{busy || note}</span> : null}
        </div>
      }
    />
  );
}

function PlaceNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  return (
    <button type="button" className={open ? "fixnote" : "fixnote clip"} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      {text}
    </button>
  );
}

function Dash({ ym, onYm }: { ym: string; onYm: (ym: string) => void }) {
  const app = useApp();
  const settings = app.settings!;
  const [flow, setFlow] = useState(false);
  const [copied, setCopied] = useState("");
  const [morePlaces, setMorePlaces] = useState(false);
  const today = localDay(new Date().toISOString());
  const snap = monthSnapshot({ school: settings.schoolName, ym, locations: app.locations, records: app.records, checklists: app.checklists, today });
  const overdue = snap.faults.filter((row) => row.due && row.due < today && row.status !== "완료").length;
  const fields = fieldChartCounts(snap.faults).filter((row) => row.n);
  const maxField = Math.max(1, ...fields.map((row) => row.n));
  const since = localDay(new Date(Date.now() - 183 * 86400000).toISOString());
  const repeats = new Map<string, number>();
  for (const row of app.records) {
    if (row.test || row.status === "양호" || localDay(row.at) < since) continue;
    repeats.set(row.location, (repeats.get(row.location) || 0) + 1);
  }
  const repeatRows = [...repeats.entries()].filter(([, count]) => count >= 2).sort((a, b) => b[1] - a[1]);
  const circ = 2 * Math.PI * 34;
  const arc = snap.activePlaces ? (snap.checkedPlaces / snap.activePlaces) * circ : 0;
  const current = ym === monthKey(new Date());
  const monthNo = Number(ym.slice(5, 7));
  return (
    <div>
      <div className="monthbar">
        <button type="button" aria-label="이전 달" disabled={recentMonths().indexOf(ym) >= recentMonths().length - 1} onClick={() => { const months = recentMonths(); const index = months.indexOf(ym); if (index >= 0 && index < months.length - 1) onYm(months[index + 1]); }}><ChevronLeft size={20} /></button>
        <b>{ym.slice(0, 4)}년 {monthNo}월</b>
        <button type="button" aria-label="다음 달" disabled={recentMonths().indexOf(ym) <= 0} onClick={() => { const months = recentMonths(); const index = months.indexOf(ym); if (index > 0) onYm(months[index - 1]); }}><ChevronRight size={20} /></button>
      </div>
      <div className="stats">
        <div className="stat blue"><b>{snap.openFaults}</b><small>미조치</small></div>
        <div className="stat red"><b>{overdue}</b><small>조치 기한 지남</small></div>
        <div className="stat green"><b>{snap.doneFaults}</b><small>{current ? "이번 달 완료" : `${monthNo}월 완료`}</small></div>
      </div>
      <MethodMonth ym={ym} />
      <div className="card" style={{ marginTop: 12 }}>
        <h4>{snap.label} 점검 결과</h4>
        <div className="donut">
          <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden>
            <circle cx="44" cy="44" r="34" fill="none" stroke="var(--chart-track)" strokeWidth="10" />
            <circle cx="44" cy="44" r="34" fill="none" stroke="var(--chart-ok)" strokeWidth="10" strokeDasharray={`${arc} ${circ}`} strokeLinecap="round" transform="rotate(-90 44 44)" />
            <text x="44" y="49" textAnchor="middle" fontSize="17" fontWeight="700" fill="var(--text)">{snap.completionPct}%</text>
          </svg>
          <div className="tx"><b>{snap.checkedPlaces}/{snap.activePlaces}곳</b><small>점검한 활성 장소</small>
            <div className="pills">
              <span className="pill bad">이상 있는 장소 {snap.badPlaces}</span>
              <span className="pill ok">조치 완료 {snap.doneFaults}</span>
              <span className="pill new">미조치 {snap.openFaults}</span>
              <span className="pill gray">미점검 장소 {snap.missedPlaces}</span>
            </div>
          </div>
        </div>
      </div>
      <section className="card">
        <h4>보고서 만들기</h4>
        <button className="btn" type="button" onClick={() => setFlow(true)}>점검 총괄표 · 기안문</button>
        <AdminReports ym={ym} />
      </section>
      <details className="fold">
        <summary>장소별 점검 현황 <ChevronDown size={18} /></summary>
        {(morePlaces ? snap.places : snap.places.slice(0, 5)).map((row) => {
          const loc = app.locations.find((item) => item.id === row.locId);
          const banned = loc ? isBanned(app.records, loc) : false;
          const fault = snap.faults.find((item) => item.locId === row.locId);
          const status = fault ? (fault.status === "수리중" ? "처리 중" : fault.status) : "";
          const note = placeFixNote(app.records, app.checklists, row.locId, ym);
          return (
          <div key={row.locId} className="row">
            <div className="nm"><span className="inl">{banned ? <AlertTriangle size={16} strokeWidth={2} aria-hidden /> : null}{row.name}</span><small>담당 {row.owner}{fault ? ` · ${status}${fault.doneNote ? ` · ${fault.doneNote}` : ""}` : ""}</small>{note ? <PlaceNote text={note} /> : null}</div>
            {row.result === "이상없음" ? <span className="pill ok">이상 없음</span> : row.result === "이상발견" ? <span className="pill bad">{row.openFaults ? "미조치" : "조치 완료"}</span> : <span className="pill gray">미점검</span>}
          </div>
          );
        })}
        {snap.places.length > 5 && !morePlaces ? <button className="mini" type="button" onClick={() => setMorePlaces(true)}>모두 보기</button> : null}
      </details>
      <details className="card">
        <summary className="foldsum">미점검 장소·담당자</summary>
        {snap.missedByOwner.length ? snap.missedByOwner.map((group) => (
          <div key={`${group.owner}-${group.ownerEmail}`} className="row"><div className="nm">{group.owner}<small>{group.places.join(", ")}</small></div></div>
        )) : <p className="note">이 달에 미점검 장소가 없어요.</p>}
        {snap.missedByOwner.length ? (
          <button className="btn ghost" type="button" onClick={() => void navigator.clipboard.writeText(reminderText(snap)).then(() => setCopied("안내문을 복사했어요."))}>미점검 알림 문구 복사</button>
        ) : null}
        {copied ? <p className="note">{copied}</p> : null}
      </details>
      <div className="card"><h4>{monthNo}월 분야별 고장</h4>
        {fields.length ? fields.map((row) => (
          <div key={row.field} className="hb"><span><FieldMark field={row.field} /> {row.field}</span><div className="b"><i style={{ width: `${(row.n / maxField) * 100}%` }} /></div><span className="v">{row.n}건</span></div>
        )) : <div className="empty" style={{ padding: 12 }}>이 달 고장 기록이 없어요.</div>}
      </div>
      <details className="fold"><summary>체크리스트 한눈에 <ChevronDown size={18} /></summary><ChecklistBoard ym={ym} label={snap.label} /></details>
      <div className="card" style={{ marginTop: 12 }}><h4><span className="inl"><RefreshCw size={18} strokeWidth={2} aria-hidden /> 반복 발생</span> <small>최근 6개월 · 2회 이상</small></h4>
        {repeatRows.length ? repeatRows.map(([name, count]) => (
          <div key={name} className="row"><div className="nm">{name}</div><span className="pill red">{count}회</span></div>
        )) : <div className="empty" style={{ padding: 14 }}><div className="art"><Check size={22} strokeWidth={2} aria-hidden /></div>최근 6개월 동안 반복된 고장이 없어요.</div>}
      </div>
      {flow ? <MonthReportEntry ym={ym} label={snap.label} onClose={() => setFlow(false)} /> : null}
    </div>
  );
}

function OpsDash({ onOpenUndecided }: { onOpenUndecided: () => void }) {
  const app = useApp();
  const [view, setView] = useState<"place" | "person">("place");
  const [dfilter, setDfilter] = useState<"todo" | "over" | "done" | "all">("todo");
  const [note, setNote] = useState("");
  const settings = app.settings!;
  const today = localDay(new Date().toISOString());
  const active = app.locations.filter((loc) => loc.active);
  const states = active.map((loc) => ({ loc, st: placeCycle(loc, app.records, settings.checkDay, new Date(), app.checklists) }));
  const doneN = states.filter((row) => row.st.state === "done").length;
  const overN = states.filter((row) => row.st.state === "over").length;
  const soonN = states.filter((row) => row.st.state === "soon").length;
  const todoN = states.filter((row) => row.st.state === "todo").length;
  const open = app.records.filter((row) => (row.status === "접수" || row.status === "수리중") && !row.test);
  const newN = open.filter((row) => row.status === "접수").length;
  const repairN = open.filter((row) => row.status === "수리중").length;
  const bounds = yearBounds(settings.yearMode);
  const doneRepairs = app.records.filter((row) => {
    if (row.status !== "완료" || row.test) return false;
    const day = localDay(row.doneAt || row.at);
    return day >= bounds.from && day <= bounds.to;
  }).length;
  const unchecked = states.filter((row) => row.st.state !== "done");
  const reminder = [`${settings.schoolName} 안전점검`, "이번 주기에 아직 점검하지 않은 장소예요.", ...unchecked.map((row) => `• ${locText(row.loc)} (${row.loc.owner || "미지정"})`)].join("\n");
  const filters: { id: "todo" | "over" | "done" | "all"; label: string; test: (st: CycleState) => boolean }[] = [
    { id: "todo", label: "미점검", test: (st) => st !== "done" },
    { id: "over", label: "점검 지연", test: (st) => st === "over" },
    { id: "done", label: "완료", test: (st) => st === "done" },
    { id: "all", label: "전체", test: () => true },
  ];
  const order: Record<CycleState, number> = { over: 0, soon: 1, todo: 2, done: 3 };
  const shown = states
    .filter((row) => (filters.find((item) => item.id === dfilter) || filters[0]).test(row.st.state))
    .sort((a, b) => order[a.st.state] - order[b.st.state] || a.st.dday - b.st.dday);
  const people = dutyGroups(app.locations, app.people, today).map((group) => {
    const rows = states.filter((row) => group.placeIds.includes(row.loc.id));
    return {
      name: group.name,
      contact: group.contact,
      total: rows.length,
      done: rows.filter((row) => row.st.state === "done").length,
      over: rows.filter((row) => row.st.state === "over").length,
      rows,
    };
  }).sort((a, b) => b.over - a.over || (b.total - b.done) - (a.total - a.done));
  const free = [...new Set(app.records.filter((row) => !row.locId && row.location).map((row) => row.location))];
  const tests = app.records.filter((row) => row.test);
  const copy = () => void navigator.clipboard.writeText(reminder).then(() => setNote("안내문을 복사했어요."));
  return (
    <div className="ops">
      <div className="yrbar">
        <b>{settings.schoolName}</b>
        <span className="yr">{yearLabel(settings.yearMode)}</span>
        <small>{today} 기준</small>
      </div>
      <section className="card today">
        <h4>오늘 할 일</h4>
        <TodayRow hot={open.filter((row) => row.urgent).length > 0} icon={<AlertTriangle size={20} strokeWidth={2} aria-hidden />} label="긴급·사용 금지" count={`${open.filter((row) => row.urgent).length}건`} onClick={() => document.getElementById("ops-open")?.scrollIntoView({ behavior: "smooth", block: "start" })} />
        <TodayRow icon={<Clock size={20} strokeWidth={2} aria-hidden />} label="조치 기한 지남" count={`${open.filter((row) => row.due && row.due < today).length}건`} onClick={() => document.getElementById("ops-open")?.scrollIntoView({ behavior: "smooth", block: "start" })} />
        <TodayRow icon={<MapPin size={20} strokeWidth={2} aria-hidden />} label="점검 지연 장소" count={`${overN}곳`} onClick={() => { setView("place"); setDfilter("over"); document.getElementById("ops-check")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} />
        <TodayRow icon={<Wrench size={20} strokeWidth={2} aria-hidden />} label="처리 방법 안 정한 고장" count={`${open.filter((row) => methodOpen(row.method)).length}건`} onClick={onOpenUndecided} />
      </section>
      <div className="stats four">
        <div className="stat green"><b>{active.length ? Math.round((doneN * 100) / active.length) : 0}%</b><small>이번 주기 점검</small></div>
        <div className="stat red"><b>{overN}</b><small>점검 지연</small></div>
        <div className="stat orange"><b>{soonN + todoN}</b><small>남은 장소</small></div>
        <div className="stat blue"><b>{open.length}</b><small>미조치</small></div>
      </div>
      <div className="card" id="ops-check">
        <h4>점검 현황 <small>{doneN}/{active.length}곳 완료</small></h4>
        <div className="seg">
          <button type="button" className={view === "place" ? "on" : ""} onClick={() => setView("place")}><span className="inl"><MapPin size={18} strokeWidth={2} aria-hidden /> 장소별</span></button>
          <button type="button" className={view === "person" ? "on" : ""} onClick={() => setView("person")}><span className="inl"><User size={18} strokeWidth={2} aria-hidden /> 담당자별</span></button>
        </div>
        {view === "place" ? (
          <>
            <div className="tabs lv3" style={{ marginTop: 10 }}>
              {filters.map((item) => (
                <button key={item.id} type="button" className={dfilter === item.id ? "on" : ""} onClick={() => setDfilter(item.id)}>
                  {item.label} {states.filter((row) => item.test(row.st.state)).length}
                </button>
              ))}
            </div>
            {shown.length ? shown.map(({ loc, st }) => {
              const openHere = open.filter((row) => row.locId === loc.id).length;
              const last = app.records.filter((row) => row.locId === loc.id && !row.test).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
              const recent = last ? ` · 최근 ${last.at.slice(5, 7)}/${last.at.slice(8, 10)} ${last.checker}` : "";
              return (
                <div key={loc.id} className="row">
                  <div className="nm"><span className="inl">{isBanned(app.records, loc) ? <AlertTriangle size={16} strokeWidth={2} aria-hidden /> : null}{loc.type === "교외" ? <Trees size={16} strokeWidth={2} aria-hidden /> : <MapPin size={16} strokeWidth={2} aria-hidden />} {locText(loc)}</span><small>{loc.owner || "담당 미지정"} · {st.period}{recent}</small>
                    <div className="pills">
                      <StatusPill st={st} />
                      <span className="pill m">{cycleIcon(st.cycle)} {st.cycle}</span>
                      {openHere ? <span className="pill rep">미조치 {openHere}</span> : null}
                    </div>
                  </div>
                </div>
              );
            }) : <div className="empty" style={{ padding: 18 }}><div className="art"><FolderOpen size={22} strokeWidth={2} aria-hidden /></div>해당하는 장소가 없어요</div>}
          </>
        ) : (
          <>
            {people.map((person) => (
              <div key={person.name} className="row">
                <div className="nm">{person.name}<small>{person.done}/{person.total}곳 완료{person.over ? <> · <b className="late">점검 지연 {person.over}</b></> : null}{person.contact ? ` · ${person.contact}` : ""}</small>
                  <div className="pbar"><i style={{ width: `${person.total ? Math.round((person.done * 100) / person.total) : 0}%` }} /></div>
                </div>
                {person.done < person.total ? <button className="mini" type="button" onClick={() => {
                  const missed = person.rows.filter((row) => row.st.state !== "done").map((row) => locText(row.loc));
                  const text = `${person.name} 선생님, 이번 주기에 아직 점검하지 않은 장소예요: ${missed.join(", ")}`;
                  void navigator.clipboard.writeText(text).then(() => setNote("안내문을 복사했어요."));
                }}>알림</button> : <span className="pill ok">완료</span>}
              </div>
            ))}
            <div className="note">담당자를 정하지 않은 장소는 ‘(담당 미지정)’으로 묶여요.</div>
          </>
        )}
        <button className="btn soft" type="button" onClick={copy}><MessageSquare size={18} strokeWidth={2} aria-hidden /> 미점검 알림 문구 복사 (메신저용)</button>
        {note ? <p className="note">{note}</p> : null}
      </div>
      <div className="card" id="ops-open">
        <h4>조치 현황 <small>접수 → 처리 중 → 완료</small></h4>
        <div className="flow">
          <div className="kpi recv"><b>{newN}</b><span className="inl"><Inbox size={18} strokeWidth={2} aria-hidden /> 접수</span><small>지금 들어온 고장</small></div>
          <div className="kpi work"><b>{repairN}</b><span className="inl"><Wrench size={18} strokeWidth={2} aria-hidden /> 처리 중</span><small>수리·요청 진행</small></div>
          <div className="kpi done ok"><b>{doneRepairs}</b><span className="inl"><Check size={18} strokeWidth={2} aria-hidden /> 완료</span><small>{yearLabel(settings.yearMode)}</small></div>
        </div>
        <p className="note">자체 수리 {open.filter((row) => methodView(row.method) === "self").length} · 교육청 요청 {open.filter((row) => methodView(row.method) === "office").length} · 미정 {open.filter((row) => methodOpen(row.method)).length}</p>
        {open.length ? open.map((row) => (
          <div key={row.id} className="row">
            <div className="nm">{row.urgent ? "긴급 " : ""}{row.location} · {row.etc || row.item}{row.locId ? null : <span className="chip">직접 입력</span>}<small>{statusBadge(row.status, row.urgent)}</small>
              <MethodPick row={row} />
            </div>
            <span className="pills">
              {row.status === "접수" ? <button className="mini" type="button" onClick={() => void app.updateFault(row.id, { status: "수리중", note: row.doneNote, stamp: "" })}>처리 중</button> : null}
              <button className="mini" type="button" onClick={() => { void askConfirm({ title: "사진 없이 완료할까요?", body: "관리자 확인으로 완료로 바꿔요.", ok: "완료", danger: true }).then((ok) => { if (ok) void app.updateFault(row.id, { status: "완료", note: row.doneNote || "관리자 화면에서 완료", stamp: "" }); }); }}>완료</button>
            </span>
          </div>
        )) : <p className="note">진행 중인 고장이 없어요.</p>}
      </div>
      <div className="card">
        <h4>직접 입력한 장소</h4>
        {free.length ? free.map((text) => (
          <div key={text} className="row">
            <div className="nm">{text}</div>
            <button className="mini" type="button" onClick={() => void app.saveLocation(blankLocation({ place: text }), text)}>목록에 추가</button>
          </div>
        )) : <p className="note">직접 입력한 장소가 없어요.</p>}
      </div>
      <div className="card">
        <h4>테스트 기록</h4>
        {tests.length ? tests.map((row) => (
          <div key={row.id} className="row"><div className="nm">{row.location} · {row.item}<small>{statusBadge(row.status)}</small></div></div>
        )) : <p className="note">테스트 기록이 없어요. 설정에서 테스트 모드를 켜면 새 기록에 표시돼요.</p>}
      </div>
    </div>
  );
}

function StatusPill({ st }: { st: ReturnType<typeof placeCycle> }) {
  if (st.state === "done") return <span className="pill ok">{st.lastBad ? "점검·이상있음" : "완료"}</span>;
  if (st.state === "over") return <span className="pill red">점검 지연 {-st.dday}일</span>;
  if (st.state === "soon") return <span className="pill bad">{st.dday === 0 ? "오늘까지" : `D-${st.dday}`}</span>;
  return <span className="pill gray">D-{st.dday}</span>;
}

function TodayRow({ hot = false, icon, label, count, onClick }: { hot?: boolean; icon: ReactNode; label: string; count: string; onClick: () => void }) {
  const quiet = count.startsWith("0");
  return (
    <button className={`rowlink${hot ? " hot" : quiet ? " quiet" : ""}`} type="button" onClick={onClick}>
      {icon}
      <span>{label}</span>
      <span className="num">{count} <ChevronRight size={18} aria-hidden /></span>
    </button>
  );
}

function MethodPick({ row }: { row: Fault }) {
  const app = useApp();
  const shown = methodView(row.method);
  return (
    <span className="methodseg" role="group" aria-label="처리 방법">
      <button type="button" className={shown === "self" ? "on" : ""} disabled={Boolean(app.busy)} onClick={() => void app.setFaultMethod(row.id, methodWrite(row.method, "self"))}>자체 수리</button>
      <button type="button" className={shown === "office" ? "on" : ""} disabled={Boolean(app.busy)} onClick={() => void app.setFaultMethod(row.id, methodWrite(row.method, "office"))}>교육청 요청</button>
      {row.method === "예산 필요" ? <span className="budget">예산 필요</span> : null}
    </span>
  );
}

function MethodMonth({ ym }: { ym: string }) {
  const app = useApp();
  const rows = app.records.filter((row) => !row.test && monthKey(row.at) === ym && row.status !== "양호");
  const self = rows.filter((row) => methodView(row.method) === "self").length;
  const office = rows.filter((row) => methodView(row.method) === "office").length;
  const open = rows.filter((row) => methodOpen(row.method)).length;
  const current = ym === monthKey(new Date());
  const monthNo = Number(ym.slice(5, 7));
  return (
    <section className="card">
      <h4>고장 처리 방법</h4>
      <p className="note">{current ? "이번 달" : `${monthNo}월`} 고장 전체 기준</p>
      <p>자체 수리 {self}건 · 교육청 요청 {office}건 · 미정 {open}건</p>
    </section>
  );
}

function cycleIcon(_cycle: string) {
  return "";
}

function Admin({
  adm,
  setAdm,
  onEdit,
  onAdd,
  onOpenUndecided,
  onViewAs,
  onManual,
  onGuide,
}: {
  adm: "dash" | "places" | "set";
  setAdm: (v: "dash" | "places" | "set") => void;
  onEdit: (loc: Location) => void;
  onAdd: () => void;
  onOpenUndecided: () => void;
  onViewAs: (name: string) => void;
  onManual: () => void;
  onGuide: () => void;
}) {
  const app = useApp();
  return (
    <div className="page-shell">
      <div className="tabs atabs lv2" role="tablist" aria-label="관리 메뉴">
        <button type="button" className={adm === "dash" ? "on" : ""} onClick={() => setAdm("dash")}><BarChart3 size={18} strokeWidth={2} aria-hidden /> 현황</button>
        <button type="button" className={adm === "places" ? "on" : ""} onClick={() => setAdm("places")}><MapPin size={18} strokeWidth={2} aria-hidden /> 장소·담당자</button>
        <button type="button" className={adm === "set" ? "on" : ""} onClick={() => setAdm("set")}><Settings size={18} strokeWidth={2} aria-hidden /> 설정</button>
      </div>
      {adm === "dash" ? <OpsDash onOpenUndecided={onOpenUndecided} /> : null}
      {adm === "places" ? <PlacesAdmin onEdit={onEdit} onAdd={onAdd} /> : null}
      {adm === "set" ? <SettingsAdmin onViewAs={onViewAs} /> : null}
      <div className="mt-4 space-y-2 text-center text-sm">
        <button className="linkb" type="button" onClick={onManual}><BookOpen size={16} strokeWidth={2} aria-hidden /> 사용설명서</button>
        <span className="mx-2 text-muted-foreground">·</span>
        <button className="linkb" type="button" onClick={onGuide}>점검 안내</button>
        <LegalLinks />
      </div>
    </div>
  );
}

function PlacesAdmin({ onEdit, onAdd }: { onEdit: (loc: Location) => void; onAdd: () => void }) {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"on" | "off">("on");
  const shown = app.locations.filter((loc) => (activeTab === "on" ? loc.active : !loc.active) && (!query.trim() || `${locText(loc)} ${loc.owner}`.includes(query.trim())));
  const buildings = [...new Set(shown.map((loc) => (loc.type === "교외" ? "교외" : loc.building || "기타")))];
  const free = [...new Set(app.records.filter((row) => !row.locId && row.location).map((row) => row.location))];
  const using = app.locations.filter((loc) => loc.active).length;
  return (
    <div>
      <section className="card">
        <h4><span className="inl"><User size={18} strokeWidth={2} aria-hidden /> 담당자 · 공동관리자</span> <small>{app.people.filter((person) => person.coAdmin).length}명 지정</small></h4>
        <p className="note">
          ① 선생님 옆 공동관리자를 체크해요. ② 그 선생님은 처음 비밀번호를 관리자에게 받아요. ③ 들어온 뒤 내 PIN으로 바꾸면 본인 PIN으로 들어와요. PIN을 잊었으면 PIN 초기화를 눌러 주세요.
        </p>
        {app.people.map((p) => (
          <div key={p.name} className="row">
            <div className="nm">{p.name}<small>{[p.email, p.altEmail].filter(Boolean).join(" · ") || "계정 없음"} · {p.coAdmin ? (p.pinHash ? "PIN 있음" : "처음 비밀번호") : "담당"}</small></div>
            <label className="chk"><input type="checkbox" checked={p.coAdmin} disabled={Boolean(app.busy)} onChange={(e) => void app.savePeople(app.people.map((row) => row.name === p.name ? { ...row, coAdmin: e.target.checked } : row))} /> 공동관리자</label>
            {p.coAdmin ? <button className="mini" type="button" disabled={Boolean(app.busy)} onClick={() => void app.savePeople(app.people.map((row) => row.name === p.name ? { ...row, pinHash: "" } : row))}>PIN 초기화</button> : null}
          </div>
        ))}
      </section>
      <PlaceImport />
      <section className="card">
        <h4><span className="inl"><MapPin size={18} strokeWidth={2} aria-hidden /> 점검 장소</span> <small>{using}곳 사용 중</small></h4>
        <div className="srch"><input type="search" value={query} placeholder="장소·담당자 검색" aria-label="장소 검색" onChange={(event) => setQuery(event.target.value)} /></div>
        <div className="tabs lv3" style={{ marginTop: 10 }}>
          <button type="button" className={activeTab === "on" ? "on" : ""} onClick={() => setActiveTab("on")}>사용 중 {using}</button>
          <button type="button" className={activeTab === "off" ? "on" : ""} onClick={() => setActiveTab("off")}>사용 안 함 {app.locations.length - using}</button>
        </div>
        {buildings.map((building) => {
          const rows = shown.filter((loc) => (loc.type === "교외" ? "교외" : loc.building || "기타") === building);
          return (
            <div key={building}>
              <div className="grp-t" style={{ marginTop: 12 }}>{building} · {rows.length}곳</div>
              {rows.map((loc) => (
                <div key={loc.id} className="row">
                  <div className="nm">{[loc.floor, loc.place].filter(Boolean).join(" ") || locText(loc)}<small>{loc.owner ? loc.owner : "담당 미지정 (누구나 점검)"}</small>
                    <div className="pills">
                      <span className="pill m">{cycleIcon(loc.cycle)} {loc.cycle || "월간"}</span>
                      {loc.fields ? <span className="pill gray">{loc.fields}</span> : null}
                      {loc.fav ? <span className="pill new">자주</span> : null}
                    </div>
                  </div>
                  <button className="mini" type="button" onClick={() => onEdit(loc)}>수정</button>
                </div>
              ))}
            </div>
          );
        })}
        {free.length ? (
          <>
            <div className="grp-t" style={{ marginTop: 12 }}>직접 입력된 장소</div>
            {free.map((text) => (
              <div key={text} className="row">
                <div className="nm">{text}</div>
                <button className="mini ok" type="button" onClick={() => void app.saveLocation(blankLocation({ place: text }), text)}>＋ 목록에 추가</button>
              </div>
            ))}
          </>
        ) : null}
        <button className="btn" type="button" onClick={onAdd}>＋ 장소 추가</button>
      </section>
    </div>
  );
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function PlaceImport() {
  const app = useApp();
  const [over, setOver] = useState(false);
  const [deactivate, setDeactivate] = useState(true);
  const [preview, setPreview] = useState<ReturnType<typeof diffPlaces> | null>(null);
  const [parsed, setParsed] = useState<ReturnType<typeof parsePlaceRows> | null>(null);
  const [importError, setImportError] = useState("");
  const [fileName, setFileName] = useState("");
  async function take(file: File) {
    setFileName(file.name);
    setImportError("");
    try {
      const rows = /\.csv$/i.test(file.name) || file.type.includes("csv") ? parseCsv(await file.text()) : await rowsFromWorkbook(file);
      const next = parsePlaceRows(rows);
      setParsed(next);
      setPreview(diffPlaces(next.items, app.locations, deactivate, next.skipped));
    } catch (error) {
      setPreview(null);
      setParsed(null);
      setImportError(error instanceof Error ? error.message : "파일을 읽지 못했어요.");
    }
  }
  return (
    <section className="card">
      <h4>엑셀로 한 번에 등록 <small>선택</small></h4>
      <p className="note">양식에 <b>구역/건물 · 층 · 장소명 · 점검분야 · 점검주기 · 담당자 · 구글 계정 · 비고</b>를 채워 올리면, 바뀌는 내용을 먼저 보여 드려요.</p>
      <div className="btnrow">
        <button className="mini" type="button" onClick={() => void import("xlsx").then((XLSX) => {
          const rows = PLACE_TEMPLATE.trim().split("\n").map((line) => line.split(","));
          const book = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "장소");
          const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
          downloadBlob(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "점검장소_양식.xlsx");
        })}>⬇ 엑셀 양식</button>
        <button className="mini" type="button" onClick={() => downloadBlob(new Blob([PLACE_TEMPLATE], { type: "text/csv;charset=utf-8" }), "점검장소_양식.csv")}>⬇ CSV 양식</button>
      </div>
      <label
        className={`drop${over ? " on" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          const file = event.dataTransfer.files?.[0];
          if (file) void take(file);
        }}
      >
        파일을 여기에 놓거나 눌러 고르세요
        <small>xlsx · csv</small>
        <input type="file" accept=".csv,.xlsx,.xls,text/csv" aria-label="장소 파일" onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void take(file);
        }} />
      </label>
      <label className="chk">
        <input type="checkbox" checked={deactivate} onChange={(event) => {
          const next = event.target.checked;
          setDeactivate(next);
          if (parsed) setPreview(diffPlaces(parsed.items, app.locations, next, parsed.skipped));
        }} />
        파일에 없는 장소는 사용 안 함
      </label>
      {fileName ? <p className="note">{fileName}</p> : null}
      {importError ? <p className="note" style={{ color: "var(--red-tx)" }}>{importError}</p> : null}
      {preview ? (
        <div>
          <div className="dsum">
            <div className="a"><b>{preview.add.length}</b>추가</div>
            <div className="c"><b>{preview.change.length}</b>변경</div>
            <div className="o"><b>{preview.off.length}</b>사용 안 함</div>
            <div><b>{preview.same}</b>그대로</div>
          </div>
          <Button disabled={!parsed} onClick={() => {
            if (!parsed || !preview) return;
            const next = applyPlaceDiff(app.locations, parsed.items, preview, () => nid("L"));
            void app.replaceLocations(next, { op: "placesApply", deactivate }).then(() => {
              setPreview(null);
              setParsed(null);
            });
          }}>이대로 반영</Button>
        </div>
      ) : null}
    </section>
  );
}

async function rowsFromWorkbook(file: File) {
  const XLSX = await import("xlsx");
  const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const sheet = book.Sheets[book.SheetNames[0]];
  return XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "" }) as string[][];
}

function LocForm({ initial, adding, onClose }: { initial: Location; adding?: boolean; onClose: () => void }) {
  const app = useApp();
  const [loc, setLoc] = useState(initial);
  const [areaTouched, setAreaTouched] = useState(Boolean(initial.guideArea));
  const suggested = suggestGuideArea(`${loc.building} ${loc.place}`);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button type="button" className={`rounded-full px-3 py-1 ${loc.type === "교내" ? "bg-primary text-primary-foreground" : "bg-muted"}`} onClick={() => setLoc({ ...loc, type: "교내" })}>교내</button>
        <button type="button" className={`rounded-full px-3 py-1 ${loc.type === "교외" ? "bg-primary text-primary-foreground" : "bg-muted"}`} onClick={() => setLoc({ ...loc, type: "교외" })}>교외</button>
      </div>
      <Field label="구역/건물"><Input value={loc.building} placeholder="예: 본관, 운동장" onChange={(e) => setLoc({ ...loc, building: e.target.value })} /></Field>
      <Field label="층"><Input value={loc.floor} placeholder="예: 2층" onChange={(e) => setLoc({ ...loc, floor: e.target.value })} /></Field>
      <Field label="장소명"><Input value={loc.place} placeholder="예: 과학실" onChange={(e) => {
        const place = e.target.value;
        const nextArea = areaTouched ? loc.guideArea : suggestGuideArea(`${loc.building} ${place}`);
        setLoc({ ...loc, place, guideArea: nextArea });
      }} /></Field>
      <Field label="점검표 종류">
        <p className="note">이 장소에서 쓸 체크리스트예요.</p>
        <select className="h-11 w-full rounded-xl border border-border bg-card px-3" aria-label="점검표 종류" value={isPlaceGuideId(loc.guideArea) ? loc.guideArea : ""} onChange={(event) => {
          setAreaTouched(true);
          setLoc({ ...loc, guideArea: event.target.value, skipItems: "" });
        }}>
          <option value="">선택 안 함</option>
          {PLACE_GUIDE_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </Field>
      {suggested && suggested !== loc.guideArea ? <p className="note">이름 기준으로는 {suggested}입니다. <button className="linkb" type="button" onClick={() => { setAreaTouched(true); setLoc({ ...loc, guideArea: suggested, skipItems: "" }); }}>제안 적용</button></p> : null}
      {isPlaceGuideId(loc.guideArea) ? (
        <details className="card">
          <summary>이 장소에서 점검할 항목</summary>
          <p className="note">기본은 이 분야 항목 전부입니다. 해당 없는 것만 끄세요.</p>
          {guideGroupsFor(loc.guideArea).map((group) => (
            <div key={group.id}>
              <b>{group.title}</b>
              {group.items.map((item) => {
                const off = skipIds(loc.skipItems).has(item.id);
                return (
                  <label key={item.id} className="ck-skip">
                    <input type="checkbox" checked={!off} onChange={() => {
                      const next = new Set(skipIds(loc.skipItems));
                      if (off) next.delete(item.id);
                      else next.add(item.id);
                      setLoc({ ...loc, skipItems: [...next].join(",") });
                    }} />
                    {item.title}
                  </label>
                );
              })}
            </div>
          ))}
        </details>
      ) : null}
      <Field label="담당자"><Input value={loc.owner} onChange={(e) => setLoc({ ...loc, owner: e.target.value })} /></Field>
      <Field label="구글 계정"><Input value={loc.ownerEmail} onChange={(e) => setLoc({ ...loc, ownerEmail: e.target.value })} /></Field>
      <Field label="관련 분야(여러 개 선택)">
        <div className="flex flex-wrap gap-2 text-sm">
          {FIELDS.map((field) => {
            const on = loc.fields.split(/[·,/\s]+/).includes(field);
            return (
              <button key={field} type="button" className={`rounded-full px-3 py-1 ${on ? "bg-primary text-primary-foreground" : "bg-muted"}`} onClick={() => {
                const current = loc.fields.split(/[·,/\s]+/).filter(Boolean);
                const next = on ? current.filter((item) => item !== field) : [...current, field];
                setLoc({ ...loc, fields: next.join("·") });
              }}>{field}</button>
            );
          })}
        </div>
      </Field>
      <Field label="점검주기">
        <select className="h-11 w-full rounded-xl border border-border bg-card px-3" value={CYCLES.includes(loc.cycle as (typeof CYCLES)[number]) ? loc.cycle : "월간"} onChange={(event) => setLoc({ ...loc, cycle: event.target.value })}>
          {CYCLES.map((cycle) => <option key={cycle}>{cycle}</option>)}
        </select>
      </Field>
      <Field label="비고"><Input value={loc.note} onChange={(event) => setLoc({ ...loc, note: event.target.value })} /></Field>
      <Field label="대리 담당자"><Input value={loc.deputy} onChange={(e) => setLoc({ ...loc, deputy: e.target.value })} /></Field>
      <Field label="대리 구글 계정"><Input value={loc.deputyEmail} onChange={(e) => setLoc({ ...loc, deputyEmail: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="대리 시작"><Input type="date" value={loc.deputyStart} onChange={(e) => setLoc({ ...loc, deputyStart: e.target.value })} /></Field>
        <Field label="대리 종료"><Input type="date" value={loc.deputyEnd} onChange={(e) => setLoc({ ...loc, deputyEnd: e.target.value })} /></Field>
      </div>
      <label className="chkrow flex items-center gap-2 text-sm"><input type="checkbox" checked={loc.fav} onChange={(e) => setLoc({ ...loc, fav: e.target.checked })} /> <Star size={16} strokeWidth={2} aria-hidden /> 자주 쓰는 장소 (고장 알리기 화면 위쪽)</label>
      <Button className="w-full" disabled={!loc.place.trim() && !loc.building.trim()} onClick={() => void app.saveLocation({ ...loc, place: loc.place.trim(), id: adding ? "" : loc.id }).then(onClose)}>저장</Button>
      {!adding && loc.id ? (
        <Button variant={loc.active ? "destructive" : "outline"} className="w-full" onClick={() => void app.saveLocation({ ...loc, active: !loc.active }).then(onClose)}>
          {loc.active ? "사용 안 함 (기록은 남아요)" : "다시 사용"}
        </Button>
      ) : null}
      {!adding && loc.id ? <p className="locid">{loc.id}</p> : null}
    </div>
  );
}

function EtcPromote() {
  const app = useApp();
  const exists = new Set(app.menu.map((item) => `${item.field}|${item.item}`));
  const counts = new Map<string, number>();
  for (const row of app.records) {
    const text = row.etc.trim();
    if (row.item !== "기타(직접 입력)" || !text) continue;
    const key = `${row.field}|${text}`;
    if (exists.has(key)) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const ready = [...counts.entries()].filter(([, count]) => count >= 2);
  return (
    <div className="row">
      <div className="nm">기타 항목을 메뉴에 올리기<small>같은 기타 내용이 2번 이상 나오면 점검 메뉴에 넣을 수 있어요.</small></div>
      <button className="mini" type="button" disabled={!ready.length || Boolean(app.busy)} onClick={() => {
        const max = new Map<string, number>();
        for (const item of app.menu) max.set(item.field, Math.max(max.get(item.field) || 0, item.no));
        const added = ready.map(([key]) => {
          const [field, item] = key.split("|");
          const no = (max.get(field) || 0) + 1;
          max.set(field, no);
          return { field, no, item, on: true };
        });
        void app.saveMenu([...app.menu, ...added]);
      }}>{ready.length ? `${ready.length}개 올리기` : "후보 없음"}</button>
    </div>
  );
}

function LegalDateField({ name, saved, hintId, onCommit }: { name: string; saved: string; hintId: string; onCommit: (date: string) => void }) {
  const [value, setValue] = useState(saved);
  const [hint, setHint] = useState("");
  const savedRef = useRef(saved);
  const seenSaved = useRef(saved);
  const onCommitRef = useRef(onCommit);
  const commitRef = useRef<(raw: string) => void>(() => {});
  const nodeRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    savedRef.current = saved;
    onCommitRef.current = onCommit;
    if (saved !== seenSaved.current) {
      seenSaved.current = saved;
      const focused = nodeRef.current != null && document.activeElement === nodeRef.current;
      const draft = nodeRef.current?.value ?? saved;
      const next = legalDateDraft({ focused, saved, draft });
      if (!focused) {
        setValue(next);
        setHint("");
      }
    }
    commitRef.current = (raw: string) => {
      const verdict = legalDateVerdict(raw);
      if (!verdict.commit) {
        setHint(verdict.hint);
        return;
      }
      setHint("");
      setValue(verdict.date);
      if (verdict.date === savedRef.current) return;
      onCommitRef.current(verdict.date);
    };
  });
  useEffect(() => {
    const el = nodeRef.current;
    if (!el) return;
    const onNative = () => commitRef.current(el.value);
    el.addEventListener("change", onNative);
    return () => el.removeEventListener("change", onNative);
  }, []);
  return (
    <label className="grow">
      {name}
      <Input
        ref={nodeRef}
        type="date"
        className="mt-1"
        min="2000-01-01"
        max="2100-12-31"
        aria-label={`${name} 다음 예정일`}
        aria-invalid={hint ? true : undefined}
        aria-describedby={hint ? hintId : undefined}
        value={value}
        onChange={(event) => {
          const next = event.target.value;
          setValue(next);
          const verdict = legalDateVerdict(next);
          setHint(verdict.commit ? "" : verdict.hint);
        }}
        onBlur={(event) => commitRef.current(event.target.value)}
      />
      {hint ? <p id={hintId} className="note late">{hint}</p> : null}
    </label>
  );
}

function SettingsAdmin({ onViewAs }: { onViewAs: (name: string) => void }) {
  const app = useApp();
  const settings = app.settings!;
  const [school, setSchool] = useState(settings.schoolName);
  const [office, setOffice] = useState(settings.office || "");
  const [officerName, setOfficerName] = useState(settings.officerName || "");
  const [officerTitle, setOfficerTitle] = useState(settings.officerTitle || "");
  const [yearMode, setYearMode] = useState(settings.yearMode);
  const [checkDay, setCheckDay] = useState(String(settings.checkDay));
  const [due, setDue] = useState(String(settings.defaultDueDays));
  const [follow, setFollow] = useState(String(settings.followDays || 2));
  const [bulkFrom, setBulkFrom] = useState("");
  const [bulkTo, setBulkTo] = useState("");
  const [bulkMail, setBulkMail] = useState("");
  const [issued, setIssued] = useState("");
  const [emails, setEmails] = useState("");
  const [quality, setQuality] = useState(settings.photoQuality);
  const [years, setYears] = useState(settings.cleanupYears ? String(settings.cleanupYears) : "3");
  const [cleanupOn, setCleanupOn] = useState(settings.cleanupYears > 0);
  const [confirmClean, setConfirmClean] = useState(false);
  const [qrQuery, setQrQuery] = useState("");
  const link = app.connection ? inviteUrl(app.connection) : "";
  const hand = app.connection ? handoverUrl(app.connection) : "";
  const legalDraft = useRef<typeof app.legal | null>(null);
  const legalSchedule = useRef(createLatestSchedule<typeof app.legal>(400, {
    set: (fn, ms) => window.setTimeout(fn, ms),
    clear: (id) => window.clearTimeout(id),
  }));
  useEffect(() => () => legalSchedule.current.flush(), []);
  useEffect(() => {
    const draft = legalDraft.current;
    if (!draft) return;
    const same = draft.length === app.legal.length && draft.every((row, index) => row.name === app.legal[index]?.name && row.next === app.legal[index]?.next);
    if (same) legalDraft.current = null;
  }, [app.legal]);
  function commitLegalDate(name: string, date: string) {
    const base = legalDraft.current ?? app.legal;
    const next = base.map((row) => (row.name === name ? { ...row, next: date } : row));
    legalDraft.current = next;
    legalSchedule.current.push(next, (value) => {
      void app.saveLegal(value);
    });
  }
  const [openFolds, setOpenFolds] = useState<string[]>(["school"]);
  const sawFold = useRef(false);
  useEffect(() => subscribeScreen((screen) => setOpenFolds(screen.fold ? screen.fold.split(",") : [])), []);
  useEffect(() => {
    if (!sawFold.current) {
      sawFold.current = true;
      const top = historyTop();
      if (top?.fold && top.fold !== "school") {
        setOpenFolds(top.fold.split(","));
        return;
      }
    }
    commitScreen({ fold: openFolds.join(",") });
  }, [openFolds]);
  const foldProps = (id: string) => ({ open: openFolds.includes(id) });
  const toggleFold = (id: string) => (event: SyntheticEvent) => {
    event.preventDefault();
    setOpenFolds(openFolds.includes(id) ? openFolds.filter((item) => item !== id) : [...openFolds, id]);
  };
  function saveSchoolForm() {
    const nextDay = clampCount(checkDay, 1, 28, 4);
    setCheckDay(String(nextDay));
    void app.saveSchoolSettings({
      schoolName: school.trim(),
      office: office.trim(),
      officerName: officerName.trim(),
      officerTitle: officerTitle.trim(),
      yearMode,
      checkDay: nextDay,
      defaultDueDays: clampCount(due, 1, 60, 7),
      followDays: clampCount(follow, 0, 30, 2),
    });
  }
  return (
    <div className="folds">
      <details className="fold" {...foldProps("school")}>
        <summary onClick={toggleFold("school")}>① 학교 정보 <small>학교 이름, 교육지원청, 담당자, 연도 표시</small><ChevronDown size={18} /></summary>
      <section className="card">
        <div className="form-grid">
        <Field label="학교명"><Input maxLength={40} value={school} placeholder="예: 현덕초등학교" onChange={(e) => setSchool(e.target.value)} /></Field>
        <Field label="관할 교육지원청"><Input maxLength={60} value={office} placeholder="경기도평택교육지원청" aria-label="관할 교육지원청" onChange={(e) => setOffice(e.target.value)} /></Field>
        <Field label="안전점검 담당자 이름"><Input maxLength={40} value={officerName} placeholder="예: 김민지" aria-label="안전점검 담당자 이름" onChange={(e) => setOfficerName(e.target.value)} /></Field>
        <Field label="직위"><Input maxLength={20} value={officerTitle} placeholder="예: 보건교사" aria-label="안전점검 담당자 직위" onChange={(e) => setOfficerTitle(e.target.value)} /></Field>
        </div>
        <p className="note">이름을 적으면 총괄표 작성자와 기안문 담당자에 들어갑니다. 비워 두면 점검한 선생님의 실명을 씁니다. 구글 계정 닉네임은 쓰지 않습니다.</p>
        <RealNameCard />
        <AltAccountCard />
        <p className="mt-2 text-sm">연도 표시</p>
        <div className="seg">
          <button type="button" className={yearMode !== "cal" ? "on" : ""} onClick={() => setYearMode("school")}>학년도 (3월 시작)</button>
          <button type="button" className={yearMode === "cal" ? "on" : ""} onClick={() => setYearMode("cal")}>연도 (1월 시작)</button>
        </div>
        <p className="note">화면 위쪽, 보고서 제목, PDF 파일 이름에 “{yearLabel(yearMode)}”처럼 들어가요. 바꾸기 전까지 그대로 유지돼요.</p>
        <button className="btn" type="button" onClick={saveSchoolForm}>저장</button>
      </section>
      </details>
      <details className="fold" {...foldProps("schedule")}>
        <summary onClick={toggleFold("schedule")}>② 점검 일정 <small>점검일, 기한, 재알림, 법정점검 예정일</small><ChevronDown size={18} /></summary>
        <section className="card">
          <div className="row2">
            <div>
              <Field label="안전점검의 날"><Input inputMode="numeric" aria-label="안전점검의 날" aria-describedby="check-day-hint" value={checkDay} onChange={(e) => setCheckDay(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
              <p id="check-day-hint" className="note">1~28일</p>
            </div>
            <Field label="기본 조치기한(일)"><Input inputMode="numeric" aria-label="기본 조치기한" value={due} onChange={(e) => setDue(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
          </div>
          <Field label="재알림(일 후)"><Input inputMode="numeric" aria-label="재알림" value={follow} onChange={(e) => setFollow(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
          <button className="btn" type="button" onClick={saveSchoolForm}>저장</button>
          {app.legal.map((item, index) => (
            <div className="mt-4" key={item.name}>
              <LegalDateField name={item.name} saved={item.next} hintId={`legal-date-hint-${index}`} onCommit={(date) => commitLegalDate(item.name, date)} />
            </div>
          ))}
        </section>
      </details>
      <details className="fold" {...foldProps("people")}>
        <summary onClick={toggleFold("people")}>③ 사람·권한 <small>관리자, 본인 확인, 초대, 담당자 바꾸기, 넘겨받기</small><ChevronDown size={18} /></summary>
      <section className="card">
        <h4>담당자 본인 확인 <small>이름을 고를 때</small></h4>
        <div className="seg">
          <button type="button" className={settings.authMode !== "pin" ? "on" : ""} disabled={Boolean(app.busy)} onClick={() => void app.saveSchoolSettings({ authMode: "phone4" })}>연락처 뒤 4자리</button>
          <button type="button" className={settings.authMode === "pin" ? "on" : ""} disabled={Boolean(app.busy)} onClick={() => void app.saveSchoolSettings({ authMode: "pin" })}>담당자별 PIN</button>
        </div>
        <p className="note">연락처 뒤 4자리는 명단의 연락처로 확인해요. 개인 PIN은 관리자가 발급한 번호예요. 공동관리자 처음 비밀번호는 관리자에게 받으세요.</p>
        <div className="row">
          <div className="nm">관리자 모드<small>바꾼 내용은 점검 시트의 ‘관리기록’ 탭에 남아요.</small></div>
          <button className="mini" type="button" disabled={!app.connection || app.demo} onClick={() => { if (app.connection) window.open(`https://docs.google.com/spreadsheets/d/${app.connection.spreadsheetId}/edit`, "_blank", "noopener"); }}>관리기록 시트 열기</button>
        </div>
        {!app.connection || app.demo ? <p className="note">체험이거나 시트가 없으면 관리기록 시트를 열 수 없어요.</p> : null}
        <p className="mt-3 text-sm font-semibold">개인 PIN 발급</p>
        <p className="text-xs text-muted-foreground">연락처 뒤 4자리가 기본이고, PIN을 발급하면 그 번호로도 확인할 수 있어요. 번호는 본인에게만 알려 주세요.</p>
        <div className="mt-2 space-y-2">
          {app.people.filter((person) => person.name).map((person) => (
            <div key={`pin-${person.name}`} className="row">
              <div className="nm">{person.name}<small>{person.phone ? "연락처 등록됨" : "연락처 없음"}</small></div>
              <button className="mini" type="button" disabled={Boolean(app.busy)} onClick={() => {
                const pin = String(1000 + Math.floor(Math.random() * 9000));
                const salt = app.demo ? "demo" : app.connection?.spreadsheetId || "";
                void hashPin(pin, salt).then((pinHash) => {
                  setIssued(`${person.name} PIN ${pin}`);
                  return app.savePeople(app.people.map((row) => row.name === person.name ? { ...row, pinHash } : row));
                });
              }}>{person.pinHash ? "재발급" : "발급"}</button>
            </div>
          ))}
          {issued ? <p className="note">발급한 번호는 지금만 보여요. {issued}</p> : null}
        </div>
      </section>
      <section className="card">
        <h4>점검·시험 <small>개발자·관리자 확인용</small></h4>
        <div className="row">
          <div className="nm">테스트 모드 {settings.testMode ? <b style={{ color: "var(--red-tx)" }}>켜짐</b> : "꺼짐"}<small>켜 두면 모든 사람의 새 기록이 시험으로 저장돼 통계에서 빠져요.</small></div>
          <button className="mini" type="button" disabled={Boolean(app.busy)} onClick={() => void app.saveSchoolSettings({ testMode: !settings.testMode })}>{settings.testMode ? "끄기" : "켜기"}</button>
        </div>
        <EtcPromote />
      </section>
      <section className="card">
        <h4>선생님 화면으로 보기</h4>
        <div className="mt-2 flex flex-wrap gap-2">
          {app.people.filter((person) => person.name).map((person) => (
            <Button key={person.name} size="sm" variant="outline" onClick={() => onViewAs(person.name)}>{person.name}</Button>
          ))}
        </div>
      </section>
      <section className="card">
        <h4>담당자 한꺼번에 바꾸기</h4>
        <Field label="지금 담당자"><Input value={bulkFrom} onChange={(event) => setBulkFrom(event.target.value)} /></Field>
        <Field label="새 담당자"><Input value={bulkTo} onChange={(event) => setBulkTo(event.target.value)} /></Field>
        <Field label="새 구글 계정"><Input value={bulkMail} onChange={(event) => setBulkMail(event.target.value)} /></Field>
        <Button className="mt-2" disabled={!bulkFrom.trim() || !bulkTo.trim()} onClick={() => {
          const next = app.locations.map((loc) => loc.owner === bulkFrom.trim() ? { ...loc, owner: bulkTo.trim(), ownerEmail: bulkMail.trim().toLowerCase() || loc.ownerEmail } : loc);
          void app.replaceLocations(next, { op: "replaceOwner" });
        }}>장소 담당자 바꾸기</Button>
      </section>
      </details>
      <details className="fold" {...foldProps("tools")}>
        <summary onClick={toggleFold("tools")}>④ 도구·고급 <small>QR, 사진, 시트, 테스트, 앱 정보</small><ChevronDown size={18} /></summary>
      <section className="card">
        <h4>장소별 QR</h4>
        <div className="srch"><input type="search" value={qrQuery} placeholder="장소 검색" aria-label="QR 장소 검색" onChange={(event) => setQrQuery(event.target.value)} /></div>
        <button className="mini" type="button" onClick={printPlaceQr}>QR 전체 인쇄</button>
        {app.connection ? (
          <details className="qr-list">
          <summary>QR 목록 <ChevronDown size={18} /></summary>
          <div className="qr-print">
            {app.locations.filter((loc) => loc.active && (!qrQuery.trim() || locText(loc).includes(qrQuery.trim()))).map((loc) => (
              <div key={loc.id} className="qr-cell">
                <QrImage text={placeUrl(app.connection!, loc.id)} label={`${locText(loc)} QR`} />
                <p>{locText(loc)}</p>
              </div>
            ))}
          </div>
          </details>
        ) : <p className="note">연결된 학교 데이터가 있어야 QR을 만들 수 있어요.</p>}
        <Button className="mt-3" variant="outline" disabled={!app.connection || app.demo} onClick={() => app.connection && window.open(`https://docs.google.com/spreadsheets/d/${app.connection.spreadsheetId}`, "_blank", "noopener")}>점검 시트 열기</Button>
      </section>
      <section className="card">
        <h4>사진 설정</h4>
        <p className="note">사진 화질을 고르고, 오래 지난 사진은 휴지통으로 보낼 수 있어요.</p>
        <div className="seg">
          <button type="button" className={quality === "기본" ? "on" : ""} onClick={() => setQuality("기본")}>기본</button>
          <button type="button" className={quality === "선명하게" ? "on" : ""} onClick={() => setQuality("선명하게")}>선명하게</button>
        </div>
        <label className="chkrow mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={cleanupOn} onChange={(e) => setCleanupOn(e.target.checked)} />
          몇 년 지난 사진을 휴지통으로
        </label>
        <Field label="몇 년"><Input inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value.replace(/\D/g, "").slice(0, 2))} aria-label="몇 년" /></Field>
        <Button className="mt-3" variant="outline" onClick={() => void app.saveSchoolSettings({ photoQuality: quality, cleanupYears: cleanupOn ? clampCount(years, 1, 30, 3) : 0, previewMode: "링크" })}>사진 설정 저장</Button>
        <Button className="mt-2" variant="destructive" disabled={!cleanupOn} onClick={() => setConfirmClean(true)}>오래된 사진 휴지통으로</Button>
      </section>
      <section className="card">
        <h4>선생님 초대</h4>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">선생님은 점검 시트만 한 번 고릅니다. 개인 지메일과 학교 계정을 둘 다 쓰면 두 주소를 모두 초대해 주세요. 사진은 각자 드라이브의 안전점검사진 폴더에 올라가고, 올린 사람과 관리자만 볼 수 있습니다. 학교 정책이 외부 공유를 막아 원본 사진을 못 열어도, 시트 사진보기로 이어서 볼 수 있습니다. 예전에 올린 사진은 그대로 보입니다.</p>
        {link ? (
          <>
            <Input className="mt-2" readOnly value={link} aria-label="초대 주소" />
            <div className="mt-2"><QrImage text={link} label="초대 QR" /></div>
          </>
        ) : null}
        <Field label="편집자로 초대할 구글 계정">
          <Input value={emails} placeholder="쉼표로 여러 명" onChange={(e) => setEmails(e.target.value)} />
        </Field>
        <Button className="mt-2" disabled={!emails.split(/[\s,]+/).some((e) => validEmail(e))} onClick={() => void app.shareEmails(emails.split(/[\s,]+/).map((e) => e.trim().toLowerCase()).filter(validEmail))}>초대 보내기</Button>
        {app.settings && !app.settings.adminEmail.endsWith("@gmail.com") && !app.settings.adminEmail.endsWith("@googlemail.com") ? (
          <Button className="mt-2" variant="outline" onClick={() => void app.shareDomain()}>학교 계정 전체와 공유</Button>
        ) : (
          <p className="note">개인 지메일 관리자는 학교 전체 공유를 쓸 수 없습니다. 선생님 개인 지메일과 학교 계정을 각각 초대해 주세요.</p>
        )}
        {hand ? <p className="note">관리자 넘겨받기 주소 <button className="mini" type="button" onClick={() => void navigator.clipboard.writeText(hand)}>복사</button></p> : null}
        <Button className="mt-2" variant="secondary" onClick={() => app.go("handover")}>내가 새 관리자로 복사하기</Button>
        <Button className="mt-2" variant="outline" disabled={Boolean(app.busy)} onClick={() => void app.recopyPhotos()}>사진 다시 복사하기</Button>
      </section>
      <section className="card">
        <h4>앱 정보</h4>
        <p className="note">{APP_NAME}</p>
        <p className="note">버전 {shortVersion()}</p>
        {DEVELOPER_NAME.trim() ? <p className="note">만든 사람 · {DEVELOPER_NAME.trim()}</p> : null}
      </section>
      <section className="card">
        <h4>이 브라우저</h4>
        <p className="note">이 브라우저에서만 학교 연결을 끊어요. 드라이브의 기록은 지우지 않아요.</p>
        <Button className="mt-3" variant="outline" disabled={Boolean(app.busy)} onClick={() => void app.switchAccount()}>다른 계정으로 로그인</Button>
        <Button className="mt-2" variant="outline" onClick={() => void app.disconnect()}>이 브라우저에서 학교 연결 끊기</Button>
      </section>
      </details>
      <Modal open={confirmClean} title="사진을 휴지통으로 옮길까요?" onClose={() => setConfirmClean(false)}>
        <p>{years}년보다 오래된 사진을 구글 드라이브 휴지통으로 옮깁니다. 점검 글은 남습니다. 선생님이 올린 사진은 그 계정에서만 지워질 수 있습니다.</p>
        <div className="btns">
          <button className="btn ghost" type="button" onClick={() => setConfirmClean(false)}>취소</button>
          <button
            className="btn red"
            type="button"
            onClick={() => {
              setConfirmClean(false);
              void (async () => {
                await app.saveSchoolSettings({ photoQuality: quality, cleanupYears: clampCount(years, 1, 30, 3), previewMode: "링크" });
                await app.trashOld();
              })();
            }}
          >
            휴지통으로
          </button>
        </div>
      </Modal>
    </div>
  );
}

function PinBox({ owner, onClose }: { owner: boolean; onClose: () => void }) {
  const app = useApp();
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState("");
  if (app.adminMode) {
    return (
      <div>
        <p>8시간 동안 관리 화면을 쓸 수 있고, 언제든 담당자 모드로 돌아올 수 있어요.</p>
        <Button className="mt-3 w-full" onClick={() => { app.leaveAdmin(); onClose(); }}>담당자 모드로 돌아가기</Button>
      </div>
    );
  }
  if (owner) {
    return (
      <div>
        <p>앱 소유자 계정이라 PIN 없이 들어갈 수 있어요. 8시간 동안 관리 화면을 쓸 수 있고, 언제든 담당자 모드로 돌아올 수 있어요.</p>
        <Button className="mt-3 w-full" onClick={() => { app.enterAdmin(); onClose(); }}>관리자 모드로 전환</Button>
      </div>
    );
  }
  const person = app.people.find((p) => p.name === app.checkerName && p.coAdmin);
  if (!person) {
    return <p>관리자가 공동관리자로 지정한 선생님만 들어갈 수 있어요. 필요하면 관리자에게 요청해 주세요.</p>;
  }
  return (
    <div>
      <p>{person.pinHash ? `${person.name} 선생님 개인 PIN을 넣어 주세요.` : `${person.name} 선생님, 처음 비밀번호는 관리자에게 받으세요.`}</p>
      <Input className="mt-2" type="password" inputMode="numeric" maxLength={8} value={pin} placeholder="••••" aria-label="관리자 PIN" onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} />
      {msg ? <p className="mt-2 text-destructive">{msg}</p> : null}
      <Button className="mt-3 w-full" onClick={() => void app.unlockPin(pin).then((ok) => (ok ? onClose() : setMsg("PIN이 맞지 않아요")))}>들어가기</Button>
    </div>
  );
}

function printPlaceQr() {
  document.querySelectorAll("details.qr-list").forEach((el) => el.setAttribute("open", ""));
  const sheet = document.querySelector(".qr-print");
  document.getElementById("qrView")?.remove();
  if (!sheet) return;
  const view = document.createElement("div");
  view.id = "qrView";
  const grid = document.createElement("table");
  grid.className = "qr-grid";
  const cells = [...sheet.querySelectorAll(".qr-cell")];
  for (let index = 0; index < cells.length; index += 3) {
    const row = document.createElement("tr");
    for (let column = 0; column < 3; column += 1) {
      const card = document.createElement("td");
      card.className = "qr-card";
      const cell = cells[index + column];
      if (cell) {
        const img = cell.querySelector("img");
        if (img?.src) {
          const copy = document.createElement("img");
          copy.src = img.src;
          copy.alt = img.alt;
          card.appendChild(copy);
        }
        const name = document.createElement("b");
        name.textContent = cell.querySelector("p")?.textContent || "";
        card.appendChild(name);
      }
      row.appendChild(card);
    }
    grid.appendChild(row);
  }
  view.appendChild(grid);
  document.body.appendChild(view);
  document.body.classList.add("printing-qr");
  window.addEventListener("afterprint", () => {
    document.body.classList.remove("printing-qr");
    view.remove();
  }, { once: true });
  window.print();
}
