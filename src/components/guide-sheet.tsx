"use client";

import { useMemo, useState } from "react";
import { GUIDE_SOURCE, INSPECTION_GUIDE, guideGroupsFor, guideNote, guidePhotoSrc, type GuideGroup, type GuideItem } from "@/data/inspectionGuide";

function ItemBody({ item }: { item: GuideItem }) {
  const marks = [
    item.good.length ? { key: "good", mark: "◯", label: "상태좋음/이상없음", lines: item.good } : null,
    item.mid.length ? { key: "mid", mark: "△", label: "보통/관리자확인필요", lines: item.mid } : null,
    item.bad.length ? { key: "bad", mark: "✕", label: "결함/이상있음", lines: item.bad } : null,
  ].filter((row): row is { key: string; mark: string; label: string; lines: string[] } => Boolean(row));
  return (
    <div className="gbody">
      <p className="glab">확인할 것</p>
      <ul>{item.checks.map((line) => <li key={line}>{line}</li>)}</ul>
      {marks.map((row) => (
        <div key={row.key}>
          <p className={`gmark ${row.key}`}><b>{row.mark}</b> {row.label}</p>
          <ul>{row.lines.map((line) => <li key={line}>{line}</li>)}</ul>
        </div>
      ))}
      {item.examples.length ? (
        <p className="gex">예시 · {item.examples.join(" · ")}</p>
      ) : null}
      {item.photos.length ? (
        <div className="gphotos">
          {item.photos.map((photo) => (
            <figure key={photo.src}>
              <img src={guidePhotoSrc(photo.src)} alt={photo.caption || "점검 예시"} />
              {photo.caption ? <figcaption>{photo.caption}</figcaption> : null}
            </figure>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Groups({ groups, query }: { groups: GuideGroup[]; query: string }) {
  const q = query.trim();
  const shown = groups.map((group) => ({
    ...group,
    items: group.items.filter((item) => !q || `${item.id} ${item.title} ${item.checks.join(" ")}`.includes(q)),
  })).filter((group) => group.items.length);
  if (!shown.length) return <p className="note">찾는 항목이 없어요.</p>;
  return (
    <>
      {shown.map((group) => (
        <section key={group.id}>
          <h4 className="gtitle">{group.id} {group.title}</h4>
          {group.items.map((item) => (
            <details key={item.id} className="gitem">
              <summary>{item.id} {item.title}</summary>
              <ItemBody item={item} />
            </details>
          ))}
        </section>
      ))}
    </>
  );
}

export function GuideSheet({
  open,
  title,
  guideId,
  browse,
  onClose,
}: {
  open: boolean;
  title: string;
  guideId?: string;
  browse?: boolean;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState(INSPECTION_GUIDE[0]?.id || "1");
  const groups = useMemo(() => {
    if (!browse) return guideGroupsFor(guideId || "");
    const picked = INSPECTION_GUIDE.find((row) => row.id === area);
    return picked?.groups || [];
  }, [area, browse, guideId]);
  if (!open) return null;
  const note = guideId ? guideNote(guideId) : "";
  return (
    <div className="gsheet-back" onClick={onClose}>
      <div className="gsheet" role="dialog" aria-modal="true" aria-label={title} onClick={(event) => event.stopPropagation()}>
        <div className="gsheet-h">
          <h3>{title}</h3>
          <button type="button" className="mini" onClick={onClose}>닫기</button>
        </div>
        {browse ? (
          <>
            <input className="fld" type="search" value={query} placeholder="항목 검색" aria-label="점검 안내 검색" onChange={(event) => setQuery(event.target.value)} />
            <div className="gareas">
              {INSPECTION_GUIDE.map((row) => (
                <button key={row.id} type="button" className={area === row.id ? "on" : ""} onClick={() => setArea(row.id)}>{row.id}. {row.title}</button>
              ))}
            </div>
          </>
        ) : null}
        {!browse && !groups.length ? <p className="note">이 장소의 점검 분야가 아직 없어요. 관리자가 장소·담당자에서 점검 분야를 고르면 그 항목이 나와요.</p> : null}
        {note ? <p className="note">{note}</p> : null}
        <Groups groups={groups} query={browse ? query : ""} />
        <p className="gsrc">{GUIDE_SOURCE}</p>
      </div>
    </div>
  );
}
