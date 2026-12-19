"use client";

import { useEffect, useRef, useState } from "react";
import { guidePhotoSrc } from "@/data/inspectionGuide";
import { photoNeedsDriveFetch } from "@/lib/photo-access";
import { useApp } from "./context";

/** 로그인된 드라이브로 사진을 받고, 못 받으면 예전 주소(공개 링크·안내 그림)를 씁니다. */
export function StoredPhoto({ id, url, alt, className }: { id?: string; url: string; alt: string; className?: string }) {
  const app = useApp();
  const readPhoto = useRef(app.readPhoto);
  const needsFetch = photoNeedsDriveFetch(id || "", url);
  const fallback = guidePhotoSrc(url);
  const key = `${id || ""}\n${url}`;
  const [loaded, setLoaded] = useState<{ key: string; src: string } | null>(null);

  useEffect(() => {
    readPhoto.current = app.readPhoto;
  }, [app.readPhoto]);

  useEffect(() => {
    if (!needsFetch) return;
    let cancelled = false;
    let objectUrl = "";
    void readPhoto.current(id || "").then((blob) => {
      if (cancelled) return;
      if (!blob) {
        setLoaded({ key, src: fallback });
        return;
      }
      objectUrl = URL.createObjectURL(blob);
      setLoaded({ key, src: objectUrl });
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, url, needsFetch, fallback, key]);

  const src = needsFetch ? (loaded?.key === key ? loaded.src : "") : fallback;
  if (!src) return <span className={className} />;
  return <img className={className} src={src} alt={alt} />;
}
