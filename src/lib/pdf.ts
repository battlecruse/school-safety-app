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

export type PdfLine = { top: number; bottom: number };
export type PdfBlock = { top: number; bottom: number; head?: boolean; table?: string; keep?: boolean; lines?: PdfLine[] };

function avoidTextLines(cut: number, start: number, blocks: PdfBlock[]) {
  const lines = blocks.flatMap((block) => block.lines || []);
  let next = cut;
  for (let pass = 0; pass < 12; pass += 1) {
    let top = Number.POSITIVE_INFINITY;
    for (const line of lines) {
      if (line.top < next - 0.5 && line.bottom > next + 0.5 && line.top > start + 8) top = Math.min(top, line.top);
    }
    if (!Number.isFinite(top)) break;
    next = top;
  }
  return next > start + 8 ? next : cut;
}

export function repeatedHeader(start: number, blocks: PdfBlock[]) {
  if (start <= 0) return undefined;
  let found: PdfBlock | undefined;
  for (const block of blocks) {
    if (!block.head || !block.table || block.bottom > start + 1) continue;
    const continues = blocks.some((row) => row.table === block.table && row !== block && row.bottom > start + 1);
    if (continues) found = block;
  }
  return found;
}

export function pageBreaks(total: number, page: number, blocks: PdfBlock[]) {
  const cuts = [0];
  let start = 0;
  while (total - start > page + 8) {
    const limit = start + page;
    let cut = limit;
    const crossing = blocks.find((block) => block.top < limit - 1 && block.bottom > limit + 1);
    if (crossing && crossing.bottom - crossing.top <= page && crossing.top > start + 24) cut = crossing.top;
    const head = [...blocks].reverse().find((block) => block.head && block.top > start + 24 && block.top < cut && cut - block.top < 56);
    if (head) cut = head.top;
    const kept = [...blocks].reverse().find((block) => block.keep && block.top > start + 80 && block.top < cut);
    if (kept) {
      const holds = blocks.some((block) => block !== kept && block.top <= kept.top + 1 && block.bottom > kept.bottom + 1 && block.bottom <= cut + 1);
      const followed = blocks.some((block) => block !== kept && block.top >= kept.bottom - 1 && block.top < cut - 2);
      if (!holds && !followed) {
        const next = blocks.find((block) => block !== kept && block.top >= kept.bottom - 1);
        if (next && next.top >= cut - 2) cut = kept.top;
      }
    }
    if (total - cut < 64) {
      const prev = blocks.map((block) => block.top).filter((top) => top > start + 80 && top < cut - 8).sort((a, b) => a - b).pop();
      if (prev !== undefined && total - prev <= page) cut = prev;
    }
    cut = avoidTextLines(cut, start, blocks);
    if (cut <= start + 8) cut = Math.min(total, start + page);
    cuts.push(cut);
    start = cut;
  }
  if (cuts.length > 1) {
    const prev = cuts[cuts.length - 2] ?? 0;
    const last = cuts[cuts.length - 1] ?? 0;
    if (total - last < 160) {
      const heads = blocks.filter((block) => block.head && block.top > prev + 160 && block.top < last && total - block.top <= page && total - block.top >= 120);
      const pick = heads[heads.length - 1]?.top
        ?? blocks.map((block) => block.top).filter((top) => top > prev + 160 && top < last && top > last - 320 && total - top <= page).sort((a, b) => a - b)[0];
      if (pick !== undefined) cuts[cuts.length - 1] = avoidTextLines(pick, prev, blocks);
    }
  }
  return cuts;
}

export function layoutPages(total: number, page: number, blocks: PdfBlock[]) {
  const cuts = [0];
  let start = 0;
  while (cuts.length < 40) {
    const head = start > 0 ? repeatedHeader(start, blocks) : undefined;
    const headH = head ? Math.min(72, Math.max(24, head.bottom - head.top + 2)) : 0;
    const room = Math.max(240, page - headH);
    if (total - start <= room + 8) break;
    const shifted = blocks
      .filter((block) => block.bottom > start + 1)
      .map((block) => ({
        ...block,
        top: Math.max(0, block.top - start),
        bottom: block.bottom - start,
        lines: block.lines?.map((line) => ({ top: line.top - start, bottom: line.bottom - start })).filter((line) => line.bottom > 1),
      }));
    const local = pageBreaks(total - start, room, shifted);
    const rel = local[1] ?? Math.min(total - start, room);
    const cut = Math.min(total, start + Math.max(rel, 1));
    if (cut <= start + 8) {
      const forced = Math.min(total, start + room);
      if (forced <= start + 8) break;
      cuts.push(forced);
      start = forced;
      continue;
    }
    cuts.push(cut);
    start = cut;
  }
  return cuts;
}

function textLines(el: HTMLElement, hostTop: number): PdfLine[] {
  const lines: PdfLine[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if ((node.textContent || "").trim()) {
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        if (rect.height < 1 || rect.width < 1) continue;
        lines.push({ top: rect.top - hostTop, bottom: rect.bottom - hostTop });
      }
    }
    node = walker.nextNode();
  }
  return lines;
}

export function takeFit(text: string, fits: (sample: string) => boolean) {
  if (!text) return { take: "", rest: "" };
  if (fits(text)) return { take: text, rest: "" };
  if (!fits(text.slice(0, 1))) return { take: text.slice(0, 1), rest: text.slice(1) };
  let low = 1;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(text.slice(0, mid))) low = mid;
    else high = mid - 1;
  }
  return { take: text.slice(0, low), rest: text.slice(low) };
}

export function splitFittedText(text: string, fits: (sample: string) => boolean) {
  const parts: string[] = [];
  let rest = text;
  for (let guard = 0; rest && guard < 200; guard += 1) {
    if (fits(rest)) {
      parts.push(rest);
      return parts;
    }
    const cut = takeFit(rest, fits);
    if (!cut.take) break;
    parts.push(cut.take);
    if (cut.rest === rest) break;
    rest = cut.rest;
  }
  if (rest) parts.push(rest);
  return parts;
}

function cellPlain(cell: HTMLElement) {
  return (cell.innerText || cell.textContent || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function lineBox(cell: HTMLElement) {
  const style = cell.ownerDocument.defaultView?.getComputedStyle(cell);
  const parsed = Number.parseFloat(style?.lineHeight || "");
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  const font = Number.parseFloat(style?.fontSize || "");
  return (Number.isFinite(font) ? font : 12) * 1.45;
}

function textHeight(cell: HTMLElement, text: string) {
  const doc = cell.ownerDocument;
  const view = doc.defaultView;
  const style = view?.getComputedStyle(cell);
  const probe = doc.createElement("div");
  const padX = (Number.parseFloat(style?.paddingLeft || "") || 0) + (Number.parseFloat(style?.paddingRight || "") || 0);
  const padY = (Number.parseFloat(style?.paddingTop || "") || 0) + (Number.parseFloat(style?.paddingBottom || "") || 0);
  probe.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;box-sizing:content-box;overflow:visible";
  probe.style.width = `${Math.max(8, cell.clientWidth - padX)}px`;
  probe.style.paddingTop = `${Number.parseFloat(style?.paddingTop || "") || 0}px`;
  probe.style.paddingBottom = `${Number.parseFloat(style?.paddingBottom || "") || 0}px`;
  if (style) {
    probe.style.font = style.font;
    probe.style.lineHeight = style.lineHeight;
    probe.style.letterSpacing = style.letterSpacing;
    probe.style.wordBreak = style.wordBreak;
    probe.style.overflowWrap = style.overflowWrap;
    probe.style.whiteSpace = style.whiteSpace;
  }
  probe.textContent = text;
  (doc.body || cell).appendChild(probe);
  const height = probe.offsetHeight || padY;
  probe.remove();
  return height;
}

function placeColumn(row: HTMLTableRowElement) {
  const head = row.closest("table")?.querySelector<HTMLTableRowElement>("tr[data-pdf-block='head']");
  if (!head) return -1;
  return [...head.cells].findIndex((cell) => (cell.textContent || "").trim() === "장소");
}

function flowingCell(cell: HTMLTableCellElement, index: number, placeAt: number) {
  if (index === placeAt) return false;
  if (cell.querySelector("img")) return false;
  if (cell.classList.contains("nw") || cell.classList.contains("num") || cell.classList.contains("pics")) return false;
  return cellPlain(cell).length >= 24;
}

function splitOneRow(row: HTMLTableRowElement, maxH: number) {
  const cells = [...row.cells];
  if (!cells.length) return;
  const placeAt = placeColumn(row);
  const flowing = cells.map((cell, index) => flowingCell(cell, index, placeAt));
  if (!flowing.some(Boolean)) return;
  const source = cells.map((cell, index) => (flowing[index] ? cellPlain(cell) : ""));
  const placeName = placeAt >= 0 ? cellPlain(cells[placeAt]) : "";
  const made: HTMLTableRowElement[] = [];
  const build = (slack: number) => {
    made.forEach((item) => item.remove());
    made.length = 0;
    const parts = source.map((text, index) => {
      if (!flowing[index] || !text) return [] as string[];
      const line = lineBox(cells[index]);
      const budget = Math.max(line * 2, maxH - line - slack);
      return splitFittedText(text, (sample) => textHeight(cells[index], sample) <= budget);
    });
    const count = Math.max(1, ...parts.map((part) => part.length));
    let anchor: HTMLTableRowElement = row;
    for (let piece = 0; piece < count; piece += 1) {
      const target = piece === 0 ? row : row.cloneNode(true) as HTMLTableRowElement;
      const tds = [...target.cells];
      for (let index = 0; index < tds.length; index += 1) {
        if (flowing[index]) {
          tds[index].textContent = parts[index][piece] || "";
          continue;
        }
        if (piece === 0) continue;
        if (index === placeAt) tds[index].textContent = `${placeName} (계속)`.trim();
        else if (!tds[index].classList.contains("num")) tds[index].textContent = "";
      }
      if (piece > 0) {
        anchor.after(target);
        anchor = target;
        made.push(target);
      }
    }
    return [row, ...made];
  };
  let slack = 0;
  let rows = build(slack);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const tall = rows.find((item) => item.offsetHeight > maxH);
    if (!tall) return;
    slack += tall.offsetHeight - maxH + 12;
    rows = build(slack);
  }
}

function splitTallRows(root: HTMLElement, pageCss: number) {
  const maxH = Math.max(180, Math.floor(pageCss - 96));
  const seen = new Set<HTMLTableRowElement>();
  for (let pass = 0; pass < 12; pass += 1) {
    const tall = [...root.querySelectorAll<HTMLTableRowElement>("tr[data-pdf-block]")]
      .find((row) => row.dataset.pdfBlock !== "head" && row.offsetHeight > maxH && !seen.has(row));
    if (!tall) return;
    seen.add(tall);
    splitOneRow(tall, maxH);
  }
}

function blockBoxes(node: HTMLElement): PdfBlock[] {
  const host = node.getBoundingClientRect();
  return [...node.querySelectorAll<HTMLElement>("[data-pdf-block]")].map((el) => {
    const rect = el.getBoundingClientRect();
    return {
      top: rect.top - host.top,
      bottom: rect.bottom - host.top,
      head: el.dataset.pdfBlock === "head",
      table: el.dataset.pdfTable || undefined,
      keep: el.dataset.pdfKeep === "1",
      lines: textLines(el, host.top),
    };
  }).filter((block) => block.bottom > block.top + 1);
}

async function paintPdf(doc: Document, node: HTMLElement = doc.body) {
  await Promise.all([...node.querySelectorAll("img")].map((img) => (img.complete ? Promise.resolve() : new Promise((resolve) => {
    img.addEventListener("load", () => resolve(null), { once: true });
    img.addEventListener("error", () => resolve(null), { once: true });
  }))));
  const fonts = doc.fonts || document.fonts;
  await fonts.load('400 16px "Noto Sans KR"');
  await fonts.load('700 18px "Noto Sans KR"');
  await fonts.ready;
  const { default: html2canvas } = await import("html2canvas");
  const { jsPDF } = await import("jspdf");
  const pageWidth = 210;
  const pageHeight = 297;
  const contentMm = pageHeight - 12;
  const cssWidth = node.clientWidth || 794;
  const pageCss = cssWidth * (contentMm / pageWidth);
  splitTallRows(node, pageCss);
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
  const totalCss = Math.max(node.scrollHeight, node.offsetHeight, 1);
  const blocks = blockBoxes(node);
  const starts = layoutPages(totalCss, pageCss, blocks);
  const ratio = canvas.height / totalCss;
  const offsets = starts.map((cut) => Math.round(cut * ratio));
  const pageCanvas = document.createElement("canvas");
  const context = pageCanvas.getContext("2d");
  if (!context) throw new Error("보고서를 그리지 못했습니다.");
  const shots: { data: string; heightMm: number }[] = [];
  for (let index = 0; index < offsets.length && shots.length < 40; index += 1) {
    const offset = offsets[index] ?? 0;
    const end = index + 1 < offsets.length ? offsets[index + 1] ?? canvas.height : canvas.height;
    const slice = Math.max(0, end - offset);
    if (slice < 2) continue;
    const head = repeatedHeader(starts[index] ?? 0, blocks);
    const headTop = head ? Math.round(head.top * ratio) : 0;
    const headHeight = head ? Math.max(0, Math.round(head.bottom * ratio) - headTop) : 0;
    pageCanvas.width = canvas.width;
    pageCanvas.height = slice + headHeight;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    if (head && headHeight > 0) context.drawImage(canvas, 0, headTop, canvas.width, headHeight, 0, 0, canvas.width, headHeight);
    context.drawImage(canvas, 0, offset, canvas.width, slice, 0, headHeight, canvas.width, slice);
    const full = context.getImageData(0, 0, pageCanvas.width, pageCanvas.height).data;
    let ink = 0;
    for (let pixel = 0; pixel < full.length; pixel += 64) {
      if (full[pixel] < 248 || full[pixel + 1] < 248 || full[pixel + 2] < 248) ink += 1;
    }
    if (shots.length > 0 && ink < 12) continue;
    shots.push({ data: pageCanvas.toDataURL("image/jpeg", 0.92), heightMm: (slice * pageWidth) / canvas.width });
  }
  shots.forEach((shot, index) => {
    if (index > 0) pdf.addPage();
    pdf.addImage(shot.data, "JPEG", 0, 0, pageWidth, shot.heightMm);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.setTextColor(90, 98, 112);
    pdf.text(`${index + 1} / ${shots.length}`, pageWidth / 2, pageHeight - 5, { align: "center" });
  });
  return pdf.output("blob");
}

export async function htmlToPdf(html: string, frame?: HTMLIFrameElement | null) {
  const ready = frame?.contentDocument?.body?.childElementCount ? frame.contentDocument : null;
  if (ready) return paintPdf(ready);
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const style = document.createElement("style");
  style.textContent = `${[...parsed.querySelectorAll("style")].map((node) => node.textContent || "").join("\n")}.report-pdf-sheet{font-family:"Noto Sans KR","Malgun Gothic",sans-serif;color:#1f2937;width:794px;max-width:none;max-height:none;overflow:visible;box-sizing:border-box;background:#fff}`;
  const host = document.createElement("div");
  host.className = "report-pdf-sheet";
  host.style.cssText = "position:absolute;left:0;top:0;z-index:60;pointer-events:none;width:794px;max-width:none;max-height:none;overflow:visible;background:#fff";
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
