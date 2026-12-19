"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Star } from "lucide-react";
import { FieldMark } from "./field-mark";
import { personHasEmail } from "@/lib/accounts";
import { addDays, deputyActive, localDay, locText, placeCycle, todayStamp } from "@/lib/format";
import { compressPhoto } from "@/lib/photo";
import { commitScreen, goBack, historyTop, isApplyingHistory, subscribeScreen } from "@/lib/screen-history";
import { clipFixNote, FIELDS, METHODS, type Location, type Person } from "@/lib/types";
import { qualityOf, useApp, type FaultDraft } from "./context";
import { ChecklistScreen } from "./checklist-screen";
import { GuideSheet } from "./guide-sheet";
import { Field, TextArea } from "./ui";

type Detail = {
  photo?: Blob;
  thumb: string;
  memo: string;
  due: string;
  owner: number;
  urgent: boolean;
  method: string;
};

export type Wizard = {
  step: number;
  mode: "check" | "fault";
  loc: { id: string; type: "교내" | "교외"; text: string } | null;
  field: string;
  checked: string[];
  etcBy: Record<string, string>;
  q: string;
  iq: string;
  details: Record<string, Detail>;
  fixNote: string;
  done: boolean;
  doneCount: number;
  urgentCount: number;
};

const OUTDOOR = /운동장|놀이|담장|울타리|통학로|교문|화단|주차/;

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 70 }, (_, index) => {
    const colors = ["#6366f1", "#22c55e", "#f59e0b", "#ef4444", "#06b6d4", "#ec4899"];
    return {
      index,
      left: `${Math.random() * 100}vw`,
      background: colors[index % colors.length],
      dx: `${Math.random() * 160 - 80}px`,
      rot: `${Math.random() * 720 - 360}deg`,
      duration: `${1.6 + Math.random() * 1.4}s`,
      delay: `${Math.random() * 0.35}s`,
    };
  }), []);
  return (
    <div className="confetti" aria-hidden>
      {bits.map((bit) => (
        <i key={bit.index} style={{ left: bit.left, background: bit.background, ["--dx" as string]: bit.dx, ["--rot" as string]: bit.rot, animationDuration: bit.duration, animationDelay: bit.delay }} />
      ))}
    </div>
  );
}

export function emptyWizard(): Wizard {
  return { step: 1, mode: "check", loc: null, field: "", checked: [], etcBy: {}, q: "", iq: "", details: {}, fixNote: "", done: false, doneCount: 0, urgentCount: 0 };
}

export function bootWizard(boot: "menu" | "photo" | null, locations: Location[]): Wizard {
  if (!boot) return emptyWizard();
  const loc = locations.find((item) => item.id === "L005") || locations[0];
  if (!loc) return emptyWizard();
  const picked = { id: loc.id, type: loc.type, text: locText(loc) };
  if (boot === "photo") {
    const key = "전기::콘센트 파손·탄 자국";
    return { ...emptyWizard(), mode: "fault", step: 3, loc: picked, field: "전기", checked: [key] };
  }
  return { ...emptyWizard(), mode: "check", step: 2, loc: picked, field: "전기" };
}

function ownerIndex(people: Person[], field: string, locId: string, locations: Location[]) {
  const loc = locations.find((item) => item.id === locId);
  if (loc) {
    const email = (deputyActive(loc) ? loc.deputyEmail : loc.ownerEmail).toLowerCase();
    const index = people.findIndex((person) => personHasEmail(person, email));
    if (index >= 0) return index;
  }
  const byField = people.findIndex((person) => person.fields.split(/[,·/\s]+/).includes(field));
  if (byField >= 0) return byField;
  return Math.max(0, people.findIndex((person) => person.fields.includes("전체")));
}

function selectedKeys(wizard: Wizard) {
  const extras = Object.entries(wizard.etcBy)
    .filter(([, text]) => text.trim())
    .map(([field]) => `${field}::기타`);
  return [...wizard.checked, ...extras];
}

export function Report({
  wizard,
  setWizard,
  recent,
  remember,
  compressing,
  setCompressing,
  onHome,
}: {
  wizard: Wizard;
  setWizard: (w: Wizard) => void;
  recent: string[];
  remember: (id: string) => void;
  compressing: boolean;
  setCompressing: (v: boolean) => void;
  onHome: () => void;
}) {
  const app = useApp();
  const [free, setFree] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);
  const sawGuide = useRef(false);
  useEffect(() => subscribeScreen((screen) => setGuideOpen(screen.formGuide)), []);
  useEffect(() => {
    if (!sawGuide.current) {
      sawGuide.current = true;
      if (historyTop()?.formGuide) {
        setGuideOpen(true);
        return;
      }
    }
    commitScreen({ formGuide: guideOpen });
    return () => { commitScreen({ formGuide: false }); };
  }, [guideOpen]);
  const guidePlace = app.locations.find((loc) => loc.id === wizard.loc?.id);
  const guideId = guidePlace?.guideArea || "";
  const locations = app.locations.filter((loc) => loc.active);
  const q = wizard.q.trim();
  const shown = locations.filter((loc) => !q || locText(loc).includes(q) || loc.building.includes(q) || loc.owner.includes(q));
  const mine = new Set(locations.filter((loc) => loc.owner === app.checkerName || loc.ownerEmail.toLowerCase() === (app.user?.email || "").toLowerCase()).map((loc) => loc.id));
  const frequentIds = [...recent, ...locations.filter((loc) => mine.has(loc.id) || loc.fav).map((loc) => loc.id)];
  const frequent = frequentIds.filter((id, index) => frequentIds.indexOf(id) === index).slice(0, 8).map((id) => locations.find((loc) => loc.id === id)).filter((loc): loc is Location => Boolean(loc));
  const items = app.menu.filter((item) => item.on && item.field === wizard.field && (!wizard.iq || item.item.includes(wizard.iq)));
  const etcText = (wizard.etcBy[wizard.field] || "").trim();

  function pick(loc: { id: string; type: "교내" | "교외"; text: string }) {
    if (loc.id) remember(loc.id);
    setWizard({ ...wizard, loc, field: loc.type === "교외" ? "교외시설" : wizard.field });
  }

  if (wizard.done) {
    const fault = wizard.mode === "fault";
    return (
      <section className="success">
        <Confetti />
        <div className="ok">✓</div>
        <h2>{fault ? `${wizard.doneCount}건을 관리자에게 전달했어요` : "점검을 제출했어요"}</h2>
        <p>{fault ? "관리자가 확인하고 학교에서 고칠지, 교육청에 요청할지 정해요." : wizard.doneCount ? "✕ 항목은 처리 현황에 올라갔어요." : "이번 달 점검으로 기록됐어요."}</p>
        {fault && wizard.urgentCount ? <p>긴급 {wizard.urgentCount}건은 관리자 화면에 바로 표시되고, 이 장소에 사용 금지가 붙어요.</p> : null}
        <div className="card" style={{ textAlign: "left" }}><b>{wizard.loc?.text}</b></div>
        <button className="btn" type="button" onClick={() => setWizard({ ...emptyWizard(), mode: wizard.mode, loc: wizard.loc, field: wizard.loc?.type === "교외" ? "교외시설" : "" })}>{fault ? "같은 장소에서 하나 더 알리기" : "같은 장소에서 하나 더 점검"}</button>
        <button className="btn ghost" type="button" onClick={() => setWizard({ ...emptyWizard(), mode: wizard.mode })}>{fault ? "다른 장소 알리기" : "다른 장소 점검"}</button>
        <button className="btn soft" type="button" onClick={onHome}>홈으로</button>
      </section>
    );
  }

  if (wizard.step === 1) {
    const picked = wizard.loc ? app.locations.find((loc) => loc.id === wizard.loc?.id) : undefined;
    const status = picked ? placeCycle(picked, app.records, app.settings?.checkDay || 4, new Date(), app.checklists) : null;
    const buildings = [...new Set(shown.filter((loc) => loc.type !== "교외").map((loc) => loc.building || "기타"))];
    const banned = (id: string) => app.records.some((row) => row.locId === id && row.urgent && !row.test && (row.status === "접수" || row.status === "수리중"));
    const chip = (loc: Location, full = false) => {
      const st = placeCycle(loc, app.records, app.settings?.checkDay || 4, new Date(), app.checklists);
      const blocked = banned(loc.id);
      return (
        <button key={loc.id} type="button" className={`chip room${wizard.loc?.id === loc.id ? " on" : ""}${blocked ? " ban" : ""}`} onClick={() => pick({ id: loc.id, type: loc.type, text: locText(loc) })}>
          {full ? locText(loc) : loc.place || locText(loc)}{!full && st.state === "done" ? <span className="ck"> ✓</span> : null}
        </button>
      );
    };
    return (
      <div>
        {wizard.loc ? (
          <>
            <div className="picked">
              <span className="pin" />
              <div className="nm"><b>{wizard.loc.text}</b><small>{picked ? `담당 ${picked.owner || "미지정"} · ${status?.cycle || ""} · ${status?.state === "done" ? (status.lastBad ? "이상 있음" : "점검 완료") : "이번 주기 미점검"}` : "직접 입력한 장소"}</small></div>
              <button className="mini" type="button" onClick={() => setWizard({ ...wizard, loc: null })}>바꾸기</button>
            </div>
            {picked && banned(picked.id) ? <div className="alert red" style={{ marginTop: 12 }}><span className="em" /><div>사용 금지 장소예요. 긴급 수리가 끝날 때까지 학생 출입을 막아 주세요.</div></div> : null}
            <div className="card choice">
              <button className="btn" type="button" disabled={!wizard.loc.id} onClick={() => setWizard({ ...wizard, mode: "check", step: 2 })}>✓ 체크리스트로 점검</button>
              <button className="btn ghost" type="button" onClick={() => setWizard({ ...wizard, mode: "fault", step: 2 })}>고장만 빠르게 알리기</button>
              <p className="note">체크리스트는 등록된 장소만 할 수 있어요. 빠른 알림은 사진과 항목 하나로 끝나요.</p>
            </div>
          </>
        ) : (
          <>
            <div className="srch"><input type="search" placeholder="장소 검색 (예: 과학실, 2층)" value={wizard.q} aria-label="장소 검색" onChange={(event) => setWizard({ ...wizard, q: event.target.value })} /></div>
            {frequent.length && !q ? (
              <div className="grp"><div className="grp-t"><Star size={16} strokeWidth={2} aria-hidden /> 자주 쓰는 장소</div><div className="chips">{frequent.map((loc) => chip(loc, true))}</div></div>
            ) : null}
            {buildings.map((building) => {
              const floors = [...new Set(shown.filter((loc) => loc.type !== "교외" && (loc.building || "기타") === building).map((loc) => loc.floor || ""))];
              return (
                <div className="grp" key={building}>
                  <div className="grp-t">{building}</div>
                  {floors.map((floor) => (
                    <div className="floor" key={floor || "whole"}>
                      <span>{floor}</span>
                      <div className="chips">{shown.filter((loc) => loc.type !== "교외" && (loc.building || "기타") === building && (loc.floor || "") === floor).map((loc) => chip(loc))}</div>
                    </div>
                  ))}
                </div>
              );
            })}
            {shown.some((loc) => loc.type === "교외") ? (
              <div className="grp"><div className="grp-t">교외</div><div className="chips">{shown.filter((loc) => loc.type === "교외").map((loc) => chip(loc))}</div></div>
            ) : null}
            <div className="grp">
              <div className="grp-t">목록에 없으면 직접 입력</div>
              <div className="url">
                <input value={free} placeholder="예: 본관 뒤 자전거 보관대" aria-label="직접 입력 장소" onChange={(event) => setFree(event.target.value)} />
                <button className="btn soft" type="button" disabled={!free.trim()} onClick={() => {
                  const text = free.trim();
                  pick({ id: "", type: OUTDOOR.test(text) ? "교외" : "교내", text });
                  setFree("");
                }}>확인</button>
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  if (wizard.step === 2 && wizard.mode === "check" && wizard.loc?.id) {
    return (
      <ChecklistScreen
        locId={wizard.loc.id}
        place={wizard.loc.text}
        onBack={() => { if (!goBack((screen) => screen.tab === "report" && screen.step === wizard.step)) setWizard({ ...wizard, step: 1 }); }}
        onDone={(issues) => setWizard({ ...wizard, done: true, doneCount: issues, urgentCount: 0 })}
      />
    );
  }

  if (wizard.step === 2) {
    const count = selectedKeys(wizard).length;
    const fieldCount = (field: string) => selectedKeys(wizard).filter((key) => key.startsWith(`${field}::`)).length;
    return (
      <div>
        <div className="picked" style={{ padding: "10px 12px" }}>
          <span className="pin" />
          <div className="nm"><b>{wizard.loc?.text}</b></div>
          <button className="mini" type="button" onClick={() => setWizard({ ...wizard, step: 1, loc: null })}>바꾸기</button>
        </div>
        {selectedKeys(wizard).length ? (
          <div className="tray"><div className="chips scroll">
            {selectedKeys(wizard).map((key) => {
              const [field, item] = key.split("::");
              const label = item === "기타" ? wizard.etcBy[field]?.trim() || "기타" : item;
              return (
                <button key={key} type="button" className="chip" onClick={() => setWizard(item === "기타" ? { ...wizard, etcBy: { ...wizard.etcBy, [field]: "" } } : { ...wizard, checked: wizard.checked.filter((row) => row !== key) })}>
                  <FieldMark field={field} /> {label} <i>✕</i>
                </button>
              );
            })}
          </div></div>
        ) : null}
        <button className="guide-link" type="button" onClick={() => setGuideOpen(true)}>무엇을 점검하나요?</button>
        <div className="grp-t">분야를 골라 주세요</div>
        <div className="tiles">
          {FIELDS.map((field) => (
            <button key={field} type="button" className={`tile${wizard.field === field ? " on" : ""}`} data-field={field} onClick={() => setWizard({ ...wizard, field })}>
              {fieldCount(field) ? <span className="badge">{fieldCount(field)}</span> : null}
              {field === "교외시설" && wizard.loc?.type === "교외" ? <span className="rec">추천</span> : null}
              <span className="e"><FieldMark field={field} /></span>
              {field}
            </button>
          ))}
        </div>
        {wizard.field ? <div className="grp-t" style={{ marginTop: 14 }}><FieldMark field={wizard.field} /> {wizard.field} · 해당하는 것을 모두 눌러 주세요</div> : null}
        {wizard.field ? (
          <div className="srch"><input type="search" placeholder={`${wizard.field} 항목 검색`} value={wizard.iq} aria-label="항목 검색" onChange={(event) => setWizard({ ...wizard, iq: event.target.value })} /></div>
        ) : null}
        <div className="items" style={{ marginTop: 12 }}>
          {items.map((item) => {
            const key = `${item.field}::${item.item}`;
            const on = wizard.checked.includes(key);
            return (
              <button key={key} type="button" className={`item${on ? " on" : ""}`} onClick={() => setWizard({ ...wizard, checked: on ? wizard.checked.filter((row) => row !== key) : [...wizard.checked, key] })}>
                <span className="cb">{on ? "✓" : ""}</span>
                {item.item}
              </button>
            );
          })}
            <button type="button" className={`item etc${etcText ? " on" : ""}`} onClick={() => setWizard({ ...wizard, etcBy: { ...wizard.etcBy, [wizard.field]: etcText ? "" : " " } })}>
            <span className="cb">{etcText ? "✓" : ""}</span>
            기타(직접 쓰기)
          </button>
          {wizard.etcBy[wizard.field] ? (
            <div className="etcbox"><input className="fld" placeholder="메뉴에 없는 고장 내용을 적어 주세요" aria-label="기타 고장 내용" value={wizard.etcBy[wizard.field].trim()} onChange={(event) => setWizard({ ...wizard, etcBy: { ...wizard.etcBy, [wizard.field]: event.target.value || " " } })} /></div>
          ) : null}
        </div>
        <div className="check-note">
            <Field label="총괄표에 들어갈 조치 내용">
            <TextArea
              rows={3}
              maxLength={300}
              placeholder="예: 화장실 세면대 수도꼭지 누수를 수리했습니다."
              aria-label="총괄표에 들어갈 조치 내용"
              value={wizard.fixNote}
              style={{ minHeight: "4.6rem" }}
              onChange={(event) => setWizard({ ...wizard, fixNote: event.target.value.slice(0, 300) })}
            />
            <p className="note">점검 총괄표 ‘조치 내용’ 칸에 들어가요. {wizard.fixNote.length}/300</p>
          </Field>
        </div>
        <GuideSheet open={guideOpen} title={wizard.loc?.text ? `${wizard.loc.text} 점검 안내` : "점검 안내"} guideId={guideId} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => screen.formGuide)) setGuideOpen(false); }} />
        <div className="wbar"><div className="wbar-in">
          <button className="btn ghost" type="button" onClick={() => { if (!goBack((screen) => screen.tab === "report" && screen.step === wizard.step)) setWizard({ ...wizard, step: 1 }); }}>← 이전</button>
          <button className="btn" type="button" disabled={!count} onClick={() => setWizard({ ...wizard, step: 3 })}>{count ? `${count}건 선택 · 다음 →` : "문제를 골라 주세요"}</button>
        </div></div>
      </div>
    );
  }

  const keys = selectedKeys(wizard);
  return (
    <div>
      {keys.map((key) => {
        const [field, item] = key.split("::");
        const detail = wizard.details[key] || {
          thumb: "",
          memo: "",
          due: addDays(localDay(new Date().toISOString()), app.settings?.defaultDueDays || 7),
          owner: ownerIndex(app.people, field, wizard.loc?.id || "", app.locations),
          urgent: false,
          method: "",
        };
        const patch = (next: Partial<Detail>) => setWizard({ ...wizard, details: { ...wizard.details, [key]: { ...detail, ...next } } });
        return (
          <article key={key} className="card rep">
            <h5><FieldMark field={field} /> {item === "기타" ? wizard.etcBy[field]?.trim() || "기타" : item}</h5>
            <div className="sub">{field}{item === "기타" ? " · 기타" : ""}</div>
            <label className={`cam${detail.thumb ? " has" : ""}`}>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                aria-label="사진 찍기"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (!file) return;
                  setCompressing(true);
                  const stamp = `점검 · ${todayStamp()} · ${wizard.loc?.text || ""} · ${app.checkerName || "점검자"}`;
                  void compressPhoto(file, qualityOf(app.settings), stamp)
                    .then(({ blob }) => patch({ photo: blob, thumb: URL.createObjectURL(blob) }))
                    .finally(() => setCompressing(false));
                }}
              />
              {detail.thumb ? <img src={detail.thumb} alt="찍은 사진" /> : <>사진 찍기 · 앨범</>}
            </label>
            <button type="button" className={`switch${detail.urgent ? " on" : ""}`} role="switch" aria-checked={detail.urgent} onClick={() => patch({ urgent: !detail.urgent, due: !detail.urgent ? localDay(new Date().toISOString()) : detail.due })}>
              <span className="t">긴급 (사고 위험 · 사용 금지)<small>{detail.urgent ? "저장하면 관리자 화면에 바로 표시돼요." : "학생이 다칠 수 있으면 켜 주세요"}</small></span>
              <span className="k" />
            </button>
            <Field label="메모 (선택)">
              <TextArea placeholder="예: 3층 동쪽 계단 옆" value={detail.memo} onChange={(event) => patch({ memo: event.target.value })} />
            </Field>
            <details className="more">
              <summary>기한 · 조치방법 · 담당자</summary>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field label="조치기한">
                  <input className="fld" type="date" value={detail.due} onChange={(event) => patch({ due: event.target.value })} />
                </Field>
                <Field label="조치방법">
                  <select className="h-11 w-full rounded-xl border border-border bg-card px-3" value={detail.method} onChange={(event) => patch({ method: event.target.value })}>
                    <option value="">선택 안 함</option>
                    {METHODS.map((method) => <option key={method}>{method}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="조치 담당자 (장소 담당자가 기본)">
                <select className="h-11 w-full rounded-xl border border-border bg-card px-3" value={detail.owner} onChange={(event) => patch({ owner: Number(event.target.value) })}>
                  {app.people.map((person, index) => <option key={person.name} value={index}>{person.name}</option>)}
                </select>
              </Field>
            </details>
          </article>
        );
      })}
      <div className="wbar"><div className="wbar-in">
        <button className="btn ghost" type="button" onClick={() => { if (!goBack((screen) => screen.tab === "report" && screen.step === wizard.step)) setWizard({ ...wizard, step: 2 }); }}>← 이전</button>
        <button
          className="btn hot"
          type="button"
          disabled={compressing || Boolean(app.busy) || !keys.length}
          onClick={() => {
            const drafts: FaultDraft[] = keys.map((key) => {
              const [field, item] = key.split("::");
              const detail = wizard.details[key];
              const person = app.people[detail?.owner ?? 0];
              return {
                locId: wizard.loc?.id || "",
                locType: wizard.loc?.type || "교내",
                location: wizard.loc?.text || "",
                field,
                item: item === "기타" ? "기타(직접 입력)" : item,
                etc: item === "기타" ? wizard.etcBy[field]?.trim() || "" : "",
                memo: detail?.memo || "",
                urgent: Boolean(detail?.urgent),
                due: detail?.due || "",
                owner: person?.name || "",
                ownerEmail: person?.email || "",
                method: detail?.method || "",
                fixNote: clipFixNote(wizard.fixNote),
                photo: detail?.photo,
                stamp: `점검 · ${todayStamp()} · ${wizard.loc?.text || ""} · ${app.checkerName || "점검자"}`,
              };
            });
            void app.saveFaults(drafts).then(() => setWizard({ ...wizard, done: true, doneCount: drafts.length, urgentCount: drafts.filter((row) => row.urgent).length }));
          }}
        >
          {keys.length}건 알리기
        </button>
      </div></div>
    </div>
  );
}
