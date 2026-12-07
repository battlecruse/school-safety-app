"use client";

import { useEffect, useRef, useState } from "react";
import { guidePhotoSrc, type GuideItem } from "@/data/inspectionGuide";
import { swipeStep } from "@/lib/checklist";

export function HintSheetLite({ item }: { item: GuideItem }) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState("");
  const photo = item.photos[index];
  const startX = useRef(0);
  useEffect(() => {
    if (!open) return;
    const urls = item.photos.map((row) => guidePhotoSrc(row.src)).filter(Boolean);
    navigator.serviceWorker?.controller?.postMessage({ type: "CACHE_GUIDE", urls });
  }, [open, item.photos]);
  return (
    <div>
      <button className="guide-link" type="button" onClick={() => setOpen((value) => !value)}>{open ? "도움말 닫기" : "💡 판정 도움말"}</button>
      {open ? (
        <div>
          <p className="glab">확인할 것</p>
          <ul>{item.checks.map((line) => <li key={line}>{line}</li>)}</ul>
          {item.generic ? <p className="note">공통 기준: ◯ 이상 없음 / △ 보통·관리자 확인 필요 / ✕ 결함·이상 있음</p> : null}
          <p className="gmark good">◯ {item.good.join(" / ")}</p>
          <p className="gmark mid">△ {item.mid.join(" / ")}</p>
          <p className="gmark bad">✕ {item.bad.join(" / ")}</p>
          {photo ? (
            <div
              className="ck-swipe"
              onTouchStart={(event) => { startX.current = event.changedTouches[0]?.clientX || 0; }}
              onTouchEnd={(event) => setIndex((value) => swipeStep(value, item.photos.length, (event.changedTouches[0]?.clientX || 0) - startX.current))}
            >
              <button type="button" className="mini" disabled={index === 0} onClick={() => setIndex((value) => value - 1)}>이전</button>
              <button type="button" className="ck-shot" onClick={() => setZoom(guidePhotoSrc(photo.src))}>
                <img src={guidePhotoSrc(photo.src)} alt={photo.caption || "점검 예시"} />
                {photo.kind === "form" ? <span className="pill gray">점검표 예시</span> : null}
              </button>
              <button type="button" className="mini" disabled={index >= item.photos.length - 1} onClick={() => setIndex((value) => value + 1)}>다음</button>
              {photo.caption ? <p className="gex">{photo.caption}</p> : null}
            </div>
          ) : null}
          {zoom ? <button type="button" className="ck-zoom" aria-label="크게 보기 닫기" onClick={() => setZoom("")}><img src={zoom} alt="" /></button> : null}
        </div>
      ) : null}
    </div>
  );
}
