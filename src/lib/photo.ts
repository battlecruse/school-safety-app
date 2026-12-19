import type { PhotoQuality } from "./types";

export type PhotoStats = {
  before: number;
  after: number;
  width: number;
  height: number;
  quality: number;
  type: "image/jpeg";
};

const PRESET: Record<PhotoQuality, { maxSide: number; quality: number; target: number; minQ: number; hard: number }> =
  {
    기본: { maxSide: 1280, quality: 0.7, target: 280 * 1024, minQ: 0.5, hard: 300 * 1024 },
    선명하게: { maxSide: 1280, quality: 0.85, target: 420 * 1024, minQ: 0.62, hard: 480 * 1024 },
  };

export function fitSide(width: number, height: number, maxSide: number) {
  const long = Math.max(width, height);
  if (long <= maxSide) return { width, height };
  const scale = maxSide / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Read JPEG EXIF orientation (1–8). Returns 1 when there is no EXIF. */
export async function readExifOrientation(file: Blob): Promise<number> {
  const buf = new Uint8Array(await file.slice(0, 128 * 1024).arrayBuffer());
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return 1;
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    const size = (buf[offset + 2] << 8) + buf[offset + 3];
    if (marker === 0xe1) return orientationFromExif(buf, offset + 4);
    if (marker === 0xda || size < 2) break;
    offset += 2 + size;
  }
  return 1;
}

export function orientationFromExif(buf: Uint8Array, start: number) {
  const header = String.fromCharCode(...buf.slice(start, start + 6));
  if (!header.startsWith("Exif")) return 1;
  return orientationFromTiff(buf, start + 6);
}

export function orientationFromTiff(buf: Uint8Array, tiff: number) {
  if (tiff + 8 > buf.length) return 1;
  const le = buf[tiff] === 0x49 && buf[tiff + 1] === 0x49;
  const u16 = (o: number) => (le ? buf[o] | (buf[o + 1] << 8) : (buf[o] << 8) | buf[o + 1]);
  const u32 = (o: number) =>
    le
      ? (buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16) | (buf[o + 3] << 24)) >>> 0
      : ((buf[o] << 24) | (buf[o + 1] << 16) | (buf[o + 2] << 8) | buf[o + 3]) >>> 0;
  if (u16(tiff + 2) !== 42) return 1;
  let ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > buf.length) return 1;
  const count = u16(ifd);
  ifd += 2;
  for (let i = 0; i < count; i++) {
    const entry = ifd + i * 12;
    if (entry + 10 > buf.length) break;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : 1;
    }
  }
  return 1;
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("사진을 저장하지 못했습니다."))),
      "image/jpeg",
      quality,
    );
  });
}

function drawCover(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  width: number,
  height: number,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 브라우저에서는 사진을 줄일 수 없습니다.");
  ctx.drawImage(source, 0, 0, sw, sh, 0, 0, width, height);
  return canvas;
}

function applyOrientation(img: HTMLImageElement, orientation: number) {
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  const rotated = orientation >= 5;
  const canvas = document.createElement("canvas");
  canvas.width = rotated ? sh : sw;
  canvas.height = rotated ? sw : sh;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("이 브라우저에서는 사진을 줄일 수 없습니다.");
  switch (orientation) {
    case 2:
      ctx.transform(-1, 0, 0, 1, sw, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, sw, sh);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, sh);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, sh, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, sh, sw);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, sw);
      break;
    default:
      break;
  }
  ctx.drawImage(img, 0, 0, sw, sh);
  return canvas;
}

async function loadImageElement(file: Blob) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    const done = new Promise<HTMLImageElement>((resolve, reject) => {
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("사진을 열 수 없습니다. JPG 또는 PNG로 선택해 주세요."));
    });
    img.src = url;
    return await done;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function decodeOriented(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  } catch {
    const img = await loadImageElement(file);
    const orientation = await readExifOrientation(file);
    const fixed = applyOrientation(img, orientation);
    return { source: fixed, width: fixed.width, height: fixed.height };
  }
}

function paintStamp(canvas: HTMLCanvasElement, stamp: string) {
  const ctx = canvas.getContext("2d");
  if (!ctx || !stamp) return;
  const fs = Math.max(12, Math.round(canvas.width * 0.028));
  const bh = Math.round(fs * 1.9);
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, canvas.height - bh, canvas.width, bh);
  ctx.fillStyle = "#fff";
  ctx.font = `bold ${fs}px sans-serif`;
  ctx.textBaseline = "middle";
  let text = stamp;
  while (ctx.measureText(text).width > canvas.width - fs && text.length > 10) text = text.slice(0, -2);
  if (text !== stamp) text += "…";
  ctx.fillText(text, Math.round(fs * 0.6), canvas.height - bh / 2);
}

async function encodeUntil(
  source: CanvasImageSource,
  sw: number,
  sh: number,
  preset: PhotoQuality,
  stamp = "",
) {
  const cfg = PRESET[preset];
  let { width, height } = fitSide(sw, sh, cfg.maxSide);
  let canvas = drawCover(source, sw, sh, width, height);
  if (stamp) paintStamp(canvas, stamp);
  let quality = cfg.quality;
  let blob = await canvasToJpeg(canvas, quality);
  const squeeze = async () => {
    while (blob.size > cfg.target && quality - 0.05 >= cfg.minQ) {
      quality = Math.round((quality - 0.05) * 100) / 100;
      blob = await canvasToJpeg(canvas, quality);
    }
  };
  await squeeze();
  let guard = 0;
  while (blob.size > cfg.hard && Math.max(width, height) > 800 && guard < 4) {
    const next = fitSide(width, height, Math.round(Math.max(width, height) * 0.85));
    width = next.width;
    height = next.height;
    canvas = drawCover(canvas, canvas.width, canvas.height, width, height);
    quality = cfg.quality;
    blob = await canvasToJpeg(canvas, quality);
    await squeeze();
    guard += 1;
  }
  return { blob, width, height, quality };
}

/**
 * Resize so the long side is at most 1280px, bake orientation, drop EXIF, encode JPEG.
 * WebP is skipped: Drive thumbnails and school PCs open JPEG more reliably.
 */
export async function compressPhoto(
  file: Blob,
  preset: PhotoQuality,
  stamp = "",
): Promise<{ blob: Blob; stats: PhotoStats }> {
  const decoded = await decodeOriented(file);
  try {
    const encoded = await encodeUntil(decoded.source, decoded.width, decoded.height, preset, stamp);
    const stats: PhotoStats = {
      before: file.size,
      after: encoded.blob.size,
      width: encoded.width,
      height: encoded.height,
      quality: encoded.quality,
      type: "image/jpeg",
    };
    if (typeof window !== "undefined") window.__lastPhotoStats = stats;
    return { blob: encoded.blob, stats };
  } finally {
    decoded.close?.();
  }
}

/** 시트 한 칸에 넣을 수 있는 축소본입니다. 이미 작으면 그대로 두고, 브라우저가 없으면 만들지 않습니다. */
export async function sheetPreviewBlob(file: Blob): Promise<Blob | null> {
  const limit = 30 * 1024;
  if (file.size > 0 && file.size <= limit && /jpeg|jpg/i.test(file.type)) return file;
  if (typeof document === "undefined") return null;
  let decoded: Awaited<ReturnType<typeof decodeOriented>> | null = null;
  try {
    decoded = await decodeOriented(file);
    let side = 480;
    let quality = 0.55;
    let fitted = fitSide(decoded.width, decoded.height, side);
    let blob = await canvasToJpeg(drawCover(decoded.source, decoded.width, decoded.height, fitted.width, fitted.height), quality);
    while (blob.size > limit && side > 120) {
      side = Math.round(side * 0.75);
      quality = Math.max(0.35, Math.round((quality - 0.08) * 100) / 100);
      fitted = fitSide(decoded.width, decoded.height, side);
      blob = await canvasToJpeg(drawCover(decoded.source, decoded.width, decoded.height, fitted.width, fitted.height), quality);
    }
    return blob.size <= limit ? blob : null;
  } catch {
    return null;
  } finally {
    decoded?.close?.();
  }
}
