"use client";

import { useState } from "react";
import { FIELD_ICON } from "@/lib/catalog";
import { compressPhoto } from "@/lib/photo";
import {
  addDays,
  deputyActive,
  formatWhen,
  handoverUrl,
  inviteUrl,
  localDay,
  locText,
  phoneTail,
  placeCycle,
  todayStamp,
  validEmail,
  yearLabel,
} from "@/lib/format";
import { blankLocation } from "@/lib/school-data";
import { FIELDS, METHODS, type Fault, type Location, type Person } from "@/lib/types";
import { LegalLinks, ModeNote, QrImage, manualHref } from "./bits";
import { AdminReports } from "./reports";
import { qualityOf, useApp, type FaultDraft, type Tab } from "./context";
import { Button, Field, Input, Modal, TextArea } from "./ui";

type Detail = {
  photo?: Blob;
  thumb: string;
  memo: string;
  due: string;
  owner: number;
  urgent: boolean;
  method: string;
};

type Wizard = {
  step: number;
  loc: { id: string; type: "교내" | "교외"; text: string } | null;
  field: string;
  checked: string[];
  etc: string;
  q: string;
  iq: string;
  details: Record<string, Detail>;
  done: boolean;
};

function emptyWizard(): Wizard {
  return { step: 1, loc: null, field: "", checked: [], etc: "", q: "", iq: "", details: {}, done: false };
}

export function Facility() {
  const app = useApp();
  const [ask, setAsk] = useState<{ title: string; msg: string; ok: string; run: () => void } | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [locEdit, setLocEdit] = useState<Location | null>(null);
  const [adm, setAdm] = useState<"dash" | "places" | "set">("dash");
  const [filter, setFilter] = useState<"all" | "mine" | "over">("all");
  const [compressing, setCompressing] = useState(false);
  const [wizard, setWizard] = useState<Wizard>(() => bootWizard(app.reportBoot, app.locations));

  if (!app.settings || !app.user) return null;
  const settings = app.settings;
  const mineIds = myLocationIds(app.locations, app.checkerName, app.user.email);
  const open = app.records.filter((r) => (r.status === "접수" || r.status === "수리중") && !r.test);
  const hour = new Date().getHours();
  const hi = hour < 11 ? "좋은 아침이에요" : hour < 17 ? "안녕하세요" : "오늘도 수고 많으셨어요";
  const owner = app.user.email.toLowerCase() === settings.adminEmail.toLowerCase();

  const confirm = (title: string, msg: string, ok: string, run: () => void) => setAsk({ title, msg, ok, run });

  return (
    <div className="min-h-dvh bg-[#f4f6fb] pb-24 text-[#151a2d]">
      <header className="bg-[linear-gradient(160deg,#1e2a5e,#3b4cca)] px-4 pb-4 pt-5 text-white">
        <div className="mx-auto flex max-w-5xl items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-white/80">
              <span className="mr-1 rounded bg-white/15 px-1.5 py-0.5">{yearLabel(settings.yearMode)}</span>
              시설 안전점검
            </p>
            <h1 className="mt-1 text-lg font-bold leading-snug">🛡️ {settings.schoolName}<br />안전점검</h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="whitespace-nowrap rounded-full bg-white/15 px-2 py-1 text-xs">{app.adminMode ? "관리자 모드" : "담당자 모드"}</span>
            <button className="rounded-full bg-white/15 px-2 py-1 text-lg" aria-label={app.adminMode ? "담당자 모드로 돌아가기" : "관리자 모드로 전환"} onClick={() => (app.adminMode ? app.leaveAdmin() : setPinOpen(true))}>
              🔐
            </button>
          </div>
        </div>
        {app.tab === "home" ? (
          <div className="mx-auto mt-3 max-w-5xl">
            <p className="text-sm">
              {hi}
              {app.checkerName ? `, ${app.checkerName} 선생님` : ""} 👋
            </p>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              <Chip>🛠️ 미처리 {open.length}</Chip>
              <Chip>⏰ 점검 지연 {lateCount(app.locations, app.records, settings.checkDay, mineIds, app.adminMode)}</Chip>
              <Chip>✅ 이번 주기 점검률 {pct(app.locations, app.records, settings.checkDay, mineIds, app.adminMode)}%</Chip>
            </div>
          </div>
        ) : (
          <p className="mx-auto mt-2 max-w-5xl text-sm text-white/85">{tabTitle(app.tab)}</p>
        )}
      </header>

      {app.busy ? <p className="px-4 pt-3 text-sm text-primary">{app.busy}</p> : null}
      {compressing ? <p className="px-4 pt-2 text-sm text-primary">사진 줄이는 중</p> : null}
      {app.error ? (
        <p className="mx-4 mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-destructive" role="alert">
          {app.error}
          <button className="ml-2 underline" onClick={app.clearError}>닫기</button>
        </p>
      ) : null}
      {app.notice ? (
        <p className="mx-4 mt-3 rounded-xl bg-white px-3 py-2 text-sm shadow-sm">
          {app.notice}
          <button className="ml-2 underline" onClick={app.clearNotice}>닫기</button>
        </p>
      ) : null}

      <main className="mx-auto max-w-5xl px-4 py-4">
        {!app.checkerName && !app.adminMode ? (
          <NameGate onPick={() => setNameOpen(true)} />
        ) : app.tab === "home" ? (
          <Home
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
            onOk={(id) =>
              confirm("이상 없음으로 기록할까요?", `${locText(app.locations.find((l) => l.id === id) || blankLocation({ place: "" }))}\n점검 결과를 "이상 없음"으로 기록합니다.`, "✅ 이상 없음", () => void app.saveOk([id]))
            }
            onBad={(id) => {
              const loc = app.locations.find((l) => l.id === id);
              if (!loc) return;
              setWizard({ ...emptyWizard(), loc: { id: loc.id, type: loc.type, text: locText(loc) }, field: loc.type === "교외" ? "교외시설" : "" });
              app.setTab("report");
            }}
            onAll={(ids) =>
              confirm("내 장소 모두 이상 없음", `내 담당 장소 중 이번 주기에 아직 점검하지 않은 ${ids.length}곳을 모두 "이상 없음"으로 기록할까요?\n(실제로 둘러보신 뒤 눌러 주세요)`, `✅ ${ids.length}곳 완료`, () => void app.saveOk(ids))
            }
          />
        ) : null}

        {app.checkerName && app.tab === "check" ? (
          <CheckList
            onOk={(id) => confirm("이상 없음으로 기록할까요?", "점검 결과를 \"이상 없음\"으로 기록합니다.", "✅ 이상 없음", () => void app.saveOk([id]))}
            onBad={(id) => {
              const loc = app.locations.find((l) => l.id === id);
              if (!loc) return;
              setWizard({ ...emptyWizard(), loc: { id, type: loc.type, text: locText(loc) }, field: loc.type === "교외" ? "교외시설" : "" });
              app.setTab("report");
            }}
            onAll={(ids) => confirm("내 장소 모두 이상 없음", `남은 ${ids.length}곳을 모두 "이상 없음"으로 기록할까요?`, `✅ ${ids.length}곳 완료`, () => void app.saveOk(ids))}
          />
        ) : null}

        {app.tab === "report" ? (
          <Report
            wizard={wizard}
            setWizard={setWizard}
            compressing={compressing}
            setCompressing={setCompressing}
            onHome={() => app.setTab("home")}
          />
        ) : null}

        {app.tab === "open" ? (
          <OpenList filter={filter} setFilter={setFilter} compressing={compressing} setCompressing={setCompressing} />
        ) : null}

        {app.tab === "dash" ? <Dash /> : null}

        {app.tab === "admin" && !app.adminMode ? (
          <section className="rounded-2xl bg-white p-6 text-center shadow-sm">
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
          />
        ) : null}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-white">
        <div className="mx-auto grid max-w-5xl grid-cols-5">
          {(
            [
              ["home", "🏠", "홈"],
              ["report", "📝", "신고"],
              ["open", "🛠️", "처리현황"],
              ["dash", "📊", "통계"],
              ["admin", "⚙️", "관리"],
            ] as const
          ).map(([id, icon, label]) => (
            <button
              key={id}
              className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${app.tab === id ? "font-bold text-primary" : "text-muted-foreground"} ${id === "dash" || id === "admin" ? "" : ""}`}
              onClick={() => {
                if (id === "report") setWizard(emptyWizard());
                app.setTab(id);
              }}
            >
              <span className="text-base">{icon}</span>
              {label}
              {id === "open" && open.length ? <span className="rounded-full bg-orange-500 px-1.5 text-[10px] text-white">{open.length}</span> : null}
            </button>
          ))}
        </div>
      </nav>

      <Modal open={Boolean(ask)} title={ask?.title || ""} onClose={() => setAsk(null)}>
        <p className="whitespace-pre-wrap">{ask?.msg}</p>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={() => setAsk(null)}>취소</Button>
          <Button
            onClick={() => {
              const run = ask?.run;
              setAsk(null);
              run?.();
            }}
          >
            {ask?.ok || "확인"}
          </Button>
        </div>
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

function Chip({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-white/15 px-3 py-1">{children}</span>;
}

function tabTitle(tab: Tab) {
  if (tab === "report") return "고장 신고";
  if (tab === "check") return "내 점검 목록";
  if (tab === "open") return "처리 현황";
  if (tab === "dash") return "이번 달 통계";
  return "관리";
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

function bootWizard(boot: "menu" | "photo" | null, locations: Location[]): Wizard {
  if (!boot) return emptyWizard();
  const loc = locations.find((item) => item.id === "L005") || locations[0];
  if (!loc) return emptyWizard();
  const picked = { id: loc.id, type: loc.type, text: locText(loc) };
  if (boot === "photo") {
    const key = "전기::콘센트 파손·탄 자국";
    return { step: 3, loc: picked, field: "전기", checked: [key], etc: "", q: "", iq: "", details: {}, done: false };
  }
  return { step: 2, loc: picked, field: "전기", checked: [], etc: "", q: "", iq: "", details: {}, done: false };
}

function NameGate({ onPick }: { onPick: () => void }) {
  return (
    <section className="rounded-2xl bg-white p-6 text-center shadow-sm">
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
  onCheck,
  onReport,
  onMine,
  onSwitch,
  onOk,
  onBad,
  onAll,
}: {
  onCheck: () => void;
  onReport: () => void;
  onMine: () => void;
  onSwitch: () => void;
  onOk: (id: string) => void;
  onBad: (id: string) => void;
  onAll: (ids: string[]) => void;
}) {
  const app = useApp();
  const settings = app.settings!;
  const mine = app.locations.filter((loc) => myLocationIds(app.locations, app.checkerName, app.user?.email || "").includes(loc.id));
  const left = mine.filter((loc) => placeCycle(loc, app.records, settings.checkDay).state !== "done");
  const openMine = app.records.filter((r) => (r.status === "접수" || r.status === "수리중") && !r.test && (r.owner === app.checkerName || r.ownerEmail === app.user?.email)).length;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3">
        <button className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm" onClick={onCheck}>
          <span className="text-2xl">✅</span>
          <span>
            <b className="block">내 점검 목록</b>
            <small className="text-muted-foreground">{mine.length ? `내 장소 ${mine.length - left.length}/${mine.length} 완료${left.length ? ` · ${left.length}곳 남음` : " 👍"}` : "담당 장소가 아직 없어요"}</small>
          </span>
        </button>
        <button className="flex w-full items-center gap-3 rounded-2xl bg-[#e5484d] p-4 text-left text-white shadow-sm" onClick={onReport}>
          <span className="text-2xl">🚨</span>
          <span>
            <b className="block">고장 신고하기</b>
            <small className="text-white/85">사진 한 장이면 끝 · 30초</small>
          </span>
        </button>
        <button className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm" onClick={onMine}>
          <span className="text-2xl">🧰</span>
          <span>
            <b className="block">내 처리할 일</b>
            <small className="text-muted-foreground">{openMine ? `내가 맡은 고장 ${openMine}건` : "맡은 고장이 없어요 👍"}</small>
          </span>
        </button>
      </div>
      <div>
        <div className="mb-2 flex items-center justify-between text-sm">
          <b>👤 {app.checkerName ? `${app.checkerName} 선생님 담당` : "내 담당 장소"}</b>
          <button className="text-primary" onClick={onSwitch}>{app.checkerName ? "🔄 다른 사람으로 접속" : "이름 고르기"}</button>
        </div>
        <div className="rounded-2xl bg-white p-2 shadow-sm">
          {mine.length ? mine.slice(0, 6).map((loc) => <PlaceRow key={loc.id} loc={loc} onOk={onOk} onBad={onBad} />) : <p className="p-4 text-sm text-muted-foreground">맡은 장소가 아직 없어요. 고장은 [신고]에서 알려 주세요.</p>}
        </div>
        {left.length ? (
          <Button className="mt-3 w-full bg-green-600 hover:bg-green-700" onClick={() => onAll(left.map((loc) => loc.id))}>
            ✅ 내 장소 {left.length}곳 모두 이상 없음
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function PlaceRow({ loc, onOk, onBad }: { loc: Location; onOk: (id: string) => void; onBad: (id: string) => void }) {
  const app = useApp();
  const st = placeCycle(loc, app.records, app.settings?.checkDay || 4);
  const done = st.state === "done";
  return (
    <div className="flex items-center gap-2 border-b border-border px-2 py-3 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{loc.type === "교외" ? "🌳" : "📍"} {locText(loc)}</p>
        <p className="text-xs text-muted-foreground">{done ? `${formatWhen(st.last)} ${st.lastBy}` : "아직 기록 없음"}</p>
        <p className="mt-1 text-xs">{done ? (st.lastBad ? "✅ 점검·이상있음" : "✅ 완료") : st.state === "over" ? `⏰ ${-st.dday}일 지남` : st.state === "soon" ? "🔔 오늘까지" : `D-${st.dday}`}</p>
      </div>
      <div className="flex flex-col gap-1">
        {done ? null : (
          <button className="rounded-lg bg-green-50 px-2 py-1 text-xs font-semibold text-green-800" data-ok={loc.id} onClick={() => onOk(loc.id)}>✅ 이상없음</button>
        )}
        <button className="rounded-lg bg-red-50 px-2 py-1 text-xs font-semibold text-red-700" onClick={() => onBad(loc.id)}>⚠️ 이상있음</button>
      </div>
    </div>
  );
}

function CheckList({ onOk, onBad, onAll }: { onOk: (id: string) => void; onBad: (id: string) => void; onAll: (ids: string[]) => void }) {
  const app = useApp();
  const mine = app.locations.filter((loc) => myLocationIds(app.locations, app.checkerName, app.user?.email || "").includes(loc.id));
  const left = mine.filter((loc) => placeCycle(loc, app.records, app.settings?.checkDay || 4).state !== "done");
  const done = mine.length - left.length;
  const pctMine = mine.length ? Math.round((done * 100) / mine.length) : 0;
  return (
    <div className="space-y-3">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <b>{app.checkerName} 선생님</b>
        <p className="text-sm text-muted-foreground">담당 장소 {mine.length}곳 · 이번 주기 {done}곳 완료</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-green-600" style={{ width: `${pctMine}%` }} /></div>
        {left.length ? (
          <Button className="mt-3 w-full bg-green-600 hover:bg-green-700" onClick={() => onAll(left.map((loc) => loc.id))}>✅ 남은 {left.length}곳 모두 이상 없음</Button>
        ) : (
          <p className="mt-3 text-center text-sm">🎉 이번 주기 내 장소 점검을 모두 마쳤어요!</p>
        )}
      </section>
      <h2 className="text-sm font-semibold">📌 내 담당 장소</h2>
      <div className="rounded-2xl bg-white p-2 shadow-sm">
        {mine.map((loc) => (
          <PlaceRow key={loc.id} loc={loc} onOk={onOk} onBad={onBad} />
        ))}
      </div>
    </div>
  );
}

function Report({
  wizard,
  setWizard,
  compressing,
  setCompressing,
  onHome,
}: {
  wizard: Wizard;
  setWizard: (w: Wizard) => void;
  compressing: boolean;
  setCompressing: (v: boolean) => void;
  onHome: () => void;
}) {
  const app = useApp();
  const locations = app.locations.filter((loc) => loc.active);
  const fav = locations.filter((loc) => loc.fav);
  const q = wizard.q.trim();
  const shown = locations.filter((loc) => !q || locText(loc).includes(q) || loc.owner.includes(q));
  const items = app.menu.filter((item) => item.on && item.field === wizard.field && (!wizard.iq || item.item.includes(wizard.iq)));

  if (wizard.done) {
    return (
      <section className="rounded-2xl bg-white p-6 text-center shadow-sm">
        <p className="text-3xl">🎉</p>
        <h2 className="mt-2 text-lg font-semibold">신고 완료</h2>
        <p className="mt-2 text-sm text-muted-foreground">처리 현황에서 접수 상태를 볼 수 있어요.</p>
        <Button className="mt-4" onClick={onHome}>홈으로</Button>
      </section>
    );
  }

  if (wizard.step === 1) {
    return (
      <div>
        <h2 className="text-lg font-semibold">어디인가요?</h2>
        <p className="text-xs text-muted-foreground">고장 신고 · 1/3단계</p>
        <Input className="mt-3" type="search" placeholder="장소 검색 (예: 과학실, 2층)" value={wizard.q} aria-label="장소 검색" onChange={(e) => setWizard({ ...wizard, q: e.target.value })} />
        {fav.length && !q ? (
          <div className="mt-4">
            <p className="text-sm font-semibold">⭐ 자주 쓰는 장소</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {fav.map((loc) => (
                <button key={loc.id} className="rounded-full border bg-white px-3 py-1 text-sm" onClick={() => setWizard({ ...wizard, loc: { id: loc.id, type: loc.type, text: locText(loc) }, field: loc.type === "교외" ? "교외시설" : wizard.field })}>
                  {loc.type === "교외" ? "🌳 " : ""}{locText(loc)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap gap-2">
          {shown.map((loc) => (
            <button key={loc.id} className={`rounded-full border px-3 py-1 text-sm ${wizard.loc?.id === loc.id ? "border-primary bg-accent" : "bg-white"}`} onClick={() => setWizard({ ...wizard, loc: { id: loc.id, type: loc.type, text: locText(loc) }, field: loc.type === "교외" ? "교외시설" : wizard.field })}>
              {locText(loc)}
            </button>
          ))}
        </div>
        {wizard.loc ? (
          <div className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
            <p className="font-semibold">📍 {wizard.loc.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">“이상 없어요”를 누르면 이번 달 점검 완료로 기록돼요.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button className="bg-green-600 hover:bg-green-700" disabled={!wizard.loc.id} onClick={() => void app.saveOk([wizard.loc!.id]).then(onHome)}>✅ 이상 없어요</Button>
              <Button className="bg-[#e5484d] hover:bg-[#e5484d]/90" onClick={() => setWizard({ ...wizard, step: 2, field: wizard.field || "소방" })}>⚠️ 고장 있어요</Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (wizard.step === 2) {
    return (
      <div>
        <h2 className="text-lg font-semibold">무엇이 문제인가요?</h2>
        <p className="text-xs text-muted-foreground">고장 신고 · 2/3단계 · 📍 {wizard.loc?.text}</p>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {FIELDS.map((field) => (
            <button key={field} className={`rounded-2xl border bg-white p-3 text-sm ${wizard.field === field ? "border-primary ring-2 ring-primary" : ""}`} data-field={field} onClick={() => setWizard({ ...wizard, field })}>
              <span className="block text-xl">{FIELD_ICON[field]}</span>
              {field}
            </button>
          ))}
        </div>
        {items.length > 8 ? (
          <Input className="mt-3" type="search" placeholder={`${wizard.field} 항목 검색`} value={wizard.iq} aria-label="항목 검색" onChange={(e) => setWizard({ ...wizard, iq: e.target.value })} />
        ) : null}
        <div className="mt-3 space-y-2">
          {items.map((item) => {
            const key = `${item.field}::${item.item}`;
            const on = wizard.checked.includes(key);
            return (
              <button key={key} className={`flex w-full items-center gap-2 rounded-xl border bg-white px-3 py-2 text-left text-sm ${on ? "border-primary bg-accent" : ""}`} onClick={() => setWizard({ ...wizard, checked: on ? wizard.checked.filter((k) => k !== key) : [...wizard.checked, key] })}>
                <span className="grid size-5 place-items-center rounded border text-xs">{on ? "✓" : ""}</span>
                {item.item}
              </button>
            );
          })}
          <button className={`flex w-full items-center gap-2 rounded-xl border bg-white px-3 py-2 text-left text-sm ${wizard.etc ? "border-primary" : ""}`} onClick={() => setWizard({ ...wizard, etc: wizard.etc ? "" : " " })}>
            <span className="grid size-5 place-items-center rounded border text-xs">{wizard.etc.trim() ? "✓" : ""}</span>
            ✏️ 기타 직접 입력
          </button>
          {wizard.etc ? <Input placeholder="메뉴에 없는 고장 내용을 적어 주세요" aria-label="기타 고장 내용" value={wizard.etc.trim()} onChange={(e) => setWizard({ ...wizard, etc: e.target.value || " " })} /> : null}
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={() => setWizard({ ...wizard, step: 1 })}>← 이전</Button>
          <Button disabled={!wizard.checked.length && !wizard.etc.trim()} onClick={() => setWizard({ ...wizard, step: 3 })}>
            {wizard.checked.length + (wizard.etc.trim() ? 1 : 0) ? `${wizard.checked.length + (wizard.etc.trim() ? 1 : 0)}건 선택 · 다음 →` : "문제를 골라 주세요"}
          </Button>
        </div>
      </div>
    );
  }

  const keys = [...wizard.checked, ...(wizard.etc.trim() ? [`${wizard.field || "기타"}::기타`] : [])];
  return (
    <div>
      <h2 className="text-lg font-semibold">사진·긴급 여부</h2>
      <p className="text-xs text-muted-foreground">고장 신고 · 3/3단계 · 📍 {wizard.loc?.text} · {keys.length}건</p>
      {keys.map((key) => {
        const [field, item] = key.split("::");
        const d = wizard.details[key] || {
          thumb: "",
          memo: "",
          due: addDays(localDay(new Date().toISOString()), app.settings?.defaultDueDays || 7),
          owner: ownerIndex(app.people, field, wizard.loc?.id || "", app.locations),
          urgent: false,
          method: "",
        };
        const patch = (next: Partial<Detail>) => setWizard({ ...wizard, details: { ...wizard.details, [key]: { ...d, ...next } } });
        return (
          <article key={key} className="mt-3 rounded-2xl bg-white p-4 shadow-sm">
            <h3 className="font-semibold">{FIELD_ICON[field] || "📌"} {item === "기타" ? wizard.etc.trim() : item}</h3>
            <p className="text-xs text-muted-foreground">{field}{item === "기타" ? " · 기타" : ""}</p>
            <label className="mt-3 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed bg-[#f4f6fb] text-sm">
              <input
                className="sr-only"
                type="file"
                accept="image/*"
                capture="environment"
                aria-label="사진 찍기"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setCompressing(true);
                  const stamp = `점검 · ${todayStamp()} · ${wizard.loc?.text || ""} · ${app.checkerName || "점검자"}`;
                  void compressPhoto(file, qualityOf(app.settings), stamp)
                    .then(({ blob }) => patch({ photo: blob, thumb: URL.createObjectURL(blob) }))
                    .finally(() => setCompressing(false));
                }}
              />
              {d.thumb ? <img src={d.thumb} alt="찍은 사진" className="max-h-40 rounded-xl" /> : <span>📷 사진 찍기<br />또는 앨범에서 고르기</span>}
            </label>
            <label className="mt-3 flex items-center justify-between gap-3 text-sm">
              <span>🚨 긴급 (사고 위험 · 사용 금지)<small className="block text-muted-foreground">{d.urgent ? "저장하면 관리자 화면에 바로 표시돼요. 메일은 이 앱이 보내지 않아요." : "학생이 다칠 수 있으면 켜 주세요"}</small></span>
              <input type="checkbox" checked={d.urgent} onChange={(e) => patch({ urgent: e.target.checked, due: e.target.checked ? localDay(new Date().toISOString()) : d.due })} />
            </label>
            <Field label="메모 (선택)">
              <TextArea placeholder="예: 3층 동쪽 계단 옆" value={d.memo} onChange={(e) => patch({ memo: e.target.value })} />
            </Field>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Field label="조치기한">
                <Input type="date" value={d.due} onChange={(e) => patch({ due: e.target.value })} />
              </Field>
              <Field label="조치방법">
                <select className="h-11 w-full rounded-xl border border-border bg-card px-3" value={d.method} onChange={(e) => patch({ method: e.target.value })}>
                  <option value="">선택 안 함</option>
                  {METHODS.map((m) => <option key={m}>{m}</option>)}
                </select>
              </Field>
            </div>
            <Field label="조치 담당자 (장소 담당자가 기본)">
              <select className="h-11 w-full rounded-xl border border-border bg-card px-3" value={d.owner} onChange={(e) => patch({ owner: Number(e.target.value) })}>
                {app.people.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
              </select>
            </Field>
          </article>
        );
      })}
      <div className="mt-4 flex gap-2">
        <Button variant="outline" onClick={() => setWizard({ ...wizard, step: 2 })}>← 이전</Button>
        <Button
          disabled={compressing || Boolean(app.busy)}
          onClick={() => {
            const drafts: FaultDraft[] = keys.map((key) => {
              const [field, item] = key.split("::");
              const d = wizard.details[key];
              const person = app.people[d?.owner ?? 0];
              return {
                locId: wizard.loc?.id || "",
                locType: wizard.loc?.type || "교내",
                location: wizard.loc?.text || "",
                field,
                item: item === "기타" ? "기타(직접 입력)" : item,
                etc: item === "기타" ? wizard.etc.trim() : "",
                memo: d?.memo || "",
                urgent: Boolean(d?.urgent),
                due: d?.due || "",
                owner: person?.name || "",
                ownerEmail: person?.email || "",
                method: d?.method || "",
                photo: d?.photo,
                stamp: `점검 · ${todayStamp()} · ${wizard.loc?.text || ""} · ${app.checkerName || "점검자"}`,
              };
            });
            void app.saveFaults(drafts).then(() => setWizard({ ...wizard, done: true }));
          }}
        >
          🚀 {keys.length}건 신고하기
        </Button>
      </div>
    </div>
  );
}

function ownerIndex(people: Person[], field: string, locId: string, locations: Location[]) {
  const loc = locations.find((item) => item.id === locId);
  if (loc) {
    const email = (deputyActive(loc) ? loc.deputyEmail : loc.ownerEmail).toLowerCase();
    const i = people.findIndex((p) => p.email && p.email.toLowerCase() === email);
    if (i >= 0) return i;
  }
  const byField = people.findIndex((p) => p.fields.split(/[,·/\s]+/).includes(field));
  if (byField >= 0) return byField;
  return Math.max(0, people.findIndex((p) => p.fields.includes("전체")));
}

function OpenList({
  filter,
  setFilter,
  compressing,
  setCompressing,
}: {
  filter: "all" | "mine" | "over";
  setFilter: (f: "all" | "mine" | "over") => void;
  compressing: boolean;
  setCompressing: (v: boolean) => void;
}) {
  const app = useApp();
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = app.records.filter((r) => r.status === "접수" || r.status === "수리중");
  const today = localDay(new Date().toISOString());
  const list = rows.filter((r) => {
    if (r.test) return false;
    if (filter === "mine") return r.owner === app.checkerName || r.ownerEmail === app.user?.email;
    if (filter === "over") return r.due && r.due < today;
    return true;
  });
  const current = rows.find((r) => r.id === openId);
  return (
    <div>
      <div className="flex gap-2 text-sm">
        {(
          [
            ["all", "전체"],
            ["mine", "내 담당"],
            ["over", "기한 지남"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={`rounded-full px-3 py-1 ${filter === id ? "bg-primary text-white" : "bg-white"}`} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      <div className="mt-3 space-y-2">
        {list.map((r) => (
          <button key={r.id} className="flex w-full gap-3 rounded-2xl bg-white p-3 text-left shadow-sm" onClick={() => setOpenId(r.id)}>
            <span className="text-2xl">{FIELD_ICON[r.field] || "📌"}</span>
            <span>
              <b className="block">{r.urgent ? "🚨 " : ""}{r.etc || r.item}</b>
              <small className="text-muted-foreground">📍 {r.location} · 담당 {r.owner || "-"} · {r.status}</small>
            </span>
          </button>
        ))}
        {!list.length ? <p className="rounded-2xl bg-white p-6 text-center text-sm">처리할 고장이 없어요! 모든 시설이 안전하게 관리되고 있어요.</p> : null}
      </div>
      <Modal open={Boolean(current)} title={current ? `${FIELD_ICON[current.field] || ""} ${current.etc || current.item}` : ""} onClose={() => setOpenId(null)}>
        {current ? <FaultDetail row={current} compressing={compressing} setCompressing={setCompressing} onClose={() => setOpenId(null)} /> : null}
      </Modal>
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
  const [after, setAfter] = useState<Blob | undefined>();
  const [thumb, setThumb] = useState(row.afterUrl);
  return (
    <div>
      <p>위치 {row.location}</p>
      <p>분야 {row.field}</p>
      <p>담당자 {row.owner || "-"}</p>
      <p>조치기한 {row.due || "-"}</p>
      <p>신고 {formatWhen(row.at)} · {row.checker}</p>
      {row.memo ? <p>메모 {row.memo}</p> : null}
      <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs">
        <div>
          <div className="grid h-24 place-items-center rounded-xl bg-muted">{row.beforeUrl ? <img src={row.beforeUrl} alt="조치 전" className="max-h-24" /> : "사진 없음"}</div>
          조치 전
        </div>
        <label>
          <div className="grid h-24 place-items-center rounded-xl bg-muted">{thumb ? <img src={thumb} alt="조치 후" className="max-h-24" /> : "📷 조치 후"}</div>
          조치 후 (완료 시 필수)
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
      </div>
      <Field label="진행·조치 내용">
        <TextArea placeholder="예: 업체 연락함 / 소화기 교체 완료" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {row.status !== "수리중" ? (
        <Button className="mt-2 w-full" variant="outline" disabled={Boolean(app.busy)} onClick={() => void app.updateFault(row.id, { status: "수리중", note, stamp: "" }).then(onClose)}>
          🔧 조치중으로 바꾸기
        </Button>
      ) : null}
      <Button className="mt-2 w-full bg-green-600 hover:bg-green-700" disabled={!after || compressing || Boolean(app.busy)} onClick={() => void app.updateFault(row.id, { status: "완료", note, after, stamp: `조치 후 · ${todayStamp()} · ${row.location}` }).then(onClose)}>
        {after ? "✅ 조치 완료" : "조치 후 사진을 찍으면 완료할 수 있어요"}
      </Button>
    </div>
  );
}

function Dash() {
  const app = useApp();
  const settings = app.settings!;
  const active = app.locations.filter((loc) => loc.active);
  const states = active.map((loc) => ({ loc, st: placeCycle(loc, app.records, settings.checkDay) }));
  const done = states.filter((row) => row.st.state === "done").length;
  const over = states.filter((row) => row.st.state === "over").length;
  const open = app.records.filter((r) => (r.status === "접수" || r.status === "수리중") && !r.test);
  const order = { 미점검: 0, 이상발견: 1, 이상없음: 2 };
  const monthRows = states
    .map(({ loc, st }) => ({
      id: loc.id,
      name: locText(loc),
      owner: loc.owner || "미지정",
      result: st.state !== "done" ? "미점검" : st.lastBad ? "이상발견" : "이상없음",
    }))
    .sort((a, b) => order[a.result as keyof typeof order] - order[b.result as keyof typeof order]);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        <Stat n={open.length} label="미처리" />
        <Stat n={over} label="기한·지연" />
        <Stat n={`${active.length ? Math.round((done * 100) / active.length) : 0}%`} label="이번 달 점검" />
      </div>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">장소별 점검 현황 <small className="font-normal text-muted-foreground">미점검 먼저</small></h2>
        <p className="text-sm text-muted-foreground">이번 달 점검 {done}/{active.length}곳 · 안전점검일 {settings.checkDay}일</p>
        {monthRows.map((row) => (
          <div key={row.id} className="flex items-center justify-between border-b py-2 text-sm last:border-0">
            <span>📍 {row.name}<small className="block text-muted-foreground">담당 {row.owner}</small></span>
            <b>{row.result === "이상없음" ? "✅ 이상없음" : row.result === "이상발견" ? "⚠️ 이상발견" : "⬜ 미점검"}</b>
          </div>
        ))}
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">🗓 다가오는 점검</h2>
        {app.legal.map((item) => (
          <div key={item.name} className="flex justify-between border-b py-2 text-sm last:border-0">
            <span>{item.name}</span>
            <span>{item.next || "예정일 없음"}</span>
          </div>
        ))}
        {app.legal.some((item) => !item.next) ? <p className="mt-2 text-xs text-muted-foreground">법정점검 중 다음 예정일이 비어 있는 항목이 있어요. 설정에서 입력해 주세요.</p> : null}
      </section>
    </div>
  );
}

function Stat({ n, label }: { n: number | string; label: string }) {
  return (
    <div className="rounded-2xl bg-white p-3 text-center shadow-sm">
      <b className="block text-xl">{n}</b>
      <small className="text-muted-foreground">{label}</small>
    </div>
  );
}

function Admin({
  adm,
  setAdm,
  onEdit,
  onAdd,
}: {
  adm: "dash" | "places" | "set";
  setAdm: (v: "dash" | "places" | "set") => void;
  onEdit: (loc: Location) => void;
  onAdd: () => void;
}) {
  const app = useApp();
  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-white px-3 py-2 text-sm shadow-sm">
        <span>🔓 관리자 모드 · {app.checkerName || app.user?.name}</span>
        <button className="text-primary" onClick={app.leaveAdmin}>👤 담당자 모드로 돌아가기</button>
      </div>
      <div className="mb-3 flex gap-2 text-sm">
        {(
          [
            ["dash", "📊 현황"],
            ["places", "📍 장소·담당자"],
            ["set", "⚙️ 설정"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} className={`rounded-full px-3 py-1 ${adm === id ? "bg-primary text-white" : "bg-white"}`} onClick={() => setAdm(id)}>{label}</button>
        ))}
      </div>
      {adm === "dash" ? (
        <div className="space-y-3">
          <AdminReports />
          <Dash />
        </div>
      ) : null}
      {adm === "places" ? <PlacesAdmin onEdit={onEdit} onAdd={onAdd} /> : null}
      {adm === "set" ? <SettingsAdmin /> : null}
      <div className="mt-4 space-y-2 text-center text-sm">
        <a className="text-primary" href={manualHref(app.settings)}>📖 사용설명서</a>
        <LegalLinks />
      </div>
    </div>
  );
}

function PlacesAdmin({ onEdit, onAdd }: { onEdit: (loc: Location) => void; onAdd: () => void }) {
  const app = useApp();
  const [coMail, setCoMail] = useState(Boolean(app.settings?.coMail));
  return (
    <div className="space-y-3">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">👥 담당자 · 공동관리자</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          ① 선생님 옆 공동관리자를 체크해요. ② 그 선생님이 이름 확인 뒤 🔐에서 처음 비밀번호 1234로 들어와요. ③ 들어온 뒤 내 PIN으로 바꾸면 본인 PIN으로 들어와요. PIN을 잊었으면 PIN 초기화를 눌러 주세요.
        </p>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={coMail}
            onChange={(e) => {
              setCoMail(e.target.checked);
              void app.saveSchoolSettings({ coMail: e.target.checked });
            }}
          />
          공동관리자도 관리자 메일 받기 (메일은 이 앱이 보내지 않아요)
        </label>
        {app.people.map((p) => (
          <div key={p.name} className="flex items-center justify-between gap-2 border-b py-2 text-sm last:border-0">
            <span>{p.name}<small className="block text-muted-foreground">{p.email || "메일 없음"}{p.coAdmin ? (p.pinHash ? " · PIN 있음" : " · 초기 PIN(1234)") : ""}</small></span>
            <span className="flex items-center gap-2">
              <label className="text-xs"><input type="checkbox" checked={p.coAdmin} onChange={(e) => void app.savePeople(app.people.map((row) => row.name === p.name ? { ...row, coAdmin: e.target.checked } : row))} /> 공동관리자</label>
              {p.coAdmin ? <button className="text-xs text-primary" onClick={() => void app.savePeople(app.people.map((row) => row.name === p.name ? { ...row, pinHash: "" } : row))}>PIN 초기화</button> : null}
            </span>
          </div>
        ))}
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">장소</h2>
          <Button size="sm" onClick={onAdd}>장소 추가</Button>
        </div>
        {app.locations.map((loc) => (
          <button key={loc.id} className="flex w-full items-center justify-between border-b py-2 text-left text-sm last:border-0" onClick={() => onEdit(loc)}>
            <span>{loc.type === "교외" ? "🌳" : "📍"} {locText(loc)}<small className="block text-muted-foreground">{loc.owner || "담당 미지정"} · {loc.cycle}</small></span>
            <span className="text-muted-foreground">수정</span>
          </button>
        ))}
      </section>
    </div>
  );
}

function LocForm({ initial, onClose }: { initial: Location; onClose: () => void }) {
  const app = useApp();
  const [loc, setLoc] = useState(initial);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <button type="button" className={`rounded-full px-3 py-1 ${loc.type === "교내" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => setLoc({ ...loc, type: "교내" })}>🏫 교내</button>
        <button type="button" className={`rounded-full px-3 py-1 ${loc.type === "교외" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => setLoc({ ...loc, type: "교외" })}>🌳 교외</button>
      </div>
      <Field label="구역/건물"><Input value={loc.building} placeholder="예: 본관, 운동장" onChange={(e) => setLoc({ ...loc, building: e.target.value })} /></Field>
      <Field label="층"><Input value={loc.floor} placeholder="예: 2층" onChange={(e) => setLoc({ ...loc, floor: e.target.value })} /></Field>
      <Field label="장소명"><Input value={loc.place} placeholder="예: 과학실" onChange={(e) => setLoc({ ...loc, place: e.target.value })} /></Field>
      <Field label="담당자"><Input value={loc.owner} onChange={(e) => setLoc({ ...loc, owner: e.target.value })} /></Field>
      <Field label="연락처/메일"><Input value={loc.ownerEmail} onChange={(e) => setLoc({ ...loc, ownerEmail: e.target.value })} /></Field>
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

function SettingsAdmin() {
  const app = useApp();
  const settings = app.settings!;
  const [school, setSchool] = useState(settings.schoolName);
  const [yearMode, setYearMode] = useState(settings.yearMode);
  const [checkDay, setCheckDay] = useState(String(settings.checkDay));
  const [due, setDue] = useState(String(settings.defaultDueDays));
  const [hour, setHour] = useState(String(settings.notifyHour));
  const [emails, setEmails] = useState("");
  const [quality, setQuality] = useState(settings.photoQuality);
  const [years, setYears] = useState(settings.cleanupYears ? String(settings.cleanupYears) : "3");
  const [cleanupOn, setCleanupOn] = useState(settings.cleanupYears > 0);
  const [confirmClean, setConfirmClean] = useState(false);
  const link = app.connection ? inviteUrl(app.connection) : "";
  const hand = app.connection ? handoverUrl(app.connection) : "";
  return (
    <div className="space-y-3">
      {app.user ? <ModeNote email={settings.adminEmail || app.user.email} /> : null}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">🏫 학교 설정</h2>
        <Field label="학교명"><Input maxLength={40} value={school} placeholder="예: 행복초등학교" onChange={(e) => setSchool(e.target.value)} /></Field>
        <p className="mt-2 text-sm">연도 표시</p>
        <div className="mt-1 flex gap-2 text-sm">
          <button className={`rounded-full px-3 py-1 ${yearMode !== "cal" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => setYearMode("school")}>학년도 (3월 시작)</button>
          <button className={`rounded-full px-3 py-1 ${yearMode === "cal" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => setYearMode("cal")}>연도 (1월 시작)</button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">화면 위쪽, 보고서 제목에 “{yearLabel(yearMode)}”처럼 들어가요.</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Field label="안전점검의 날"><Input inputMode="numeric" value={checkDay} onChange={(e) => setCheckDay(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
          <Field label="기본 조치기한(일)"><Input inputMode="numeric" value={due} onChange={(e) => setDue(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
          <Field label="알림 시각(시)"><Input inputMode="numeric" value={hour} onChange={(e) => setHour(e.target.value.replace(/\D/g, "").slice(0, 2))} /></Field>
        </div>
        <Button className="mt-3" onClick={() => void app.saveSchoolSettings({ schoolName: school.trim(), yearMode, checkDay: clamp(checkDay, 1, 28, 4), defaultDueDays: clamp(due, 1, 60, 7), notifyHour: clamp(hour, 0, 23, 8) })}>학교 설정 저장</Button>
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">👤 담당자 본인 확인</h2>
        <div className="mt-2 flex gap-2 text-sm">
          <button className={`rounded-full px-3 py-1 ${settings.authMode !== "pin" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => void app.saveSchoolSettings({ authMode: "phone4" })}>연락처 뒤 4자리</button>
          <button className={`rounded-full px-3 py-1 ${settings.authMode === "pin" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => void app.saveSchoolSettings({ authMode: "pin" })}>담당자별 PIN</button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">연락처 뒤 4자리: 명단의 연락처로 확인해요(번호는 화면에 보이지 않아요). 담당자별 PIN: 관리자가 발급한 번호로만 확인해요. 공동관리자 처음 비밀번호는 1234입니다.</p>
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">사진</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">원래 앱의 미리보기 방식은 셀이미지(권장, 사진은 비공개)와 IMAGE 수식(링크 공개)입니다. 이 웹앱은 시트 칸에 그림을 넣지 못하고, 다른 선생님 화면에서도 보이게 사진마다 링크 읽기 권한을 줍니다. 긴 변 1280px JPEG로 줄인 뒤 올립니다.</p>
        <div className="mt-2 flex gap-2">
          <button className={`rounded-full px-3 py-1 text-sm ${quality === "기본" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => setQuality("기본")}>기본</button>
          <button className={`rounded-full px-3 py-1 text-sm ${quality === "선명하게" ? "bg-primary text-white" : "bg-muted"}`} onClick={() => setQuality("선명하게")}>선명하게</button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={cleanupOn} onChange={(e) => setCleanupOn(e.target.checked)} />
          {years}년보다 오래된 사진을 휴지통으로 (기본 꺼짐)
        </label>
        <Input className="mt-2" inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value.replace(/\D/g, "").slice(0, 2))} aria-label="사진 보관 년수" />
        <Button className="mt-3" variant="outline" onClick={() => void app.saveSchoolSettings({ photoQuality: quality, cleanupYears: cleanupOn ? clamp(years, 1, 30, 3) : 0, previewMode: "링크" })}>사진 설정 저장</Button>
        <Button className="mt-2" variant="destructive" disabled={!cleanupOn} onClick={() => setConfirmClean(true)}>오래된 사진 휴지통으로</Button>
      </section>
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="font-semibold">선생님 초대</h2>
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
      </section>
      <Modal open={confirmClean} title="사진을 휴지통으로 옮길까요?" onClose={() => setConfirmClean(false)}>
        <p>{years}년보다 오래된 사진을 구글 드라이브 휴지통으로 옮깁니다. 점검 글은 남습니다. 선생님이 올린 사진은 그 계정에서만 지워질 수 있습니다.</p>
        <div className="mt-3 flex gap-2">
          <Button variant="outline" onClick={() => setConfirmClean(false)}>취소</Button>
          <Button
            variant="destructive"
            onClick={() => {
              setConfirmClean(false);
              void (async () => {
                await app.saveSchoolSettings({ photoQuality: quality, cleanupYears: clamp(years, 1, 30, 3), previewMode: "링크" });
                await app.trashOld();
              })();
            }}
          >
            휴지통으로
          </Button>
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
