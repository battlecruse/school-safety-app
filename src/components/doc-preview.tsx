"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function DocPreview({
  html,
  title,
  onClose,
  toolbar,
  footer,
  frameTitle = "문서 미리보기",
}: {
  html: string;
  title: string;
  onClose: () => void;
  toolbar?: ReactNode;
  footer?: ReactNode;
  frameTitle?: string;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [frameH, setFrameH] = useState(1200);
  const [fit, setFit] = useState(1);
  const [zoom, setZoom] = useState<number | null>(null);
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
    const measure = () => setFit(Math.max(0.3, Math.min(1, (el.clientWidth - 16) / 794)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [html]);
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
  function nudge(dir: number) {
    const next = Math.min(2, Math.max(0.35, Math.round(((zoom ?? fit) + dir * 0.15) * 100) / 100));
    setZoom(next);
  }
  return (
    <div className="docprev" role="dialog" aria-label={title}>
      <div className="docprev-bar">
        <b>{title}</b>
        <button type="button" className="mini" onClick={onClose}>닫기</button>
      </div>
      <div className="docprev-tools">
        <button className="mini" type="button" onClick={() => setZoom(null)}>맞춤</button>
        <button className="mini" type="button" aria-label="축소" onClick={() => nudge(-1)}>축소</button>
        <button className="mini" type="button" aria-label="확대" onClick={() => nudge(1)}>확대</button>
        {toolbar}
      </div>
      <div ref={stageRef} className="docprev-stage">
        {html ? (
          <div className="docprev-scale" style={{ width: Math.ceil(794 * shown), height: Math.ceil(frameH * shown) }}>
            <iframe ref={frameRef} title={frameTitle} srcDoc={html} style={{ position: "absolute", top: 0, left: 0, width: 794, height: frameH, transform: `scale(${shown})`, transformOrigin: "top left" }} />
          </div>
        ) : (
          <p className="note">그리는 중…</p>
        )}
      </div>
      {footer ? <div className="docprev-foot">{footer}</div> : null}
    </div>
  );
}
