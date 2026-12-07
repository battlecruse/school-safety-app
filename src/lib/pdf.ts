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

async function paintPdf(doc: Document, node: HTMLElement = doc.body) {
  const fonts = doc.fonts || document.fonts;
  await fonts.load('400 16px "Noto Sans KR"');
  await fonts.load('700 18px "Noto Sans KR"');
  await fonts.ready;
  const { default: html2canvas } = await import("html2canvas");
  const { jsPDF } = await import("jspdf");
  const height = Math.max(node.scrollHeight, node.offsetHeight);
  const canvas = await html2canvas(node, {
    scale: 2,
    backgroundColor: "#ffffff",
    windowWidth: 794,
    windowHeight: height,
    width: 794,
    height,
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
    const full = context.getImageData(0, 0, pageCanvas.width, pageCanvas.height).data;
    let ink = 0;
    for (let index = 0; index < full.length; index += 64) {
      if (full[index] < 248 || full[index + 1] < 248 || full[index + 2] < 248) ink += 1;
    }
    if (page > 0 && ink < 12) break;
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
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const style = document.createElement("style");
  style.textContent = `${[...parsed.querySelectorAll("style")].map((node) => node.textContent || "").join("\n")}.sheet{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;color:#1f2937;width:794px;box-sizing:border-box;padding:36px;background:#fff}`;
  const host = document.createElement("div");
  host.className = "sheet";
  host.style.cssText = "position:absolute;left:0;top:0;z-index:60;pointer-events:none";
  host.innerHTML = parsed.body?.innerHTML || "";
  document.head.appendChild(style);
  document.body.appendChild(host);
  try {
    return await paintPdf(document, host);
  } finally {
    style.remove();
    host.remove();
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
