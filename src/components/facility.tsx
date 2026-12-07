"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { APP_NAME, DEVELOPER_EMAIL, developerContact, shortVersion } from "@/lib/appInfo";
import { FIELD_ICON } from "@/lib/catalog";
import { addDays, CYCLES, deputyActive, formatWhen, hashPin, handoverUrl, inviteUrl, localDay, locText, monthKey, nid, periodOf, phoneTail, placeCycle, placeUrl, todayStamp, validEmail, yearLabel, type CycleState } from "@/lib/format";
import { monthSnapshot, reminderText } from "@/lib/month-result";
import { basePath } from "@/lib/base-path";
import { blobToDataUrl, buildGian, buildMonthResult, findingPhotoId, gianHtml, placeFixNote, sheetPreviewHtml, suggestPlan, summaryHtml } from "@/lib/result-report";
import { embedReportFonts, htmlToPdf } from "@/lib/pdf";
import { buildReport, recentMonths } from "@/lib/report";
import { applyPlaceDiff, diffPlaces, parseCsv, parsePlaceRows, PLACE_TEMPLATE } from "@/lib/places-import";
import { compressPhoto } from "@/lib/photo";
import { blankLocation } from "@/lib/school-data";
import { FIELDS, METHODS, type Fault, type Location, type Person } from "@/lib/types";
import { DeveloperCredit, LegalLinks, QrImage } from "./bits";
import { AdminReports } from "./reports";
import { qualityOf, useApp, type Tab } from "./context";
import { guideGroupsFor, PLACE_GUIDE_OPTIONS, isPlaceGuideId, suggestGuideArea } from "@/data/inspectionGuide";
import { skipIds } from "@/lib/checklist";
import { ChecklistBoard } from "./checklist-board";
import { GuideSheet } from "./guide-sheet";
import { ManualSheet } from "./manual-sheet";
import { Report, bootWizard, emptyWizard, type Wizard } from "./report-wizard";
import { Button, Field, Input, Modal, TextArea } from "./ui";

type OpenFilter = "all" | "mine" | "over" | "new" | "rep" | "urg";

export function Facility() {
  const app = useApp();
  const [ask, setAsk] = useState<{ title: string; msg: string; ok: string; run: () => void } | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [locEdit, setLocEdit] = useState<Location | null>(null);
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

  if (!app.settings || !app.user) return null;
  const settings = app.settings;
  const mineIds = myLocationIds(app.locations, app.checkerName, app.user.email);
  const open = app.records.filter((r) => (r.status === "접수" || r.status === "수리중") && !r.test);
  const hour = new Date().getHours();
  const hi = hour < 11 ? "좋은 아침이에요" : hour < 17 ? "안녕하세요" : "오늘도 수고 많으셨어요";
  const owner = app.user.email.toLowerCase() === settings.adminEmail.toLowerCase();

  const confirm = (title: string, msg: string, ok: string, run: () => void) => setAsk({ title, msg, ok, run });
  const pickedLoc = (id: string) => {
    const loc = app.locations.find((item) => item.id === id);
    if (!loc) return null;
    return { id: loc.id, type: loc.type, text: locText(loc), field: loc.type === "교외" ? "교외시설" : "" };
  };
  const openChecklist = (id: string) => {
    const loc = pickedLoc(id);
    if (!loc) return;
    setWizard({ ...emptyWizard(), step: 2, loc, field: loc.field });
    app.setTab("report");
  };
  const openReport = (id: string) => {
    const loc = pickedLoc(id);
    if (!loc) return;
    setWizard({ ...emptyWizard(), loc, field: loc.field });
    app.setTab("report");
  };

  const yl = yearLabel(settings.yearMode);
  const mineOpen = open.filter((row) => row.owner === app.checkerName || row.ownerEmail === app.user?.email).length;
  const head = headerCopy(app.tab, settings.schoolName, yl, wizard, open.length, mineOpen, statMonth);
  return (
    <div className="app">
      <header className={`hd${app.tab === "home" ? " home" : ""}`}>
        <div className="hd-in">
          {app.tab === "home" ? (
            <>
              <div className="hd-top">
                <div className="hd-tt">
                  <small><span className="yr">{yl}</span> 시설 안전점검</small>
                  <b className={settings.schoolName.length > 7 ? "long" : ""}>🛡️ {settings.schoolName} 안전점검</b>
                </div>
                <span className="admbadge">{app.adminMode ? "관리자 모드" : "담당자 모드"}</span>
                {app.adminMode ? <button className="hd-act icon" type="button" aria-label="QR·링크" onClick={() => setQrOpen(true)}>🔳</button> : null}
                <button className="hd-act icon pinb" type="button" aria-label={app.adminMode ? "담당자 모드로 돌아가기" : "관리자 모드로 전환"} onClick={() => (app.adminMode ? app.leaveAdmin() : setPinOpen(true))}>🔐</button>
              </div>
              <div className="hello">
                {!app.adminMode && app.checkerName && mineIds.length ? (
                  `${app.checkerName} 선생님 · 담당 장소 ${mineIds.length}곳`
                ) : (
                  <>
                    {hi} 👋
                    <small>{safetyTitle(settings.checkDay)}</small>
                  </>
                )}
              </div>
              <div className="sumchips">
                <span className={`sumchip${open.some((row) => row.due && row.due < localDay(new Date().toISOString())) ? " warn" : ""}`}>🛠️ 미처리 <b>{open.length}</b></span>
                <span className={`sumchip${lateCount(app.locations, app.records, settings.checkDay, mineIds, app.adminMode) ? " warn" : ""}`}>⏰ 점검 지연 <b>{lateCount(app.locations, app.records, settings.checkDay, mineIds, app.adminMode)}</b></span>
                <span className="sumchip">✅ 이번 주기 점검률 <b>{pct(app.locations, app.records, settings.checkDay, mineIds, app.adminMode)}%</b></span>
              </div>
            </>
          ) : (
            <>
              <div className="hd-top">
                <button className="hd-back" type="button" aria-label="뒤로" onClick={() => {
                  if (app.tab === "report" && wizard.step > 1 && !wizard.done) setWizard({ ...wizard, step: wizard.step - 1 });
                  else app.setTab("home");
                }}>←</button>
                <div className="hd-tt">
                  <small>{head.small}</small>
                  <b>{head.title}</b>
                </div>
              </div>
              {app.tab === "report" && !wizard.done ? (
                <div className="steps">
                  {["장소", "항목"].map((label, index) => (
                    <div key={label} className={wizard.step === index + 1 ? "on" : wizard.step > index + 1 ? "done" : ""}><i /><span>{index + 1}. {label}</span></div>
                  ))}
                </div>
              ) : null}
            </>
          )}
        </div>
      </header>

      {app.busy ? <p className="px-4 pt-3 text-sm text-primary">{app.busy}</p> : null}
      {compressing ? <p className="px-4 pt-2 text-sm text-primary">사진 줄이는 중</p> : null}
      {app.error ? (
        <p className="mx-4 mt-3 rounded-xl bg-[var(--red-bg)] px-3 py-2 text-sm text-[var(--red-tx)]" role="alert">
          {app.error}
          <button className="ml-2 underline" onClick={app.clearError}>닫기</button>
        </p>
      ) : null}
      <main className="wrap">
        {!app.checkerName && !app.adminMode ? (
          <NameGate onPick={() => setNameOpen(true)} />
        ) : app.tab === "home" ? (
          <Home
            viewAs={viewAs}
            onEndView={() => {
              setViewAs("");
              setPinOpen(true);
            }}
            onCheck={() => app.setTab("check")}
            onReport={() => {
              setWizard(emptyWizard());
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
            <p className="text-3xl">🔐</p>
            <p className="mt-2 font-semibold">관리자 모드에서만 볼 수 있어요</p>
            <p className="mt-1 text-sm text-muted-foreground">🔐 버튼으로 관리자 모드에 들어오세요.</p>
            <Button className="mt-4" onClick={() => setPinOpen(true)}>🔐 관리자 모드로</Button>
          </section>
        ) : null}

        {app.tab === "admin" && app.adminMode ? (
          <Admin
            adm={adm}
            setAdm={setAdm}
            onEdit={setLocEdit}
            onAdd={() => setLocEdit(blankLocation({ place: "" }))}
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

      <nav className="nav" aria-label="메뉴">
        <div className="nav-in">
          {(
            [
              ["home", "🏠", "홈"],
              ["report", "📝", "신고"],
              ["open", "🛠️", "처리현황"],
              ["dash", "📊", "통계"],
              ["admin", "⚙️", "관리"],
            ] as const
          ).filter(([id]) => app.adminMode || (id !== "dash" && id !== "admin")).map(([id, icon, label]) => (
            <button
              key={id}
              type="button"
              className={app.tab === id ? "on" : ""}
              onClick={() => {
                if (id === "report") setWizard(emptyWizard());
                app.setTab(id);
              }}
            >
              <i>{icon}</i>
              {label}
              {id === "open" && !app.adminMode && open.length ? <span className="cnt">{open.some((row) => row.due && row.due < localDay(new Date().toISOString())) ? open.filter((row) => row.due && row.due < localDay(new Date().toISOString())).length : open.length}</span> : null}
            </button>
          ))}
        </div>
      </nav>

      <Modal open={Boolean(ask)} title={ask?.title || ""} onClose={() => setAsk(null)}>
        <p className="whitespace-pre-wrap">{ask?.msg}</p>
        <div className="btns">
          <button className="btn ghost" type="button" onClick={() => setAsk(null)}>취소</button>
          <button
            className="btn"
            type="button"
            onClick={() => {
              const run = ask?.run;
              setAsk(null);
              run?.();
            }}
          >
            {ask?.ok || "확인"}
          </button>
        </div>
      </Modal>

      <ManualSheet open={manualOpen} admin={app.adminMode} onClose={() => setManualOpen(false)} />
      <GuideSheet open={guideBrowse} browse title="점검 안내" onClose={() => setGuideBrowse(false)} />
      <Modal open={qrOpen} title="선생님 초대 QR" onClose={() => setQrOpen(false)}>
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
      <Modal open={pinOpen} title={app.adminMode ? "관리자 모드" : "관리자 모드로 전환"} onClose={() => setPinOpen(false)}>
        <PinBox
          owner={owner}
          onClose={() => setPinOpen(false)}
        />
      </Modal>
      <Modal open={nameOpen} title="이름 고르기" onClose={() => setNameOpen(false)}>
        <NamePick onDone={() => setNameOpen(false)} />
      </Modal>
      <Modal open={Boolean(locEdit)} title={locEdit?.id ? "장소 수정" : "장소 추가"} onClose={() => setLocEdit(null)}>
        {locEdit ? <LocForm initial={locEdit} onClose={() => setLocEdit(null)} /> : null}
      </Modal>
    </div>
  );
}

function headerCopy(tab: Tab, school: string, year: string, wizard: Wizard, openCount: number, mineOpen: number, statMonth: string) {
  const [statYear, statMon] = statMonth.split("-");
  if (tab === "report") return { small: wizard.done ? "점검 완료" : "이번 달 점검", title: wizard.done ? "제출했어요" : wizard.step === 1 ? "어디를 점검하나요?" : "항목을 점검해 주세요" };
  if (tab === "check") return { small: `${school} · ${year}`, title: "내 점검 목록" };
  if (tab === "open") return { small: `미처리 ${openCount}건 · 내 담당 ${mineOpen}건`, title: "처리 현황" };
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

function adminWhoLabel(name: string, email: string, adminEmail: string) {
  const owner = email && adminEmail && email.toLowerCase() === adminEmail.toLowerCase();
  return `${name}${owner ? " (앱 소유자)" : ""}`;
}

function myLocationIds(locations: Location[], name: string, email: string) {
  const today = localDay(new Date().toISOString());
  return locations
    .filter((loc) => loc.active)
    .filter((loc) => {
      const deputy = deputyActive(loc, today);
      if (deputy) return loc.deputy === name || loc.deputyEmail.toLowerCase() === email.toLowerCase();
      return loc.owner === name || (loc.ownerEmail && loc.ownerEmail.toLowerCase() === email.toLowerCase());
    })
    .map((loc) => loc.id);
}

function isBanned(records: Fault[], loc: Location) {
  const name = locText(loc);
  return records.some((fault) => {
    if (!fault.urgent || fault.test) return false;
    if (fault.status !== "접수" && fault.status !== "수리중") return false;
    return fault.locId === loc.id || fault.location === name || (loc.place && fault.location.endsWith(loc.place));
  });
}

function lateCount(locations: Location[], records: Fault[], checkDay: number, mine: string[], admin: boolean) {
  const scope = locations.filter((loc) => loc.active && (admin || mine.includes(loc.id)));
  return scope.filter((loc) => placeCycle(loc, records, checkDay).state === "over").length;
}

function pct(locations: Location[], records: Fault[], checkDay: number, mine: string[], admin: boolean) {
  const scope = locations.filter((loc) => loc.active && (admin || mine.includes(loc.id)));
  if (!scope.length) return 0;
  const done = scope.filter((loc) => placeCycle(loc, records, checkDay).state === "done").length;
  return Math.round((done * 100) / scope.length);
}

function NameGate({ onPick }: { onPick: () => void }) {
  return (
    <section className="rounded-2xl bg-card p-6 text-center shadow-sm">
      <p className="text-3xl">🛡️</p>
      <h2 className="mt-2 text-lg font-semibold">안녕하세요, 선생님! 👋</h2>
      <p className="mt-2 text-sm text-muted-foreground">이름과 휴대폰 뒷자리 4개만 넣으면 내 점검 장소가 바로 나와요.</p>
      <Button className="mt-4" onClick={onPick}>내 점검 시작하기</Button>
    </section>
  );
}

function NamePick({ onDone }: { onDone: () => void }) {
  const app = useApp();
  const [name, setName] = useState(app.checkerName);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const people = app.people.filter((p) => p.name);
  const pinMode = app.settings?.authMode === "pin";
  return (
    <div>
      <p className="text-muted-foreground">한 번 확인하면 이 기기에서 30일 동안 기억해요.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {people.map((p) => (
          <button key={p.name} className={`rounded-full border px-3 py-1 ${name === p.name ? "border-primary bg-accent" : ""}`} onClick={() => setName(p.name)}>
            {p.name}
          </button>
        ))}
      </div>
      <Input className="mt-3" inputMode="numeric" maxLength={4} placeholder={pinMode ? "확인 번호" : "뒷자리 4개"} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 4))} aria-label={pinMode ? "확인 번호 4자리" : "휴대폰 뒷자리 4개"} />
      {msg ? <p className="mt-2 text-destructive">{msg}</p> : null}
      <Button
        className="mt-3 w-full"
        onClick={() => {
          const person = people.find((p) => p.name === name);
          if (!person) return setMsg("내 이름을 눌러 주세요");
          if (!/^\d{4}$/.test(code)) return setMsg("숫자 4자리를 넣어 주세요");
          const ok = pinMode ? false : phoneTail(person.phone) === code || (!person.phone && code === "1234");
          if (!ok && pinMode) {
            void verifyPin(person, code, app.demo ? "demo" : app.connection?.spreadsheetId || "").then((good) => {
              if (!good) setMsg("확인 번호가 맞지 않아요");
              else {
                app.setChecker(person.name);
                onDone();
              }
            });
            return;
          }
          if (!ok) return setMsg(pinMode ? "확인 번호가 맞지 않아요" : "뒷자리가 맞지 않아요");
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
  const mine = app.locations.filter((loc) => myLocationIds(app.locations, app.checkerName, app.user?.email || "").includes(loc.id));
  const left = mine.filter((loc) => placeCycle(loc, app.records, settings.checkDay).state !== "done");
  const openMine = app.records.filter((r) => (r.status === "접수" || r.status === "수리중") && !r.test && (r.owner === app.checkerName || r.ownerEmail === app.user?.email)).length;
  const banned = app.locations.filter((loc) => app.records.some((row) => row.locId === loc.id && row.urgent && !row.test && (row.status === "접수" || row.status === "수리중")));
  const link = app.connection ? inviteUrl(app.connection) : "";
  return (
    <div>
      {viewAs ? (
        <div className="alert" style={{ background: "var(--orange-bg)", color: "var(--orange-tx)" }}>
          <span className="em">👀</span>
          <div>선생님 화면으로 보는 중 · {viewAs} <button className="linkb" type="button" onClick={onEndView}>관리자로 돌아가기</button></div>
        </div>
      ) : null}
      {banned.length ? (
        <div className="alert red"><span className="em">🚫</span><div>사용 금지 장소 {banned.length}곳 · {banned.map((loc) => locText(loc)).join(", ")}<br /><small style={{ fontWeight: 500 }}>긴급 수리가 끝날 때까지 학생 출입을 막아 주세요.</small></div></div>
      ) : null}
      <div className="two-col">
        <div className="col">
          <div className="acts">
            <button className="act" type="button" onClick={onCheck}>
              <span className="ic green">✅</span>
              <span className="tx"><b>내 점검 목록</b><small>{mine.length ? `내 장소 ${mine.length - left.length}/${mine.length} 완료${left.length ? ` · ${left.length}곳 남음` : " 👍"}` : "담당 장소가 아직 없어요"}</small></span>
              {left.length ? <span className="cnt">{left.length}</span> : null}
              <span className="go">›</span>
            </button>
            <button className="act primary" type="button" onClick={onReport}>
              <span className="ic">🚨</span>
              <span className="tx"><b>고장 신고하기</b><small>사진 한 장이면 끝 · 30초</small></span>
              <span className="go">›</span>
            </button>
            <button className="act" type="button" onClick={onMine}>
              <span className="ic orange">🧰</span>
              <span className="tx"><b>내 처리할 일</b><small>{openMine ? `내가 맡은 고장 ${openMine}건` : "맡은 고장이 없어요 👍"}</small></span>
              {openMine ? <span className="cnt">{openMine}</span> : null}
              <span className="go">›</span>
            </button>
          </div>
          {app.adminMode && link ? (
            <div className="share">
              <button type="button" onClick={onQr}>🔳 QR 보여주기</button>
              <button type="button" onClick={() => void navigator.clipboard.writeText(`${settings.schoolName} 안전점검\n${link}`)}>🔗 메신저용 링크 복사</button>
            </div>
          ) : null}
        </div>
        <div className="col">
          <div className="sec-t">👤 {mine.length && app.checkerName ? `${app.checkerName} 선생님 담당` : "내 담당 장소"} <small><button className="linkb" type="button" onClick={onSwitch}>{mine.length && app.checkerName ? "🔄 다른 사람으로 접속" : "이름 고르기"}</button></small></div>
          <div className="card" style={{ padding: "4px 14px" }}>
            {mine.length ? mine.slice(0, 6).map((loc) => <PlaceRow key={loc.id} loc={loc} onOk={onOk} onBad={onBad} />) : <div className="empty" style={{ padding: "18px 6px" }}><div className="art">🗂️</div>이름을 고르면 내 담당 장소만 먼저 보여 드려요.</div>}
          </div>
          {left.length ? <p className="note">남은 {left.length}곳은 장소마다 [점검]에서 항목을 골라 제출해요.</p> : null}
        </div>
      </div>
      <div className="manrow">
        <button className="manb" type="button" onClick={onManual}>📖 사용설명서</button>
        <button className="manb" type="button" onClick={onGuide}>📖 점검 안내</button>
      </div>
    </div>
  );
}

function PlaceRow({ loc, onOk, onBad }: { loc: Location; onOk: (id: string) => void; onBad: (id: string) => void }) {
  const app = useApp();
  const st = placeCycle(loc, app.records, app.settings?.checkDay || 4);
  const done = st.state === "done";
  const banned = isBanned(app.records, loc);
  return (
    <div className={`row prow st-${st.state}`}>
      <div className="nm">{banned ? "🚫 " : ""}{loc.type === "교외" ? "🌳" : "📍"} {locText(loc)}
        <small>{[st.period, done ? `${localDay(st.last).slice(5).replace("-", "/")} ${st.lastBy}` : "아직 기록 없음"].filter(Boolean).join(" · ")}</small>
        <div className="pills">
          {done ? <span className="pill ok">{st.lastBad ? "✅ 점검·이상있음" : "✅ 완료"}</span> : st.state === "over" ? <span className="pill red">⏰ {-st.dday}일 지남</span> : st.state === "soon" ? <span className="pill bad">{st.dday === 0 ? "🔔 오늘까지" : `🔔 D-${st.dday}`}</span> : <span className="pill gray">D-{st.dday}</span>}
          <span className="pill m">{cycleIcon(st.cycle)} {st.cycle}</span>
          {loc.fields ? <span className="pill gray">{loc.fields}</span> : null}
        </div>
      </div>
      <div className="acts2 v">
        {done ? null : <button className="mini ok" type="button" data-ok={loc.id} disabled={Boolean(app.busy)} onClick={() => onOk(loc.id)}>점검</button>}
        <button className="mini bad" type="button" onClick={() => onBad(loc.id)}>⚠️ 이상있음</button>
      </div>
    </div>
  );
}

function CheckList({ onPick, onOk, onBad }: { onPick: () => void; onOk: (id: string) => void; onBad: (id: string) => void }) {
  const app = useApp();
  const mine = app.locations.filter((loc) => myLocationIds(app.locations, app.checkerName, app.user?.email || "").includes(loc.id));
  const left = mine.filter((loc) => placeCycle(loc, app.records, app.settings?.checkDay || 4).state !== "done");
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
          <div className="art">🗂️</div>
          <b>담당 장소가 아직 없어요</b>
          고장은 [신고]에서 어느 장소든 고를 수 있어요.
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
          <div className="note" style={{ textAlign: "center" }}>🎉 이번 주기 내 장소 점검을 모두 마쳤어요!</div>
        )}
      </section>
      <div className="sec-t">📌 내 담당 장소</div>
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
    const status = placeCycle(loc, app.records, checkDay);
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
            ["over", "지연"],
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
      <p className="note">목록에 없는 장소는 [고장 신고하기]에서 직접 입력한 뒤, 관리자가 장소를 만들면 항목 점검을 할 수 있어요.</p>
    </section>
  );
}

function statusBadge(status: string, urgent = false) {
  if (urgent && status !== "완료" && status !== "양호") return "🚨 긴급";
  if (status === "수리중") return "🔧 조치중";
  if (status === "접수") return "📥 접수";
  if (status === "완료") return "✅ 완료";
  if (status === "양호") return "✅ 이상없음";
  return status;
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
  const rows = app.records.filter((r) => r.status === "접수" || r.status === "수리중");
  const today = localDay(new Date().toISOString());
  const list = rows.filter((r) => {
    if (r.test) return false;
    if (method && r.method !== method) return false;
    if (filter === "mine") return r.owner === app.checkerName || r.ownerEmail === app.user?.email;
    if (filter === "over") return Boolean(r.due && r.due < today);
    if (filter === "new") return r.status === "접수";
    if (filter === "rep") return r.status === "수리중";
    if (filter === "urg") return r.urgent;
    return true;
  });
  const current = rows.find((r) => r.id === openId);
  const live = rows.filter((row) => !row.test);
  const counts: Record<OpenFilter, number> = {
    all: live.length,
    mine: live.filter((row) => row.owner === app.checkerName || row.ownerEmail === app.user?.email).length,
    over: live.filter((row) => Boolean(row.due && row.due < today)).length,
    new: live.filter((row) => row.status === "접수").length,
    rep: live.filter((row) => row.status === "수리중").length,
    urg: live.filter((row) => row.urgent).length,
  };
  return (
    <div>
      <div className="tabs" role="tablist">
        {(
          [
            ["all", "전체"],
            ["mine", "👤 내 담당"],
            ["over", "⏰ 기한 지남"],
            ["new", "📥 접수"],
            ["rep", "🔧 조치중"],
            ["urg", "🚨 긴급"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>{label} <span className="n">{counts[id]}</span></button>
        ))}
      </div>
      <div className="tabs sm">
        <button type="button" className={method === "" ? "on" : ""} onClick={() => setMethod("")}>조치방법 전체</button>
        {METHODS.map((item) => (
          <button key={item} type="button" className={method === item ? "on" : ""} onClick={() => setMethod(item)}>{item}</button>
        ))}
      </div>
      <div className="olist">
        {list.map((r) => {
          const days = r.due ? Math.round((Date.parse(r.due) - Date.parse(today)) / 86400000) : null;
          return (
            <button key={r.id} type="button" className={`oc${r.urgent ? " urgent" : ""}`} onClick={() => setOpenId(r.id)}>
              {r.beforeUrl ? <img className="th" src={r.beforeUrl} alt="" /> : <span className="th">{FIELD_ICON[r.field] || "📌"}</span>}
              <span className="bd">
                <span className="t">{r.etc || r.item}</span>
                <span className="m">📍 {r.location} · 담당 {r.owner || "-"}</span>
                <span className="pills">
                  {r.urgent ? <span className="pill urg">긴급</span> : null}
                  <span className={`pill ${r.status === "수리중" ? "rep" : "new"}`}>{statusBadge(r.status, false)}</span>
                  {days === null ? <span className="pill gray">기한 없음</span> : days < 0 || days === 0 ? <span className="pill red">{days < 0 ? `⏰ ${-days}일 지남` : "⏰ 오늘 마감"}</span> : days <= 7 ? <span className="pill bad">D-{days}</span> : <span className="pill gray">D-{days}</span>}
                  {r.method ? <span className="pill m">{r.method}</span> : null}
                </span>
              </span>
            </button>
          );
        })}
        {!list.length ? <div className="empty"><div className="art">🎉</div>처리할 고장이 없어요!<br />모든 시설이 안전하게 관리되고 있어요.</div> : null}
      </div>
      {current ? (
        <div className="sheet-bg" onClick={() => setOpenId(null)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label={current.etc || current.item} onClick={(event) => event.stopPropagation()}>
            <h3>
              {FIELD_ICON[current.field] || ""} {current.etc || current.item}
              <button className="xbtn" type="button" aria-label="닫기" onClick={() => setOpenId(null)}>✕</button>
            </h3>
            <FaultDetail row={current} compressing={compressing} setCompressing={setCompressing} onClose={() => setOpenId(null)} />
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
  const duePill = days === null ? "기한 없음" : days < 0 ? `⏰ ${-days}일 지남` : days === 0 ? "⏰ 오늘 마감" : `D-${days}`;
  return (
    <div>
      <div className="pills">
        {row.urgent ? <span className="pill urg">🚨 긴급·사용 금지</span> : null}
        <span className={`pill ${row.status === "수리중" ? "rep" : "new"}`}>{statusBadge(row.status, false)}</span>
        <span className={`pill ${days !== null && days <= 0 ? "red" : "gray"}`}>{duePill}</span>
      </div>
      <div className="kv">
        <div><b>위치</b> {row.location}</div>
        <div><b>분야</b> {row.field}</div>
        <div><b>담당자</b> {row.owner || "-"}</div>
        <div><b>조치기한</b> {row.due || "-"}</div>
        <div><b>신고</b> {formatWhen(row.at)} · {row.checker}</div>
        {row.memo ? <div><b>메모</b> {row.memo}</div> : null}
      </div>
      <div className="pair">
        <figure>
          <div className="ph">{row.beforeUrl ? <img src={row.beforeUrl} alt="조치 전" /> : "사진 없음"}</div>
          조치 전
        </figure>
        <figure>
          <label className="ph">
            {thumb ? <img src={thumb} alt="조치 후" /> : "📷 조치 후 사진 찍기"}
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
      <Field label="진행·조치 내용">
        <TextArea placeholder="예: 업체 연락함 / 소화기 교체 완료" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="조치·수정 내용 (선택)">
        <TextArea rows={3} maxLength={300} placeholder="예: 화장실 세면대 수도꼭지 누수를 수리했습니다." value={fixNote} style={{ minHeight: "4.6rem" }} onChange={(e) => setFixNote(e.target.value.slice(0, 300))} />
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
      {row.status !== "수리중" ? (
        <Button className="mt-2 w-full" variant="outline" disabled={Boolean(app.busy)} onClick={() => void app.updateFault(row.id, { status: "수리중", note, fixNote, plan, stamp: "" }).then(onClose)}>
          🔧 조치중으로 바꾸기
        </Button>
      ) : null}
      <button className="btn green" type="button" disabled={!after || compressing || Boolean(app.busy)} onClick={() => void app.updateFault(row.id, { status: "완료", note, fixNote, plan, after, stamp: `조치 후 · ${todayStamp()} · ${row.location}` }).then(onClose)}>
        {after ? "✅ 조치 완료" : "조치 후 사진을 찍으면 완료할 수 있어요"}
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
  const [frameH, setFrameH] = useState(1200);
  const [fit, setFit] = useState(1);
  const [zoom, setZoom] = useState<number | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const readPhoto = useRef(app.readPhoto);
  readPhoto.current = app.readPhoto;
  const result = useMemo(() => buildMonthResult({
    school: settings.schoolName,
    ym,
    locations: app.locations,
    records: app.records,
    checklists: app.checklists,
    author: app.checkerName || app.user?.name || "",
    officerName: settings.officerName,
    officerTitle: settings.officerTitle,
    today: localDay(new Date().toISOString()),
  }), [app.checklists, app.checkerName, app.locations, app.records, app.user?.name, settings.officerName, settings.officerTitle, settings.schoolName, ym]);
  const body = useMemo(() => buildGian(result, settings.office || "", { monthly }), [monthly, result, settings.office]);
  const shown = zoom ?? fit;
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setFit(Math.max(0.3, Math.min(1, (el.clientWidth - 12) / 794)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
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
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !html) return;
    const measure = () => {
      const doc = frame.contentDocument;
      const height = Math.max(doc?.body?.scrollHeight || 0, doc?.documentElement?.scrollHeight || 0);
      if (height > 200) setFrameH(height);
    };
    frame.addEventListener("load", measure);
    measure();
    return () => frame.removeEventListener("load", measure);
  }, [html]);
  function chooseMonthly(next: boolean) {
    setMonthly(next);
    writeMonthlyChoice(next);
  }
  function nudge(dir: number) {
    const next = Math.min(2, Math.max(0.35, Math.round((shown + dir * 0.15) * 100) / 100));
    setZoom(next);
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
    <div role="dialog" aria-labelledby="month-report-title" style={{ position: "fixed", inset: 0, zIndex: 70, display: "flex", flexDirection: "column", background: "#e8edf7", overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", background: "var(--card)" }}>
        <b id="month-report-title" style={{ flex: 1, minWidth: 0 }}>{label} 점검 총괄표</b>
        <button type="button" className="mini" onClick={onClose}>닫기</button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "0 12px 8px", background: "var(--card)" }}>
        <button className="btn" type="button" style={{ flex: "1 1 140px" }} disabled={Boolean(busy)} onClick={() => void save("summary")}>PDF 내려받기</button>
        <button className="btn ghost" type="button" style={{ flex: "1 1 180px" }} onClick={() => setView((current) => current === "gian" ? "summary" : "gian")}>기안문 보기/내려받기</button>
        <button className="mini" type="button" onClick={() => setZoom(null)}>맞춤</button>
        <button className="mini" type="button" aria-label="축소" onClick={() => nudge(-1)}>축소</button>
        <button className="mini" type="button" aria-label="확대" onClick={() => nudge(1)}>확대</button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, padding: "8px 12px", background: "var(--card)", borderTop: "1px solid var(--line2)" }}>
        <label className="note" style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44, margin: 0 }}>
          <input type="checkbox" checked={monthly} aria-label="월간보고서도 붙임에 포함" onChange={(event) => chooseMonthly(event.target.checked)} />
          월간보고서도 붙임에 포함
        </label>
        <label className="note" style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44, margin: 0 }}>
          <input type="checkbox" checked={photos} onChange={(event) => setPhotos(event.target.checked)} />
          사진 축소본 넣기
        </label>
        {monthly ? (
          <>
            <button className="mini" type="button" disabled={Boolean(busy)} onClick={() => void save("month")}>월간보고서 PDF</button>
            <button className="mini" type="button" disabled={Boolean(busy)} onClick={() => void save("both")}>한 번에 받기</button>
          </>
        ) : null}
      </div>
      {view === "gian" ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "8px 12px", background: "#f8fafc" }}>
          <button className="mini" type="button" disabled={Boolean(busy)} onClick={() => void save("gian")}>기안문 PDF 내려받기</button>
          <button className="mini" type="button" onClick={() => void navigator.clipboard.writeText(body).then(() => setNote("기안문 본문을 복사했어요."))}>본문 복사</button>
          <span className="note" style={{ margin: 0 }}>{monthly ? "붙임 1. 점검 총괄표, 2. 월간보고서" : "붙임 1. 점검 총괄표"} · 수신 내부결재</span>
        </div>
      ) : null}
      <div ref={stageRef} style={{ flex: 1, minHeight: 0, width: "100%", overflow: "auto" }}>
        {html ? (
          <div style={{ width: Math.ceil(794 * shown), height: Math.ceil(frameH * shown), margin: "8px auto", position: "relative" }}>
            <iframe ref={frameRef} title={view === "gian" ? "기안문 미리보기" : "점검 총괄표 미리보기"} srcDoc={html} style={{ position: "absolute", top: 0, left: 0, width: 794, height: frameH, border: 0, background: "#fff", transform: `scale(${shown})`, transformOrigin: "top left", boxShadow: "0 8px 24px rgba(15,23,42,.12)" }} />
          </div>
        ) : <p className="note" style={{ textAlign: "center" }}>{note || "그리는 중…"}</p>}
      </div>
      {busy || note ? <p className="note" style={{ margin: 0, padding: "6px 12px", background: "var(--card)" }}>{busy || note}</p> : null}
    </div>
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
  const today = localDay(new Date().toISOString());
  const snap = monthSnapshot({ school: settings.schoolName, ym, locations: app.locations, records: app.records, today });
  const overdue = snap.faults.filter((row) => row.due && row.due < today && row.status !== "완료").length;
  const fields = FIELDS.map((field) => ({ field, n: snap.faults.filter((row) => row.field === field).length })).filter((row) => row.n);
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
      <div className="card">
        <label className="note" style={{ display: "block" }}>
          월
          <select aria-label="월" value={ym} onChange={(event) => onYm(event.target.value)} style={{ display: "block", width: "100%", marginTop: 6, minHeight: 44, padding: "8px 12px", borderRadius: 12, border: "1px solid var(--line2)", background: "var(--card)", color: "var(--text)" }}>
            {recentMonths().map((month) => <option key={month} value={month}>{month}</option>)}
          </select>
        </label>
      </div>
      <div className="stats" style={{ marginTop: 12 }}>
        <div className="stat blue"><b>{snap.openFaults}</b><small>미처리</small></div>
        <div className="stat red"><b>{overdue}</b><small>기한 지남</small></div>
        <div className="stat green"><b>{snap.doneFaults}</b><small>{current ? "이번 달 완료" : `${monthNo}월 완료`}</small></div>
      </div>
      <div className="card" style={{ marginTop: 12 }}>
        <h4>{snap.label} 점검 결과</h4>
        <div className="donut">
          <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden>
            <circle cx="44" cy="44" r="34" fill="none" stroke="var(--gray-bg)" strokeWidth="10" />
            <circle cx="44" cy="44" r="34" fill="none" stroke="var(--green)" strokeWidth="10" strokeDasharray={`${arc} ${circ}`} strokeLinecap="round" transform="rotate(-90 44 44)" />
            <text x="44" y="49" textAnchor="middle" fontSize="18" fontWeight="800" fill="var(--text)">{snap.completionPct}%</text>
          </svg>
          <div className="tx"><b>{snap.checkedPlaces}/{snap.activePlaces}곳</b><small>점검한 활성 장소</small>
            <div className="pills">
              <span className="pill bad">이상발견 {snap.badPlaces}</span>
              <span className="pill ok">조치 완료 {snap.doneFaults}</span>
              <span className="pill new">미조치 {snap.openFaults}</span>
              <span className="pill gray">미점검 장소 {snap.missedPlaces}</span>
            </div>
          </div>
        </div>
      </div>
      <div className="card"><h4>장소별 점검 현황 <small>문제 장소 먼저</small></h4>
        {snap.places.map((row) => {
          const loc = app.locations.find((item) => item.id === row.locId);
          const banned = loc ? isBanned(app.records, loc) : false;
          const fault = snap.faults.find((item) => item.locId === row.locId);
          const status = fault ? (fault.status === "수리중" ? "조치중" : fault.status) : "";
          const note = placeFixNote(app.records, app.checklists, row.locId, ym);
          return (
          <div key={row.locId} className="row">
            <div className="nm">{banned ? "🚫 " : ""}{row.name}<small>담당 {row.owner}{fault ? ` · ${status}${fault.doneNote ? ` · ${fault.doneNote}` : ""}` : ""}</small>{note ? <PlaceNote text={note} /> : null}</div>
            {row.result === "이상없음" ? <span className="pill ok">✅ 이상없음</span> : row.result === "이상발견" ? <span className="pill bad">⚠️ 이상발견</span> : <span className="pill gray">⬜ 미점검</span>}
          </div>
          );
        })}
      </div>
      <details className="card">
        <summary style={{ fontWeight: 800, cursor: "pointer" }}>미점검 장소·담당자</summary>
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
          <div key={row.field} className="hb"><span>{FIELD_ICON[row.field] || ""} {row.field}</span><div className="b"><i style={{ width: `${(row.n / maxField) * 100}%` }} /></div><span className="v">{row.n}건</span></div>
        )) : <div className="empty" style={{ padding: 12 }}>이 달 고장 기록이 없어요.</div>}
      </div>
      <ChecklistBoard ym={ym} label={snap.label} />
      <button className="btn" type="button" onClick={() => setFlow(true)}>📋 점검 총괄표 만들기</button>
      <div className="card" style={{ marginTop: 12 }}><h4>🔁 반복 발생 <small>최근 6개월 · 2회 이상</small></h4>
        {repeatRows.length ? repeatRows.map(([name, count]) => (
          <div key={name} className="row"><div className="nm">{name}</div><span className="pill red">{count}회</span></div>
        )) : <div className="empty" style={{ padding: 14 }}><div className="art" style={{ fontSize: 36 }}>👏</div>최근 6개월 동안 반복된 고장이 없어요.</div>}
      </div>
      <div className="card"><h4>🗓 다가오는 점검</h4>
        {app.legal.map((item) => (
          <div key={item.name} className="row"><div className="nm">{item.name}</div><span className="pill gray">{item.next || "예정일 없음"}</span></div>
        ))}
        {app.legal.some((item) => !item.next) ? <p className="note">법정점검 중 다음 예정일이 비어 있는 항목이 있어요. 설정에서 입력해 주세요.</p> : null}
      </div>
      <div className="btns">
        <button className="btn ghost" type="button" disabled={!app.connection || app.demo} onClick={() => app.connection && window.open(`https://docs.google.com/spreadsheets/d/${app.connection.spreadsheetId}`, "_blank", "noopener")}>📗 구글 시트</button>
        <button className="btn ghost" type="button" onClick={() => document.getElementById("pdf-report")?.scrollIntoView({ behavior: "smooth", block: "start" })}>📄 PDF 보고서</button>
      </div>
      <AdminReports ym={ym} onYm={onYm} />
      {flow ? <MonthReportEntry ym={ym} label={snap.label} onClose={() => setFlow(false)} /> : null}
    </div>
  );
}

function OpsDash() {
  const app = useApp();
  const [view, setView] = useState<"place" | "person">("place");
  const [dfilter, setDfilter] = useState<"todo" | "over" | "done" | "all">("todo");
  const [note, setNote] = useState("");
  const settings = app.settings!;
  const today = localDay(new Date().toISOString());
  const active = app.locations.filter((loc) => loc.active);
  const states = active.map((loc) => ({ loc, st: placeCycle(loc, app.records, settings.checkDay) }));
  const doneN = states.filter((row) => row.st.state === "done").length;
  const overN = states.filter((row) => row.st.state === "over").length;
  const soonN = states.filter((row) => row.st.state === "soon").length;
  const todoN = states.filter((row) => row.st.state === "todo").length;
  const open = app.records.filter((row) => (row.status === "접수" || row.status === "수리중") && !row.test && row.locId);
  const newN = open.filter((row) => row.status === "접수").length;
  const repairN = open.filter((row) => row.status === "수리중").length;
  const doneRepairs = app.records.filter((row) => row.status === "완료" && !row.test).length;
  const unchecked = states.filter((row) => row.st.state !== "done");
  const reminder = [`${settings.schoolName} 안전점검`, "이번 주기에 아직 점검하지 않은 장소예요.", ...unchecked.map((row) => `• ${locText(row.loc)} (${row.loc.owner || "미지정"})`)].join("\n");
  const filters: { id: "todo" | "over" | "done" | "all"; label: string; test: (st: CycleState) => boolean }[] = [
    { id: "todo", label: "미점검", test: (st) => st !== "done" },
    { id: "over", label: "⏰ 지연", test: (st) => st === "over" },
    { id: "done", label: "✅ 완료", test: (st) => st === "done" },
    { id: "all", label: "전체", test: () => true },
  ];
  const order: Record<CycleState, number> = { over: 0, soon: 1, todo: 2, done: 3 };
  const shown = states
    .filter((row) => (filters.find((item) => item.id === dfilter) || filters[0]).test(row.st.state))
    .sort((a, b) => order[a.st.state] - order[b.st.state] || a.st.dday - b.st.dday);
  const people = [...new Set(states.map((row) => row.loc.owner || "(담당 미지정)"))].map((name) => {
    const rows = states.filter((row) => (row.loc.owner || "(담당 미지정)") === name);
    return {
      name,
      contact: rows[0]?.loc.ownerEmail || "",
      total: rows.length,
      done: rows.filter((row) => row.st.state === "done").length,
      over: rows.filter((row) => row.st.state === "over").length,
    };
  }).sort((a, b) => b.over - a.over || (b.total - b.done) - (a.total - a.done));
  const free = [...new Set(app.records.filter((row) => !row.locId && row.location).map((row) => row.location))];
  const tests = app.records.filter((row) => row.test);
  const copy = () => void navigator.clipboard.writeText(reminder).then(() => setNote("안내문을 복사했어요."));
  return (
    <div>
      <div className="yrbar">
        <b>{settings.schoolName}</b>
        <span className="yr">{yearLabel(settings.yearMode)}</span>
        <small>{today} 기준</small>
      </div>
      <div className="stats four">
        <div className="stat green"><b>{active.length ? Math.round((doneN * 100) / active.length) : 0}%</b><small>이번 주기 점검</small></div>
        <div className="stat red"><b>{overN}</b><small>지연</small></div>
        <div className="stat orange"><b>{soonN + todoN}</b><small>남은 장소</small></div>
        <div className="stat blue"><b>{open.length}</b><small>미조치</small></div>
      </div>
      <div className="card">
        <h4>점검 현황 <small>{doneN}/{active.length}곳 완료</small></h4>
        <div className="seg">
          <button type="button" className={view === "place" ? "on" : ""} onClick={() => setView("place")}>📍 장소별</button>
          <button type="button" className={view === "person" ? "on" : ""} onClick={() => setView("person")}>👤 담당자별</button>
        </div>
        {view === "place" ? (
          <>
            <div className="tabs sm" style={{ marginTop: 10 }}>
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
                  <div className="nm">{isBanned(app.records, loc) ? "🚫 " : ""}{loc.type === "교외" ? "🌳" : "📍"} {locText(loc)}<small>{loc.owner || "담당 미지정"} · {st.period}{recent}</small>
                    <div className="pills">
                      <StatusPill st={st} />
                      <span className="pill m">{cycleIcon(st.cycle)} {st.cycle}</span>
                      {openHere ? <span className="pill rep">🛠 미조치 {openHere}</span> : null}
                    </div>
                  </div>
                </div>
              );
            }) : <div className="empty" style={{ padding: 18 }}><div className="art">🎉</div>해당하는 장소가 없어요</div>}
          </>
        ) : (
          <>
            {people.map((person) => (
              <div key={person.name} className="row">
                <div className="nm">{person.name}<small>{person.done}/{person.total}곳 완료{person.over ? <> · <b style={{ color: "var(--red-tx)" }}>지연 {person.over}</b></> : null}{person.contact ? ` · ${person.contact}` : ""}</small>
                  <div className="pbar"><i style={{ width: `${person.total ? Math.round((person.done * 100) / person.total) : 0}%` }} /></div>
                </div>
                {person.done < person.total ? <button className="mini" type="button" onClick={copy}>💬 알림</button> : <span className="pill ok">완료</span>}
              </div>
            ))}
            <div className="note">담당자를 정하지 않은 장소는 ‘(담당 미지정)’으로 묶여요.</div>
          </>
        )}
        <button className="btn soft" type="button" onClick={copy}>💬 미점검 알림 문구 복사 (메신저용)</button>
        {note ? <p className="note">{note}</p> : null}
      </div>
      <div className="card">
        <h4>🛠 조치 현황 <small>접수 → 조치중 → 완료</small></h4>
        <div className="flow">
          <div><b>{newN}</b>📥 접수</div><i>›</i>
          <div><b>{repairN}</b>🔧 조치중</div><i>›</i>
          <div className="ok"><b>{doneRepairs}</b>✅ 완료<small>{yearLabel(settings.yearMode)}</small></div>
        </div>
        {open.length ? open.map((row) => (
          <div key={row.id} className="row">
            <div className="nm">{row.urgent ? "🚨 " : ""}{row.location} · {row.etc || row.item}<small>{statusBadge(row.status, row.urgent)}</small></div>
            <span className="pills">
              {row.status === "접수" ? <button className="mini" type="button" onClick={() => void app.updateFault(row.id, { status: "수리중", note: row.doneNote, stamp: "" })}>조치중</button> : null}
              <button className="mini" type="button" onClick={() => { if (window.confirm("사진 없이 관리자 확인으로 완료할까요?")) void app.updateFault(row.id, { status: "완료", note: row.doneNote || "관리자 화면에서 완료", stamp: "" }); }}>완료</button>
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
  if (st.state === "done") return <span className="pill ok">✅ {st.lastBad ? "점검·이상있음" : "완료"}</span>;
  if (st.state === "over") return <span className="pill red">⏰ {-st.dday}일 지남</span>;
  if (st.state === "soon") return <span className="pill bad">{st.dday === 0 ? "🔔 오늘까지" : `🔔 D-${st.dday}`}</span>;
  return <span className="pill gray">D-{st.dday}</span>;
}

function cycleIcon(cycle: string) {
  return ({ 매일: "📆", 주간: "🗓", 월간: "📅", 분기: "🧭", 반기: "🌗", 연간: "🎓" } as Record<string, string>)[cycle] || "";
}

function Admin({
  adm,
  setAdm,
  onEdit,
  onAdd,
  onViewAs,
  onManual,
  onGuide,
}: {
  adm: "dash" | "places" | "set";
  setAdm: (v: "dash" | "places" | "set") => void;
  onEdit: (loc: Location) => void;
  onAdd: () => void;
  onViewAs: (name: string) => void;
  onManual: () => void;
  onGuide: () => void;
}) {
  const app = useApp();
  return (
    <div>
      <div className="admbar">
        <span>🔓 관리자 모드 · {adminWhoLabel(app.checkerName || app.user?.name || "", app.user?.email || "", app.settings?.adminEmail || "")}</span>
        <div className="admbtns">
          <button className="mini" type="button" onClick={onManual}>📖 사용설명서</button>
          <button className="mini" type="button" onClick={onGuide}>점검 안내</button>
          <button className="mini" type="button" onClick={app.leaveAdmin}>👤 담당자 모드로 돌아가기</button>
        </div>
      </div>
      <div className="tabs atabs">
        {(
          [
            ["dash", "📊 현황"],
            ["places", "📍 장소·담당자"],
            ["set", "⚙️ 설정"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" className={adm === id ? "on" : ""} onClick={() => setAdm(id)}>{label}</button>
        ))}
      </div>
      {adm === "dash" ? <OpsDash /> : null}
      {adm === "places" ? <PlacesAdmin onEdit={onEdit} onAdd={onAdd} /> : null}
      {adm === "set" ? <SettingsAdmin onViewAs={onViewAs} /> : null}
      <div className="mt-4 space-y-2 text-center text-sm">
        <button className="linkb" type="button" onClick={onManual}>📖 사용설명서</button>
        <span className="mx-2 text-muted-foreground">·</span>
        <button className="linkb" type="button" onClick={onGuide}>점검 안내</button>
        <LegalLinks />
      </div>
    </div>
  );
}

function PlacesAdmin({ onEdit, onAdd }: { onEdit: (loc: Location) => void; onAdd: () => void }) {
  const app = useApp();
  const [coMail, setCoMail] = useState(Boolean(app.settings?.coMail));
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"on" | "off">("on");
  const shown = app.locations.filter((loc) => (activeTab === "on" ? loc.active : !loc.active) && (!query.trim() || `${locText(loc)} ${loc.owner}`.includes(query.trim())));
  const buildings = [...new Set(shown.map((loc) => (loc.type === "교외" ? "🌳 교외" : `🏢 ${loc.building || "기타"}`)))];
  const free = [...new Set(app.records.filter((row) => !row.locId && row.location).map((row) => row.location))];
  const using = app.locations.filter((loc) => loc.active).length;
  return (
    <div>
      <section className="card">
        <h4>👥 담당자 · 공동관리자 <small>{app.people.filter((person) => person.coAdmin).length}명 지정</small></h4>
        <p className="note">
          ① 선생님 옆 공동관리자를 체크해요. ② 그 선생님이 이름 확인 뒤 🔐에서 처음 비밀번호 1234로 들어와요. ③ 들어온 뒤 내 PIN으로 바꾸면 본인 PIN으로 들어와요. PIN을 잊었으면 PIN 초기화를 눌러 주세요.
        </p>
        <label className="chk">
          <input
            type="checkbox"
            checked={coMail}
            disabled={Boolean(app.busy)}
            onChange={(e) => {
              setCoMail(e.target.checked);
              void app.saveSchoolSettings({ coMail: e.target.checked });
            }}
          />
          공동관리자도 관리자 메일 받기 (메일은 이 앱이 보내지 않아요)
        </label>
        {app.people.map((p) => (
          <div key={p.name} className="row">
            <div className="nm">{p.name}<small>{p.email || "메일 없음"}{p.coAdmin ? (p.pinHash ? " · PIN 있음" : " · 초기 PIN(1234)") : ""}</small></div>
            <label className="chk"><input type="checkbox" checked={p.coAdmin} disabled={Boolean(app.busy)} onChange={(e) => void app.savePeople(app.people.map((row) => row.name === p.name ? { ...row, coAdmin: e.target.checked } : row))} /> 공동관리자</label>
            {p.coAdmin ? <button className="mini" type="button" disabled={Boolean(app.busy)} onClick={() => void app.savePeople(app.people.map((row) => row.name === p.name ? { ...row, pinHash: "" } : row))}>PIN 초기화</button> : null}
          </div>
        ))}
      </section>
      <PlaceImport />
      <section className="card">
        <h4>📍 점검 장소 <small>{using}곳 사용 중</small></h4>
        <div className="srch"><input type="search" value={query} placeholder="장소·담당자 검색" aria-label="장소 검색" onChange={(event) => setQuery(event.target.value)} /></div>
        <div className="tabs sm" style={{ marginTop: 10 }}>
          <button type="button" className={activeTab === "on" ? "on" : ""} onClick={() => setActiveTab("on")}>사용 중 {using}</button>
          <button type="button" className={activeTab === "off" ? "on" : ""} onClick={() => setActiveTab("off")}>사용 안 함 {app.locations.length - using}</button>
        </div>
        {buildings.map((building) => {
          const rows = shown.filter((loc) => (loc.type === "교외" ? "🌳 교외" : `🏢 ${loc.building || "기타"}`) === building);
          return (
            <div key={building}>
              <div className="grp-t" style={{ marginTop: 12 }}>{building} · {rows.length}곳</div>
              {rows.map((loc) => (
                <div key={loc.id} className="row">
                  <div className="nm">{[loc.floor, loc.place].filter(Boolean).join(" ") || locText(loc)}<small>{loc.owner ? `👤 ${loc.owner}` : "담당 미지정 (누구나 점검)"} · {loc.id}</small>
                    <div className="pills">
                      <span className="pill m">{cycleIcon(loc.cycle)} {loc.cycle || "월간"}</span>
                      {loc.fields ? <span className="pill gray">{loc.fields}</span> : null}
                      {loc.fav ? <span className="pill new">⭐</span> : null}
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
            <div className="grp-t" style={{ marginTop: 12 }}>✏️ 직접 입력된 장소</div>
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
      <h4>📥 엑셀로 한 번에 등록 <small>선택</small></h4>
      <p className="note">양식에 <b>구역/건물 · 층 · 장소명 · 점검분야 · 점검주기 · 담당자 · 연락/메일 · 비고</b>를 채워 올리면, 바뀌는 내용을 먼저 보여 드려요.</p>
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

function LocForm({ initial, onClose }: { initial: Location; onClose: () => void }) {
  const app = useApp();
  const [loc, setLoc] = useState(initial);
  const [areaTouched, setAreaTouched] = useState(Boolean(initial.guideArea));
  const suggested = suggestGuideArea(`${loc.building} ${loc.place}`);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button type="button" className={`rounded-full px-3 py-1 ${loc.type === "교내" ? "bg-primary text-primary-foreground" : "bg-muted"}`} onClick={() => setLoc({ ...loc, type: "교내" })}>🏫 교내</button>
        <button type="button" className={`rounded-full px-3 py-1 ${loc.type === "교외" ? "bg-primary text-primary-foreground" : "bg-muted"}`} onClick={() => setLoc({ ...loc, type: "교외" })}>🌳 교외</button>
      </div>
      <Field label="구역/건물"><Input value={loc.building} placeholder="예: 본관, 운동장" onChange={(e) => setLoc({ ...loc, building: e.target.value })} /></Field>
      <Field label="층"><Input value={loc.floor} placeholder="예: 2층" onChange={(e) => setLoc({ ...loc, floor: e.target.value })} /></Field>
      <Field label="장소명"><Input value={loc.place} placeholder="예: 과학실" onChange={(e) => {
        const place = e.target.value;
        const nextArea = areaTouched ? loc.guideArea : suggestGuideArea(`${loc.building} ${place}`);
        setLoc({ ...loc, place, guideArea: nextArea });
      }} /></Field>
      <Field label="점검 분야">
        <select className="h-11 w-full rounded-xl border border-border bg-card px-3" aria-label="점검 분야" value={isPlaceGuideId(loc.guideArea) ? loc.guideArea : ""} onChange={(event) => {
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
      <Field label="연락처/메일"><Input value={loc.ownerEmail} onChange={(e) => setLoc({ ...loc, ownerEmail: e.target.value })} /></Field>
      <Field label="점검분야 (여러 개는 · 로)">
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
      <Field label="대리 이메일"><Input value={loc.deputyEmail} onChange={(e) => setLoc({ ...loc, deputyEmail: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="대리 시작"><Input type="date" value={loc.deputyStart} onChange={(e) => setLoc({ ...loc, deputyStart: e.target.value })} /></Field>
        <Field label="대리 종료"><Input type="date" value={loc.deputyEnd} onChange={(e) => setLoc({ ...loc, deputyEnd: e.target.value })} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={loc.fav} onChange={(e) => setLoc({ ...loc, fav: e.target.checked })} /> ⭐ 자주 쓰는 장소 (신고 화면 위쪽)</label>
      <Button className="w-full" disabled={!loc.place.trim() && !loc.building.trim()} onClick={() => void app.saveLocation({ ...loc, place: loc.place.trim(), id: loc.id || "" }).then(onClose)}>저장</Button>
      {loc.id ? (
        <Button variant={loc.active ? "destructive" : "outline"} className="w-full" onClick={() => void app.saveLocation({ ...loc, active: !loc.active }).then(onClose)}>
          {loc.active ? "⏸ 사용 안 함 (기록은 남아요)" : "▶ 다시 사용"}
        </Button>
      ) : null}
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
  const link = app.connection ? inviteUrl(app.connection) : "";
  const hand = app.connection ? handoverUrl(app.connection) : "";
  return (
    <div className="space-y-3">
      <section className="card">
        <h4>🏫 학교 설정</h4>
        <Field label="학교명"><Input maxLength={40} value={school} placeholder="예: 현덕초등학교" onChange={(e) => setSchool(e.target.value)} /></Field>
        <Field label="관할 교육지원청"><Input maxLength={60} value={office} placeholder="경기도평택교육지원청" aria-label="관할 교육지원청" onChange={(e) => setOffice(e.target.value)} /></Field>
        <Field label="안전점검 담당자 이름"><Input maxLength={40} value={officerName} placeholder="예: 김민지" aria-label="안전점검 담당자 이름" onChange={(e) => setOfficerName(e.target.value)} /></Field>
        <Field label="직위"><Input maxLength={20} value={officerTitle} placeholder="예: 보건교사" aria-label="안전점검 담당자 직위" onChange={(e) => setOfficerTitle(e.target.value)} /></Field>
        <p className="note">이름을 적으면 총괄표 작성자와 기안문 담당자에 들어갑니다. 비워 두면 로그인한 이름이나 점검한 선생님 이름을 씁니다.</p>
        <p className="mt-2 text-sm">연도 표시</p>
        <div className="seg">
          <button type="button" className={yearMode !== "cal" ? "on" : ""} onClick={() => setYearMode("school")}>학년도 (3월 시작)</button>
          <button type="button" className={yearMode === "cal" ? "on" : ""} onClick={() => setYearMode("cal")}>연도 (1월 시작)</button>
        </div>
        <p className="note">화면 위쪽, 보고서 제목, PDF 파일 이름에 “{yearLabel(yearMode)}”처럼 들어가요. 바꾸기 전까지 그대로 유지돼요.</p>
        <button className="btn" type="button" onClick={() => void app.saveSchoolSettings({ schoolName: school.trim(), office: office.trim(), officerName: officerName.trim(), officerTitle: officerTitle.trim(), yearMode, checkDay: clamp(checkDay, 1, 28, 4), defaultDueDays: clamp(due, 1, 60, 7), followDays: clamp(follow, 0, 30, 2) })}>학교 설정 저장</button>
        <div className="row" style={{ border: "none", marginTop: 6 }}><div className="nm">🔐 관리자 모드<small>소유자와 공동관리자(장소·담당자 탭에서 지정)만 본인 PIN으로 들어와요. 바꾼 내용은 [관리기록] 탭에 남아요.</small></div><button className="mini" type="button">보기</button></div>
      </section>
      <section className="card">
        <h4>👤 담당자 본인 확인 <small>이름을 고를 때</small></h4>
        <div className="seg">
          <button type="button" className={settings.authMode !== "pin" ? "on" : ""} disabled={Boolean(app.busy)} onClick={() => void app.saveSchoolSettings({ authMode: "phone4" })}>연락처 뒤 4자리</button>
          <button type="button" className={settings.authMode === "pin" ? "on" : ""} disabled={Boolean(app.busy)} onClick={() => void app.saveSchoolSettings({ authMode: "pin" })}>담당자별 PIN</button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">연락처 뒤 4자리: 명단의 연락처로 확인해요(번호는 화면에 보이지 않아요). 담당자별 PIN: 관리자가 발급한 번호로만 확인해요. 공동관리자 처음 비밀번호는 1234입니다.</p>
        <div className="mt-3 space-y-2">
          {app.people.filter((person) => person.coAdmin).map((person) => (
            <div key={person.name} className="flex items-center justify-between text-sm">
              <span>{person.name} · {person.pinHash ? "PIN 있음" : "미발급"}</span>
              <button className="text-primary disabled:opacity-50" disabled={Boolean(app.busy)} onClick={() => {
                const pin = String(1000 + Math.floor(Math.random() * 9000));
                const salt = app.demo ? "demo" : app.connection?.spreadsheetId || "";
                void hashPin(pin, salt).then((pinHash) => {
                  setIssued(`${person.name} PIN ${pin}`);
                  return app.savePeople(app.people.map((row) => row.name === person.name ? { ...row, pinHash } : row));
                });
              }}>PIN 발급</button>
            </div>
          ))}
          {issued ? <p className="text-sm">발급한 번호는 지금만 보여요. {issued}</p> : null}
        </div>
        <p className="mt-3 text-sm font-semibold">담당자 확인 번호</p>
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
        </div>
      </section>
      <section className="card">
        <h4>🧪 점검·시험 <small>개발자·관리자 확인용</small></h4>
        <details className="more">
          <summary>점검일 · 기한 · 재알림</summary>
          <div className="row2">
            <Field label="안전점검의 날"><Input inputMode="numeric" value={checkDay} onChange={(e) => setCheckDay(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
            <Field label="기본 조치기한(일)"><Input inputMode="numeric" value={due} onChange={(e) => setDue(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
          </div>
          <Field label="재알림(일 후)"><Input inputMode="numeric" value={follow} onChange={(e) => setFollow(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
          <button className="btn" type="button" onClick={() => void app.saveSchoolSettings({ schoolName: school.trim(), office: office.trim(), officerName: officerName.trim(), officerTitle: officerTitle.trim(), yearMode, checkDay: clamp(checkDay, 1, 28, 4), defaultDueDays: clamp(due, 1, 60, 7), followDays: clamp(follow, 0, 30, 2) })}>기본 설정 저장</button>
        </details>
        <div className="row" style={{ border: "none" }}>
          <div className="nm">🧪 테스트 모드 {settings.testMode ? <b style={{ color: "var(--red-tx)" }}>켜짐</b> : "꺼짐"}<small>켜 두면 모든 사람의 새 기록이 시험으로 저장돼 통계에서 빠져요.</small></div>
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
        <Field label="새 메일"><Input value={bulkMail} onChange={(event) => setBulkMail(event.target.value)} /></Field>
        <Button className="mt-2" disabled={!bulkFrom.trim() || !bulkTo.trim()} onClick={() => {
          const next = app.locations.map((loc) => loc.owner === bulkFrom.trim() ? { ...loc, owner: bulkTo.trim(), ownerEmail: bulkMail.trim().toLowerCase() || loc.ownerEmail } : loc);
          void app.replaceLocations(next, { op: "replaceOwner" });
        }}>장소 담당자 바꾸기</Button>
      </section>
      <section className="card">
        <h4>법정점검 다음 예정일</h4>
        {app.legal.map((item) => (
          <label key={item.name} className="mt-2 block text-sm">
            {item.name}
            <Input type="date" className="mt-1" value={item.next} onChange={(event) => void app.saveLegal(app.legal.map((row) => row.name === item.name ? { ...row, next: event.target.value } : row))} />
          </label>
        ))}
      </section>
      <section className="card">
        <h4>장소별 QR</h4>
        {app.connection ? app.locations.filter((loc) => loc.active).slice(0, 12).map((loc) => (
          <details key={loc.id} className="border-b py-2 text-sm">
            <summary>{locText(loc)}</summary>
            <QrImage text={placeUrl(app.connection!, loc.id)} label={`${locText(loc)} QR`} />
          </details>
        )) : <p className="mt-2 text-sm text-muted-foreground">연결된 학교 데이터가 있어야 QR을 만들 수 있어요.</p>}
        <Button className="mt-3" variant="outline" disabled={!app.connection || app.demo} onClick={() => app.connection && window.open(`https://docs.google.com/spreadsheets/d/${app.connection.spreadsheetId}`, "_blank", "noopener")}>점검 시트 열기</Button>
      </section>
      <section className="card">
        <h4>사진</h4>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">원래 앱의 미리보기 방식은 셀이미지(권장, 사진은 비공개)와 IMAGE 수식(링크 공개)입니다. 이 웹앱은 시트 칸에 그림을 넣지 못하고, 다른 선생님 화면에서도 보이게 사진마다 링크 읽기 권한을 줍니다. 긴 변 1280px JPEG로 줄인 뒤 올립니다.</p>
        <div className="mt-2 flex gap-2">
          <button className={`rounded-full px-3 py-1 text-sm ${quality === "기본" ? "bg-primary text-primary-foreground" : "bg-muted"}`} onClick={() => setQuality("기본")}>기본</button>
          <button className={`rounded-full px-3 py-1 text-sm ${quality === "선명하게" ? "bg-primary text-primary-foreground" : "bg-muted"}`} onClick={() => setQuality("선명하게")}>선명하게</button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={cleanupOn} onChange={(e) => setCleanupOn(e.target.checked)} />
          {years}년보다 오래된 사진을 휴지통으로 (기본 꺼짐)
        </label>
        <Input className="mt-2" inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value.replace(/\D/g, "").slice(0, 2))} aria-label="사진 보관 년수" />
        <Button className="mt-3" variant="outline" onClick={() => void app.saveSchoolSettings({ photoQuality: quality, cleanupYears: cleanupOn ? clamp(years, 1, 30, 3) : 0, previewMode: "링크" })}>사진 설정 저장</Button>
        <Button className="mt-2" variant="destructive" disabled={!cleanupOn} onClick={() => setConfirmClean(true)}>오래된 사진 휴지통으로</Button>
      </section>
      <section className="card">
        <h4>선생님 초대</h4>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">선생님은 점검 시트만 한 번 고릅니다. 사진은 각자 드라이브의 안전점검사진 폴더에 올라가고, 관리자 시트에 주소가 남습니다.</p>
        {link ? (
          <>
            <Input className="mt-2" readOnly value={link} aria-label="초대 주소" />
            <div className="mt-2"><QrImage text={link} label="초대 QR" /></div>
          </>
        ) : null}
        <Field label="편집자로 초대할 이메일">
          <Input value={emails} placeholder="park@happy.school.kr" onChange={(e) => setEmails(e.target.value)} />
        </Field>
        <Button className="mt-2" disabled={!emails.split(/[\s,]+/).some((e) => validEmail(e))} onClick={() => void app.shareEmails(emails.split(/[\s,]+/).map((e) => e.trim().toLowerCase()).filter(validEmail))}>초대 메일 보내기</Button>
        {app.user && !app.user.email.endsWith("@gmail.com") && !app.user.email.endsWith("@googlemail.com") ? (
          <Button className="mt-2" variant="outline" onClick={() => void app.shareDomain()}>학교 계정 전체와 공유</Button>
        ) : null}
        {hand ? <p className="mt-3 text-xs text-muted-foreground">관리자 넘겨받기 주소: {hand}</p> : null}
        <Button className="mt-2" variant="secondary" onClick={() => app.go("handover")}>내가 새 관리자로 복사하기</Button>
        <Button className="mt-2" variant="outline" disabled={Boolean(app.busy)} onClick={() => void app.recopyPhotos()}>사진 다시 복사하기</Button>
      </section>
      <section className="card">
        <h4>앱 정보</h4>
        <p className="note">{APP_NAME}</p>
        <p className="note">버전 {shortVersion()}</p>
        <p className="note">만든 사람 <a className="devmail" href={`mailto:${DEVELOPER_EMAIL}`}>{developerContact()}</a></p>
      </section>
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
                await app.saveSchoolSettings({ photoQuality: quality, cleanupYears: clamp(years, 1, 30, 3), previewMode: "링크" });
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
        <Button className="mt-3 w-full" onClick={() => { app.leaveAdmin(); onClose(); }}>👤 담당자 모드로 돌아가기</Button>
      </div>
    );
  }
  if (owner) {
    return (
      <div>
        <p>앱 소유자 계정이라 PIN 없이 들어갈 수 있어요. 8시간 동안 관리 화면을 쓸 수 있고, 언제든 담당자 모드로 돌아올 수 있어요.</p>
        <Button className="mt-3 w-full" onClick={() => { app.enterAdmin(); onClose(); }}>🔓 관리자 모드로 전환</Button>
      </div>
    );
  }
  const person = app.people.find((p) => p.name === app.checkerName && p.coAdmin);
  if (!person) {
    return <p>관리자가 공동관리자로 지정한 선생님만 들어갈 수 있어요. 필요하면 관리자에게 요청해 주세요.</p>;
  }
  return (
    <div>
      <p>{person.pinHash ? `${person.name} 선생님 본인 관리자 PIN을 넣어 주세요.` : `${person.name} 선생님, 처음에는 초기 비밀번호 1234로 들어올 수 있어요.`}</p>
      <Input className="mt-2" type="password" inputMode="numeric" maxLength={8} value={pin} placeholder="••••" aria-label="관리자 PIN" onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} />
      {msg ? <p className="mt-2 text-destructive">{msg}</p> : null}
      <Button className="mt-3 w-full" onClick={() => void app.unlockPin(pin).then((ok) => (ok ? onClose() : setMsg("PIN이 맞지 않아요")))}>들어가기</Button>
    </div>
  );
}

function clamp(value: string, min: number, max: number, fallback: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}
