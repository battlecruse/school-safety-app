"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { guidePhotoSrc } from "@/data/inspectionGuide";
import { checklistBoard, checklistReminder, type BoardPlace } from "@/lib/checklist";
import { useApp } from "./context";
import { HintSheetLite } from "./hint-lite";

export function ChecklistBoard({ ym, label }: { ym: string; label: string }) {
  const app = useApp();
  const board = checklistBoard(app.locations, app.checklists, app.records, ym);
  const [filter, setFilter] = useState<"all" | "X" | "T" | "miss">("all");
  const [open, setOpen] = useState<string>("");
  const [detail, setDetail] = useState<{ locId: string; itemId: string } | null>(null);
  const [copied, setCopied] = useState("");
  const shown = board.places.filter((place) => {
    if (filter === "X") return place.counts.X > 0;
    if (filter === "T") return place.counts.T > 0;
    if (filter === "miss") return !place.submitted;
    return true;
  });
  const reminder = checklistReminder(app.settings?.schoolName || "학교", label, board.places);
  const current = detail ? shown.find((place) => place.locId === detail.locId) || board.places.find((place) => place.locId === detail.locId) : undefined;
  const cell = current?.items.find((row) => row.item.id === detail?.itemId);

  return (
    <section className="card ck-board">
      <h4>체크리스트 한눈에</h4>
      <p className="ck-sum">제출 {board.submitted}/{board.total} 장소 · ◯ {board.marks.O} / △ {board.marks.T} / ✕ {board.marks.X} · 조치 미완료 ✕ {board.openX}</p>
      <div className="ck-filters" role="tablist" aria-label="체크리스트 필터">
        {([
          ["all", "전체"],
          ["X", "✕만"],
          ["T", "△만"],
          ["miss", "미제출"],
        ] as const).map(([id, text]) => (
          <button key={id} type="button" role="tab" aria-selected={filter === id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>{text}</button>
        ))}
      </div>
      <div className="ck-cards">
        {shown.map((place) => (
          <PlaceCard key={place.locId} place={place} open={open === place.locId || (open === "" && place.counts.X > 0 && shown[0]?.locId === place.locId)} onToggle={() => setOpen(open === place.locId ? "closed" : place.locId)} onCell={(itemId) => setDetail({ locId: place.locId, itemId })} />
        ))}
        {!shown.length ? <p className="note">해당하는 장소가 없어요.</p> : null}
      </div>
      <div className="ck-table">
        <table>
          <thead>
            <tr><th>장소</th><th>분야</th><th>◯</th><th>△</th><th>✕</th><th>상태</th></tr>
          </thead>
          <tbody>
            {shown.map((place) => (
              <PlaceRows key={place.locId} place={place} open={open === place.locId} onToggle={() => setOpen(open === place.locId ? "" : place.locId)} onCell={(itemId) => setDetail({ locId: place.locId, itemId })} />
            ))}
          </tbody>
        </table>
      </div>
      {reminder ? (
        <button className="btn ghost" type="button" onClick={() => void navigator.clipboard.writeText(reminder).then(() => setCopied("미제출 안내문을 복사했어요."))}>미제출 담당자 알림 문구 복사</button>
      ) : null}
      {copied ? <p className="note">{copied}</p> : null}
      {cell && typeof document !== "undefined" ? createPortal(
        <div className="gsheet-back" onClick={() => setDetail(null)}>
          <div className="gsheet" role="dialog" aria-modal="true" aria-label={cell.item.title} onClick={(event) => event.stopPropagation()}>
            <h3>{current?.name}<button className="xbtn" type="button" aria-label="닫기" onClick={() => setDetail(null)}>✕</button></h3>
            <p>{cell.item.title}</p>
            <p className={`gmark ${cell.answer?.mark === "O" ? "good" : cell.answer?.mark === "T" ? "mid" : cell.answer?.mark === "X" ? "bad" : ""}`}>
              {cell.answer?.mark === "O" ? "◯ 이상 없음" : cell.answer?.mark === "T" ? "△ 관리자 확인" : cell.answer?.mark === "X" ? "✕ 이상 있음" : "— 미응답"}
            </p>
            {cell.answer?.memo ? <p>메모: {cell.answer.memo}</p> : null}
            {cell.answer?.photos.length ? (
              <div className="ck-thumbs">
                {cell.answer.photos.map((photo) => <img key={photo.id || photo.url} src={guidePhotoSrc(photo.url)} alt="" />)}
              </div>
            ) : null}
            <HintSheetLite item={cell.item} />
          </div>
        </div>,
        document.body,
      ) : null}
    </section>
  );
}

function marks(place: BoardPlace) {
  return (
    <span className="ck-chips">
      <i className="o">◯ {place.counts.O}</i>
      <i className="t">△ {place.counts.T}</i>
      <i className="x">✕ {place.counts.X}</i>
      {!place.submitted ? <i className="n">미제출</i> : null}
    </span>
  );
}

function cells(place: BoardPlace, onCell: (itemId: string) => void) {
  return (
    <div className="ck-grid">
      {place.items.map((row) => (
        <button key={row.item.id} type="button" className={`ck-cell ${row.answer?.mark || "blank"}`} onClick={() => onCell(row.item.id)}>
          {row.answer?.mark === "O" ? "◯" : row.answer?.mark === "T" ? "△" : row.answer?.mark === "X" ? "✕" : "—"}
          <small>{row.item.title}</small>
        </button>
      ))}
    </div>
  );
}

function PlaceCard({ place, open, onToggle, onCell }: { place: BoardPlace; open: boolean; onToggle: () => void; onCell: (itemId: string) => void }) {
  return (
    <article className="ck-card">
      <button type="button" className="ck-card-h" aria-expanded={open} onClick={onToggle}>
        <b>{place.name}</b>
        <small>{place.area} · {place.owner}</small>
        {marks(place)}
      </button>
      {open ? cells(place, onCell) : null}
    </article>
  );
}

function PlaceRows({ place, open, onToggle, onCell }: { place: BoardPlace; open: boolean; onToggle: () => void; onCell: (itemId: string) => void }) {
  return (
    <>
      <tr>
        <td><button type="button" className="linkb" aria-expanded={open} onClick={onToggle}>{place.name}</button><small>{place.owner}</small></td>
        <td>{place.area}</td>
        <td>{place.counts.O}</td>
        <td>{place.counts.T}</td>
        <td>{place.counts.X}</td>
        <td>{place.submitted ? "제출" : "미제출"}</td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={6}>{cells(place, onCell)}</td>
        </tr>
      ) : null}
    </>
  );
}
