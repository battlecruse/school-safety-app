"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { guideGroupsFor, guideNote, guidePhotoSrc, type GuideItem } from "@/data/inspectionGuide";
import { addItemPhotos, applicableItems, progressOf, resumeSubmittedDraft, swipeStep, type CheckAnswer, type CheckMark } from "@/lib/checklist";
import { monthKey } from "@/lib/format";
import { commitScreen, goBack, historyTop, isApplyingHistory, subscribeScreen } from "@/lib/screen-history";
import { clipFixNote } from "@/lib/types";
import { compressPhoto } from "@/lib/photo";
import { qualityOf, useApp } from "./context";
import { askConfirm } from "./confirm";
import { StoredPhoto } from "./stored-photo";
import { Field, TextArea } from "./ui";

type PhotoDraft = { id: string; url: string; file?: Blob };

type DraftRow = { mark: CheckMark | ""; memo: string; spot: string; photos: PhotoDraft[] };

const MARKS: { id: CheckMark; label: string; name: string }[] = [
  { id: "O", label: "◯", name: "이상 없음" },
  { id: "T", label: "△", name: "보통, 관리자 확인" },
  { id: "X", label: "✕", name: "결함, 이상 있음" },
];

function draftKey(locId: string, ym: string, test: boolean) {
  return `safety.checklist.${locId}.${ym}${test ? ".test" : ""}`;
}

export function ChecklistScreen({
  locId,
  place,
  onBack,
  onDone,
}: {
  locId: string;
  place: string;
  onBack: () => void;
  onDone: (issues: number) => void;
}) {
  const app = useApp();
  const ym = monthKey(new Date());
  const testing = Boolean(app.settings?.testMode);
  const loc = app.locations.find((item) => item.id === locId);
  const items = useMemo(() => (loc ? applicableItems(loc.guideArea, loc.skipItems) : []), [loc]);
  const groups = useMemo(() => {
    const ids = new Set(items.map((item) => item.id));
    return guideGroupsFor(loc?.guideArea || "")
      .map((group) => ({ ...group, items: group.items.filter((item) => ids.has(item.id)) }))
      .filter((group) => group.items.length);
  }, [items, loc?.guideArea]);
  const saved = app.checklists.find((row) => row.locId === locId && row.ym === ym && Boolean(row.test) === testing);
  const [rows, setRows] = useState<Record<string, DraftRow>>({});
  const [fixNote, setFixNote] = useState("");
  const [hint, setHint] = useState<GuideItem | null>(null);
  const sawHint = useRef(false);
  useEffect(() => subscribeScreen((screen) => {
    if (!screen.hintId) setHint(null);
    else setHint((current) => current?.id === screen.hintId ? current : groups.flatMap((group) => group.items).find((item) => item.id === screen.hintId) || null);
  }), [groups]);
  useEffect(() => {
    if (!sawHint.current) {
      sawHint.current = true;
      const top = historyTop();
      const item = top?.hintId ? groups.flatMap((group) => group.items).find((row) => row.id === top.hintId) : null;
      if (item) {
        setHint(item);
        return;
      }
    }
    commitScreen({ hintId: hint?.id || "" });
    return () => { commitScreen({ hintId: "" }); };
  }, [groups, hint]);
  const [ready, setReady] = useState(false);
  const skipDraft = useRef(false);
  const dirty = useRef(false);
  const locked = Boolean(app.busy);

  useEffect(() => {
    const fromSheet = saved
      ? Object.fromEntries(saved.answers.map((row) => [row.itemId, { mark: row.mark, memo: row.memo, spot: row.spot || "", photos: row.photos.map((photo) => ({ ...photo })) }]))
      : null;
    let fromLocal: { rows?: Record<string, DraftRow>; fixNote?: string; edited?: boolean; baseSubmittedAt?: string } | null = null;
    try {
      fromLocal = JSON.parse(localStorage.getItem(draftKey(locId, ym, testing)) || "null");
    } catch {
      fromLocal = null;
    }
    const resume = resumeSubmittedDraft(saved, fromLocal);
    if (saved?.status === "제출" && fromLocal && !resume) localStorage.removeItem(draftKey(locId, ym, testing));
    const source = (resume?.rows || fromSheet || fromLocal?.rows || {}) as Record<string, DraftRow | undefined>;
    const next: Record<string, DraftRow> = {};
    for (const item of items) {
      const row = source[item.id];
      next[item.id] = { mark: row?.mark || "", memo: row?.memo || "", spot: row?.spot || "", photos: row?.photos || [] };
    }
    setRows(next);
    setFixNote(resume ? resume.fixNote : saved ? saved.fixNote : fromLocal?.fixNote || "");
    dirty.current = false;
    setReady(true);
  }, [locId, ym, saved, items, testing]);

  useEffect(() => {
    if (!ready || skipDraft.current) return;
    if (saved?.status === "제출" && !dirty.current) return;
    const answers = Object.fromEntries(Object.entries(rows).map(([id, row]) => [id, { mark: row.mark, memo: row.memo, spot: row.spot, photos: row.photos.filter((photo) => !photo.file) }]));
    const draft = saved?.status === "제출"
      ? { rows: answers, fixNote, edited: true, baseSubmittedAt: saved.submittedAt }
      : { rows: answers, fixNote };
    localStorage.setItem(draftKey(locId, ym, testing), JSON.stringify(draft));
  }, [rows, fixNote, ready, locId, ym, testing, saved?.status, saved?.submittedAt]);

  const answers: CheckAnswer[] = items.map((item) => ({
    itemId: item.id,
    mark: rows[item.id]?.mark || "",
    memo: rows[item.id]?.memo || "",
    spot: rows[item.id]?.spot || "",
    photos: (rows[item.id]?.photos || []).map(({ id, url }) => ({ id, url })),
  }));
  const progress = progressOf(items, answers);
  const note = loc ? guideNote(loc.guideArea) : "";

  function patch(itemId: string, next: Partial<DraftRow>) {
    if (locked) return;
    dirty.current = true;
    setRows((current) => {
      const prev = current[itemId] || { mark: "" as const, memo: "", spot: "", photos: [] as PhotoDraft[] };
      return { ...current, [itemId]: { ...prev, ...next } };
    });
  }

  async function addPhotos(itemId: string, files: FileList | null) {
    if (locked || !files?.length) return;
    dirty.current = true;
    const made: PhotoDraft[] = [];
    for (const file of [...files]) {
      const { blob } = await compressPhoto(file, qualityOf(app.settings), `${place} ${itemId}`);
      made.push({ id: "", url: URL.createObjectURL(blob), file: blob });
    }
    setRows((current) => addItemPhotos(current, itemId, made));
  }

  function payload() {
    return {
      locId,
      ym,
      fixNote,
      answers: items.map((item) => ({
        itemId: item.id,
        mark: rows[item.id]?.mark || ("" as const),
        memo: rows[item.id]?.memo || "",
        spot: rows[item.id]?.spot || "",
        photos: (rows[item.id]?.photos || []).filter((photo) => !photo.file).map(({ id, url }) => ({ id, url })),
        files: (rows[item.id]?.photos || []).flatMap((photo) => (photo.file ? [photo.file] : [])),
      })),
    };
  }

  async function save(submit: boolean) {
    if (locked) return;
    if (submit && progress.done < progress.total) return;
    if (submit && !(await askConfirm({ title: "점검을 제출할까요?", body: "이 점검 내용을 제출해요.", ok: "제출" }))) return;
    const inflight = new Set(items.flatMap((item) => (rows[item.id]?.photos || []).filter((photo) => photo.file).map((photo) => photo.url)));
    const stored = await app.saveChecklist({ ...payload(), submit });
    if (!stored) return;
    if (submit) {
      skipDraft.current = true;
      localStorage.removeItem(draftKey(locId, ym, testing));
      onDone(answers.filter((row) => row.mark === "X").length);
      return;
    }
    if (saved?.status === "제출") {
      dirty.current = true;
      setRows((current) => {
        const next = { ...current };
        for (const answer of stored) {
          const prev = next[answer.itemId] || { mark: "" as const, memo: "", spot: "", photos: [] as PhotoDraft[] };
          const extras = prev.photos.filter((photo) => photo.file && !inflight.has(photo.url));
          next[answer.itemId] = { ...prev, photos: [...answer.photos.map((photo) => ({ id: photo.id, url: photo.url })), ...extras] };
        }
        return next;
      });
    }
  }

  function markAll() {
    if (locked) return;
    void askConfirm({ title: "모두 ◯로 표시할까요?", body: "모든 항목을 ◯ 이상 없음으로 표시해요.", ok: "표시" }).then((ok) => {
      if (!ok || locked) return;
    dirty.current = true;
    const next: Record<string, DraftRow> = {};
    for (const item of items) {
      const row = rows[item.id];
      next[item.id] = { mark: "O", memo: row?.memo || "", spot: row?.spot || "", photos: row?.photos || [] };
    }
    setRows(next);
    });
  }

  if (!loc?.guideArea || !items.length) {
    return (
      <div className="card">
        <p>이 장소는 점검 분야가 아직 없어요. 관리자에게 점검 분야를 정해 달라고 해 주세요.</p>
        <button className="btn ghost" type="button" onClick={onBack}>← 장소 다시 고르기</button>
      </div>
    );
  }

  return (
    <div className="ck-pad">
      <div className="picked">
        <span className="pin" />
        <div className="nm"><b>{place}</b><small>{loc.guideArea} · {saved?.status === "제출" ? "제출한 점검을 고치는 중" : "이번 달 점검"}</small></div>
        <button className="mini" type="button" onClick={onBack}>바꾸기</button>
      </div>
      <div className="ck-prog" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label={`${progress.done}/${progress.total} 항목`}>
        <i style={{ width: progress.total ? `${(progress.done / progress.total) * 100}%` : "0%" }} />
      </div>
      <p className="ck-count">{progress.done}/{progress.total} 항목</p>
      <button className="mini" type="button" disabled={locked} onClick={markAll}>모두 ◯</button>
      {note ? <p className="note">{note}</p> : null}
      {groups.map((group) => (
        <section key={group.id} className="ck-group">
          <h3>{group.title}</h3>
          {group.items.map((item) => {
            const row = rows[item.id] || { mark: "", memo: "", spot: "", photos: [] };
            return (
              <article key={item.id} className="ck-item">
                <p>{item.title}</p>
                <div className="ck-marks" role="group" aria-label={`${item.title} 판정`}>
                  {MARKS.map((mark) => (
                    <button
                      key={mark.id}
                      type="button"
                      className={`mark ${mark.id.toLowerCase()}${row.mark === mark.id ? " on" : ""}`}
                      aria-pressed={row.mark === mark.id}
                      disabled={locked}
                      onClick={() => patch(item.id, { mark: mark.id })}
                    >
                      {mark.label}
                      <small>{mark.name}</small>
                    </button>
                  ))}
                </div>
                <button className="guide-link" type="button" onClick={() => setHint(item)}>판정 도움말</button>
                {row.mark === "T" || row.mark === "X" ? (
                  <div className="ck-extra">
                    <label className="mini">
                      사진
                      <input className="sr-only" type="file" accept="image/*" capture="environment" multiple disabled={locked} aria-label={`${item.title} 사진`} onChange={(event) => void addPhotos(item.id, event.target.files)} />
                    </label>
                    {row.photos.length ? (
                      <div className="ck-thumbs">
                        {row.photos.map((photo, index) => (
                          <StoredPhoto key={`${photo.id || photo.url}-${index}`} id={photo.id} url={photo.url} alt="" />
                        ))}
                      </div>
                    ) : null}
                    <input className="fld" maxLength={80} placeholder="한 줄 메모" disabled={locked} aria-label={`${item.title} 메모`} value={row.memo} onChange={(event) => patch(item.id, { memo: event.target.value.slice(0, 80) })} />
                    <input className="fld" maxLength={40} placeholder="위치·부위 (선택)" disabled={locked} aria-label={`${item.title} 위치·부위`} value={row.spot} onChange={(event) => patch(item.id, { spot: event.target.value.slice(0, 40) })} />
                  </div>
                ) : null}
              </article>
            );
          })}
        </section>
      ))}
      <div className="check-note">
        <Field label="조치·수정 내용 (선택)">
          <TextArea rows={3} maxLength={300} placeholder="예: 화장실 세면대 수도꼭지 누수를 수리했습니다." disabled={locked} aria-label="조치·수정 내용" value={fixNote} style={{ minHeight: "4.6rem" }} onChange={(event) => { if (locked) return; dirty.current = true; setFixNote(clipFixNote(event.target.value)); }} />
          <p className="note">{fixNote.length}/300</p>
        </Field>
      </div>
      {hint ? <HintSheet item={hint} onClose={() => { if (!isApplyingHistory() && !goBack((screen) => Boolean(screen.hintId))) setHint(null); }} /> : null}
      <div className="wbar"><div className="wbar-in">
        <button className="btn ghost" type="button" disabled={Boolean(app.busy)} onClick={() => void save(false)}>임시 저장</button>
        <button className="btn" type="button" disabled={Boolean(app.busy) || progress.done < progress.total} onClick={() => void save(true)}>
          {progress.done < progress.total ? `${progress.total - progress.done}개 남음` : "제출"}
        </button>
      </div></div>
    </div>
  );
}

function HintSheet({ item, onClose }: { item: GuideItem; onClose: () => void }) {
  const photos = item.photos;
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState("");
  const startX = useRef(0);
  const current = photos[index];
  useEffect(() => {
    const urls = photos.map((photo) => guidePhotoSrc(photo.src)).filter(Boolean);
    navigator.serviceWorker?.controller?.postMessage({ type: "CACHE_GUIDE", urls });
  }, [photos]);
  return createPortal(
    <div className="gsheet-back" onClick={onClose}>
      <div className="gsheet" role="dialog" aria-modal="true" aria-label={`${item.title} 판정 도움말`} onClick={(event) => event.stopPropagation()}>
        <h3>{item.title}<button className="xbtn" type="button" aria-label="닫기" onClick={onClose}>✕</button></h3>
        <p className="glab">확인할 것</p>
        <ul>{item.checks.map((line) => <li key={line}>{line}</li>)}</ul>
        {item.generic ? <p className="note">이 항목은 안내서에 판정 문장이 없어 공통 기준을 씁니다.</p> : null}
        <p className="gmark good">◯ {item.good.join(" / ") || "이상 없음"}</p>
        <p className="gmark mid">△ {item.mid.join(" / ") || "보통·관리자 확인 필요"}</p>
        <p className="gmark bad">✕ {item.bad.join(" / ") || "결함·이상 있음"}</p>
        {current ? (
          <div
            className="ck-swipe"
            onTouchStart={(event) => { startX.current = event.changedTouches[0]?.clientX || 0; }}
            onTouchEnd={(event) => setIndex((value) => swipeStep(value, photos.length, (event.changedTouches[0]?.clientX || 0) - startX.current))}
          >
            <button type="button" className="mini" aria-label="이전 사진" disabled={index === 0} onClick={() => setIndex((value) => value - 1)}>이전</button>
            <button type="button" className="ck-shot" onClick={() => setZoom(guidePhotoSrc(current.src))}>
              <img src={guidePhotoSrc(current.src)} alt={current.caption || "점검 예시"} />
              {current.kind === "form" ? <span className="pill gray">점검표 예시</span> : null}
              {current.mark ? <span className={`pill ${current.mark === "O" ? "ok" : current.mark === "T" ? "bad" : "red"}`}>{current.mark === "O" ? "◯" : current.mark === "T" ? "△" : "✕"}</span> : null}
            </button>
            <button type="button" className="mini" aria-label="다음 사진" disabled={index >= photos.length - 1} onClick={() => setIndex((value) => value + 1)}>다음</button>
            {current.caption ? <p className="gex">{current.caption}</p> : null}
            <p className="note">{index + 1}/{photos.length} · 사진을 누르면 크게 봅니다</p>
          </div>
        ) : null}
        {zoom ? (
          <button type="button" className="ck-zoom" aria-label="크게 보기 닫기" onClick={() => setZoom("")}>
            <img src={zoom} alt="" />
          </button>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

