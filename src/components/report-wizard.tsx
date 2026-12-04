"use client";

import { useState } from "react";
import { FIELD_ICON } from "@/lib/catalog";
import { addDays, deputyActive, localDay, locText, placeCycle, todayStamp } from "@/lib/format";
import { compressPhoto } from "@/lib/photo";
import { FIELDS, METHODS, type Location, type Person } from "@/lib/types";
import { qualityOf, useApp, type FaultDraft } from "./context";
import { Button, Field, Input, TextArea } from "./ui";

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
  loc: { id: string; type: "교내" | "교외"; text: string } | null;
  field: string;
  checked: string[];
  etcBy: Record<string, string>;
  q: string;
  iq: string;
  details: Record<string, Detail>;
  done: boolean;
  doneCount: number;
  urgentCount: number;
};

const OUTDOOR = /운동장|놀이|담장|울타리|통학로|교문|화단|주차/;

export function emptyWizard(): Wizard {
  return { step: 1, loc: null, field: "", checked: [], etcBy: {}, q: "", iq: "", details: {}, done: false, doneCount: 0, urgentCount: 0 };
}

export function bootWizard(boot: "menu" | "photo" | null, locations: Location[]): Wizard {
  if (!boot) return emptyWizard();
  const loc = locations.find((item) => item.id === "L005") || locations[0];
  if (!loc) return emptyWizard();
  const picked = { id: loc.id, type: loc.type, text: locText(loc) };
  if (boot === "photo") {
    const key = "전기::콘센트 파손·탄 자국";
    return { ...emptyWizard(), step: 3, loc: picked, field: "전기", checked: [key] };
  }
  return { ...emptyWizard(), step: 2, loc: picked, field: "전기" };
}

function ownerIndex(people: Person[], field: string, locId: string, locations: Location[]) {
  const loc = locations.find((item) => item.id === locId);
  if (loc) {
    const email = (deputyActive(loc) ? loc.deputyEmail : loc.ownerEmail).toLowerCase();
    const index = people.findIndex((person) => person.email && person.email.toLowerCase() === email);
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
    return (
      <section className="rounded-2xl bg-white p-6 text-center shadow-sm">
        <p className="text-3xl">🎉</p>
        <h2 className="mt-2 text-lg font-semibold">{wizard.doneCount}건 신고 완료!</h2>
        <p className="mt-2 text-sm text-muted-foreground">처리 현황에서 접수 상태를 볼 수 있어요.{wizard.urgentCount ? ` 긴급 ${wizard.urgentCount}건은 관리자 화면에 바로 표시돼요.` : ""}</p>
        <div className="mt-4 grid gap-2">
          <Button onClick={() => setWizard({ ...emptyWizard(), loc: wizard.loc, field: wizard.loc?.type === "교외" ? "교외시설" : "" })}>같은 장소에서 하나 더</Button>
          <Button variant="outline" onClick={() => setWizard(emptyWizard())}>다른 장소 신고</Button>
          <Button variant="secondary" onClick={onHome}>홈으로</Button>
        </div>
      </section>
    );
  }

  if (wizard.step === 1) {
    const picked = wizard.loc ? app.locations.find((loc) => loc.id === wizard.loc?.id) : undefined;
    const status = picked ? placeCycle(picked, app.records, app.settings?.checkDay || 4) : null;
    const buildings = [...new Set(shown.filter((loc) => loc.type !== "교외").map((loc) => loc.building || "기타"))];
    return (
      <div>
        <h2 className="text-lg font-semibold">어디인가요?</h2>
        <p className="text-xs text-muted-foreground">고장 신고 · 1/3단계</p>
        <Input className="mt-3" type="search" placeholder="장소 검색 (예: 과학실, 2층)" value={wizard.q} aria-label="장소 검색" onChange={(event) => setWizard({ ...wizard, q: event.target.value })} />
        {frequent.length && !q ? (
          <div className="mt-4">
            <p className="text-sm font-semibold">자주 가는 장소</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {frequent.map((loc) => (
                <button key={loc.id} className="rounded-full border bg-white px-3 py-1 text-sm" onClick={() => pick({ id: loc.id, type: loc.type, text: locText(loc) })}>
                  {loc.fav ? "⭐ " : loc.type === "교외" ? "🌳 " : ""}{locText(loc)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div className="mt-4 space-y-3">
          {buildings.map((building) => {
            const floors = [...new Set(shown.filter((loc) => loc.type !== "교외" && (loc.building || "기타") === building).map((loc) => loc.floor || "층 없음"))];
            return (
              <section key={building}>
                <p className="text-sm font-semibold">{building}</p>
                {floors.map((floor) => (
                  <div key={floor} className="mt-1">
                    <p className="text-xs text-muted-foreground">{floor}</p>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {shown.filter((loc) => loc.type !== "교외" && (loc.building || "기타") === building && (loc.floor || "층 없음") === floor).map((loc) => (
                        <button key={loc.id} className={`rounded-full border px-3 py-1 text-sm ${wizard.loc?.id === loc.id ? "border-primary bg-accent" : "bg-white"}`} onClick={() => pick({ id: loc.id, type: loc.type, text: locText(loc) })}>
                          {loc.place || locText(loc)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            );
          })}
          {shown.some((loc) => loc.type === "교외") ? (
            <section>
              <p className="text-sm font-semibold">교외</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {shown.filter((loc) => loc.type === "교외").map((loc) => (
                  <button key={loc.id} className={`rounded-full border px-3 py-1 text-sm ${wizard.loc?.id === loc.id ? "border-primary bg-accent" : "bg-white"}`} onClick={() => pick({ id: loc.id, type: loc.type, text: locText(loc) })}>
                    🌳 {locText(loc)}
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
        <div className="mt-4 rounded-2xl bg-white p-3 shadow-sm">
          <p className="text-sm font-semibold">목록에 없는 장소</p>
          <div className="mt-2 flex gap-2">
            <Input value={free} placeholder="예: 본관 뒤 자전거 보관대" aria-label="직접 입력 장소" onChange={(event) => setFree(event.target.value)} />
            <Button
              variant="outline"
              disabled={!free.trim()}
              onClick={() => {
                const text = free.trim();
                pick({ id: "", type: OUTDOOR.test(text) ? "교외" : "교내", text });
                setFree("");
              }}
            >
              입력
            </Button>
          </div>
        </div>
        {wizard.loc ? (
          <div className="mt-4 rounded-2xl bg-white p-4 shadow-sm">
            <p className="text-sm text-muted-foreground">이 장소를 둘러보셨나요?</p>
            <p className="mt-1 font-semibold">📍 {wizard.loc.text}</p>
            {picked && status ? (
              <p className="mt-1 text-xs text-muted-foreground">담당 {picked.owner || "미지정"} · {status.cycle} · {status.period} {status.state === "done" ? (status.lastBad ? "이상 있음" : "점검 완료") : status.state === "over" ? "기한 지남" : "이번 주기 미점검"}</p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">직접 입력한 장소는 점검 현황 숫자에 들어가지 않아요. 고장 신고는 할 수 있어요.</p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button className="bg-green-600 hover:bg-green-700" disabled={!wizard.loc.id} onClick={() => wizard.loc?.id && void app.saveOk([wizard.loc.id]).then(onHome)}>✅ 이상 없어요</Button>
              <Button className="bg-[#e5484d] hover:bg-[#e5484d]/90" onClick={() => setWizard({ ...wizard, step: 2, field: wizard.field || (wizard.loc?.type === "교외" ? "교외시설" : "소방") })}>⚠️ 고장 있어요</Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  if (wizard.step === 2) {
    const count = selectedKeys(wizard).length;
    return (
      <div>
        <h2 className="text-lg font-semibold">무엇이 문제인가요?</h2>
        <p className="text-xs text-muted-foreground">고장 신고 · 2/3단계 · 📍 {wizard.loc?.text}</p>
        {selectedKeys(wizard).length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {selectedKeys(wizard).map((key) => {
              const [field, item] = key.split("::");
              const label = item === "기타" ? wizard.etcBy[field]?.trim() || "기타" : item;
              return (
                <button key={key} className="rounded-full bg-accent px-3 py-1 text-sm" onClick={() => setWizard(item === "기타" ? { ...wizard, etcBy: { ...wizard.etcBy, [field]: "" } } : { ...wizard, checked: wizard.checked.filter((row) => row !== key) })}>
                  {label} ✕
                </button>
              );
            })}
          </div>
        ) : null}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {FIELDS.map((field) => (
            <button key={field} className={`rounded-2xl border bg-white p-3 text-sm ${wizard.field === field ? "border-primary ring-2 ring-primary" : ""}`} data-field={field} onClick={() => setWizard({ ...wizard, field })}>
              <span className="block text-xl">{FIELD_ICON[field]}</span>
              {field}
            </button>
          ))}
        </div>
        {items.length > 8 ? (
          <Input className="mt-3" type="search" placeholder={`${wizard.field} 항목 검색`} value={wizard.iq} aria-label="항목 검색" onChange={(event) => setWizard({ ...wizard, iq: event.target.value })} />
        ) : null}
        <div className="mt-3 space-y-2">
          {items.map((item) => {
            const key = `${item.field}::${item.item}`;
            const on = wizard.checked.includes(key);
            return (
              <button key={key} className={`flex w-full items-center gap-2 rounded-xl border bg-white px-3 py-2 text-left text-sm ${on ? "border-primary bg-accent" : ""}`} onClick={() => setWizard({ ...wizard, checked: on ? wizard.checked.filter((row) => row !== key) : [...wizard.checked, key] })}>
                <span className="grid size-5 place-items-center rounded border text-xs">{on ? "✓" : ""}</span>
                {item.item}
              </button>
            );
          })}
          <button className={`flex w-full items-center gap-2 rounded-xl border bg-white px-3 py-2 text-left text-sm ${etcText ? "border-primary" : ""}`} onClick={() => setWizard({ ...wizard, etcBy: { ...wizard.etcBy, [wizard.field]: etcText ? "" : " " } })}>
            <span className="grid size-5 place-items-center rounded border text-xs">{etcText ? "✓" : ""}</span>
            ✏️ {wizard.field || "이 분야"} 기타
          </button>
          {wizard.etcBy[wizard.field] ? (
            <Input placeholder="메뉴에 없는 고장 내용을 적어 주세요" aria-label="기타 고장 내용" value={wizard.etcBy[wizard.field].trim()} onChange={(event) => setWizard({ ...wizard, etcBy: { ...wizard.etcBy, [wizard.field]: event.target.value || " " } })} />
          ) : null}
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" onClick={() => setWizard({ ...wizard, step: 1 })}>← 이전</Button>
          <Button disabled={!count} onClick={() => setWizard({ ...wizard, step: 3 })}>{count ? `${count}건 선택 · 다음 →` : "문제를 골라 주세요"}</Button>
        </div>
      </div>
    );
  }

  const keys = selectedKeys(wizard);
  return (
    <div>
      <h2 className="text-lg font-semibold">사진·긴급 여부</h2>
      <p className="text-xs text-muted-foreground">고장 신고 · 3/3단계 · 📍 {wizard.loc?.text} · {keys.length}건</p>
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
          <article key={key} className="mt-3 rounded-2xl bg-white p-4 shadow-sm">
            <h3 className="font-semibold">{FIELD_ICON[field] || "📌"} {item === "기타" ? wizard.etcBy[field]?.trim() || "기타" : item}</h3>
            <p className="text-xs text-muted-foreground">{field}{item === "기타" ? " · 기타" : ""}</p>
            <label className="mt-3 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed bg-[#f4f6fb] text-sm">
              <input
                className="sr-only"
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
              {detail.thumb ? <img src={detail.thumb} alt="찍은 사진" className="max-h-40 rounded-xl" /> : <span>📷 사진 찍기<br />또는 앨범에서 고르기</span>}
            </label>
            <label className="mt-3 flex items-center justify-between gap-3 text-sm">
              <span>🚨 긴급 (사고 위험 · 사용 금지)<small className="block text-muted-foreground">{detail.urgent ? "저장하면 관리자 화면에 바로 표시돼요." : "학생이 다칠 수 있으면 켜 주세요"}</small></span>
              <input type="checkbox" checked={detail.urgent} onChange={(event) => patch({ urgent: event.target.checked, due: event.target.checked ? localDay(new Date().toISOString()) : detail.due })} />
            </label>
            <Field label="메모 (선택)">
              <TextArea placeholder="예: 3층 동쪽 계단 옆" value={detail.memo} onChange={(event) => patch({ memo: event.target.value })} />
            </Field>
            <details className="mt-2 rounded-xl bg-[#f4f6fb] px-3 py-2 text-sm">
              <summary>기한 · 조치방법 · 담당자</summary>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Field label="조치기한">
                  <Input type="date" value={detail.due} onChange={(event) => patch({ due: event.target.value })} />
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
      <div className="mt-4 flex gap-2">
        <Button variant="outline" onClick={() => setWizard({ ...wizard, step: 2 })}>← 이전</Button>
        <Button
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
                photo: detail?.photo,
                stamp: `점검 · ${todayStamp()} · ${wizard.loc?.text || ""} · ${app.checkerName || "점검자"}`,
              };
            });
            void app.saveFaults(drafts).then(() => setWizard({ ...wizard, done: true, doneCount: drafts.length, urgentCount: drafts.filter((row) => row.urgent).length }));
          }}
        >
          🚀 {keys.length}건 신고하기
        </Button>
      </div>
    </div>
  );
}
