import { withBase } from "./base-path";
import { driveDownload, type Fetcher } from "./google-rest";
import { driveIdFromUrl } from "./photo-copy";
import type { Fault } from "./types";

const FONT_MARK = /\/\*__FONTS__\*\/@font-face\{[^}]*\}@font-face\{[^}]*\}/;

let cachedFace = "";

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export async function embedReportFonts(html: string) {
  if (!cachedFace) {
    const face = async (path: string, weight: number) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error("한글 글꼴을 불러오지 못했습니다.");
      const encoded = bytesToBase64(new Uint8Array(await response.arrayBuffer()));
      return `@font-face{font-family:"Noto Sans KR";src:url(data:font/woff2;base64,${encoded}) format("woff2");font-weight:${weight};font-style:normal}`;
    };
    cachedFace = `${await face(withBase("/fonts/noto-sans-kr-400.woff2"), 400)}${await face(withBase("/fonts/noto-sans-kr-700.woff2"), 700)}`;
  }
  return html.replace(FONT_MARK, cachedFace);
}

function attr(value: string) {
  return value.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

async function blobToData(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = blob.type.startsWith("image/") ? blob.type : "image/jpeg";
  return `data:${type};base64,${bytesToBase64(bytes)}`;
}

function appPhotoUrl(url: string) {
  return url.startsWith("/") || url.startsWith("data:image/");
}

async function loadReportPhoto(id: string, url: string, api?: { token: string; fetchImpl?: Fetcher } | null) {
  if (url.startsWith("data:image/")) return url;
  const driveId = id || driveIdFromUrl(url);
  if (driveId && api?.token) {
    try {
      const blob = await driveDownload(api.fetchImpl || fetch, api.token, driveId);
      return blobToData(blob);
    } catch {
      return null;
    }
  }
  if (!appPhotoUrl(url) || url.includes("drive.google.com")) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    return blobToData(await response.blob());
  } catch {
    return null;
  }
}

export async function embedReportPhotos(html: string, records: Fault[], api?: { token: string; fetchImpl?: Fetcher } | null) {
  const known = new Map<string, string>();
  for (const row of records) {
    if (row.beforeId && row.beforeUrl) known.set(row.beforeId, row.beforeUrl);
    if (row.afterId && row.afterUrl) known.set(row.afterId, row.afterUrl);
  }
  const pattern = /<div class="ph" data-photo-id="([^"]*)" data-photo-url="([^"]*)">사진 없음<\/div>/g;
  let next = html;
  for (const match of html.matchAll(pattern)) {
    const id = attr(match[1]);
    const data = await loadReportPhoto(id, attr(match[2]) || known.get(id) || "", api);
    if (!data) continue;
    next = next.replace(match[0], `<img src="${data}" alt="">`);
  }
  return next;
}

async function paintPdf(doc: Document) {
  await doc.fonts.load('400 16px "Noto Sans KR"');
  await doc.fonts.load('700 18px "Noto Sans KR"');
  await doc.fonts.ready;
  const { default: html2canvas } = await import("html2canvas");
  const { jsPDF } = await import("jspdf");
  const canvas = await html2canvas(doc.body, {
    scale: 2,
    backgroundColor: "#ffffff",
    windowWidth: 794,
    width: 794,
    useCORS: true,
  });
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const pageWidth = 210;
  const pageHeight = 297;
  const pageHeightPx = Math.floor((canvas.width * pageHeight) / pageWidth);
  const pageCanvas = document.createElement("canvas");
  const context = pageCanvas.getContext("2d");
  if (!context) throw new Error("보고서를 그리지 못했습니다.");
  let offset = 0;
  let page = 0;
  while (offset < canvas.height && page < 40) {
    const slice = Math.min(pageHeightPx, canvas.height - offset);
    pageCanvas.width = canvas.width;
    pageCanvas.height = slice;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    context.drawImage(canvas, 0, offset, canvas.width, slice, 0, 0, canvas.width, slice);
    if (page > 0) pdf.addPage();
    pdf.addImage(pageCanvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pageWidth, (slice * pageWidth) / canvas.width);
    offset += slice;
    page += 1;
  }
  return pdf.output("blob");
}

export async function htmlToPdf(html: string, frame?: HTMLIFrameElement | null) {
  const ready = frame?.contentDocument?.body?.childElementCount ? frame.contentDocument : null;
  if (ready) return paintPdf(ready);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;left:-12000px;top:0;width:794px;height:1400px;border:0;background:#fff";
  document.body.appendChild(iframe);
  try {
    const loaded = new Promise<void>((resolve) => iframe.addEventListener("load", () => resolve(), { once: true }));
    iframe.srcdoc = html;
    await loaded;
    const doc = iframe.contentDocument;
    if (!doc?.body) throw new Error("보고서를 그리지 못했습니다.");
    return paintPdf(doc);
  } finally {
    iframe.remove();
  }
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
