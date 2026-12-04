import { withBase } from "./base-path";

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
  while (offset < canvas.height && page < 24) {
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
