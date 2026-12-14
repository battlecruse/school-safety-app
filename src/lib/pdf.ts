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

function snapWord(text: string, end: number) {
  const fitted = text.slice(0, Math.max(0, end));
  const rest = text.slice(fitted.length);
  if (!rest) return { take: fitted, rest: "" };
  if (/\s$/.test(fitted) || /^\s/.test(rest)) return { take: fitted.trimEnd(), rest: rest.trimStart() };
  const breakAt = Math.max(fitted.lastIndexOf(" "), fitted.lastIndexOf("\n"), fitted.lastIndexOf("\t"));
  if (breakAt <= 0) return { take: fitted, rest };
  const take = fitted.slice(0, breakAt).trimEnd();
  if (!take) return { take: fitted, rest };
  return { take, rest: (fitted.slice(breakAt) + rest).trimStart() };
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
  return snapWord(text, low);
}

export function splitFittedText(text: string, fits: (sample: string) => boolean, nextFits: (sample: string) => boolean = fits) {
  const parts: string[] = [];
  let rest = text;
  for (let guard = 0; rest && guard < 200; guard += 1) {
    const check = parts.length === 0 ? fits : nextFits;
    if (check(rest)) {
      parts.push(rest);
      return parts;
    }
    const cut = takeFit(rest, check);
    if (!cut.take || cut.rest === rest) {
      parts.push(rest);
      return parts;
    }
    parts.push(cut.take);
    rest = cut.rest;
  }
  if (rest) parts.push(rest);
  return parts;
}

export function chunkHeights(left: number, pageBody: number, line: number) {
  const safeLine = Math.max(12, line);
  const later = Math.max(safeLine * 3, pageBody - safeLine);
  const room = left - safeLine;
  const first = room >= safeLine * 3 ? Math.min(later, room) : later;
  return { first, later };
}

function cellPlain(cell: HTMLElement) {
  return (cell.innerText || cell.textContent || "").replace(/\u00a0/g, " ").replace(/[^\S\n]+/g, " ").replace(/ *\n */g, "\n").trim();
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

function headerReserve(row: HTMLTableRowElement) {
  const head = row.closest("table")?.querySelector("tr[data-pdf-block='head']");
  const height = head?.getBoundingClientRect().height || 0;
  if (height < 8) return 40;
  return Math.min(72, Math.max(24, height + 2));
}

function rowRoom(row: HTMLTableRowElement, root: HTMLElement, pageCss: number, starts: number[], blocks: PdfBlock[]) {
  const top = row.getBoundingClientRect().top - root.getBoundingClientRect().top;
  let pageStart = 0;
  for (const cut of starts) if (cut <= top + 1) pageStart = cut;
  const head = pageStart > 0 ? repeatedHeader(pageStart, blocks) : undefined;
  const used = head ? Math.min(72, Math.max(24, head.bottom - head.top + 2)) : 0;
  const room = pageStart > 0 ? Math.max(240, pageCss - used) : pageCss;
  const nextCut = starts.find((cut) => cut > top + 1) ?? pageStart + room;
  const line = Math.max(12, ...[...row.cells].map((cell) => lineBox(cell)));
  const pageBody = Math.max(240, pageCss - headerReserve(row));
  const left = Math.max(line, nextCut - top);
  return { ...chunkHeights(left, pageBody, line), line, pageBody, left };
}

function continuationRow(row: HTMLTableRowElement, placeAt: number, placeName: string) {
  const copy = row.cloneNode(true) as HTMLTableRowElement;
  [...copy.cells].forEach((cell, index) => {
    if (index === placeAt) cell.textContent = `${placeName} (계속)`.trim();
    else if (!cell.classList.contains("num")) cell.textContent = "";
  });
  return copy;
}

function glueText(left: string, right: string, original: string) {
  const head = left.replace(/\s+$/g, "");
  const tail = right.replace(/^\s+/g, "");
  if (!head) return tail;
  if (!tail) return head;
  let search = 0;
  while (search < original.length) {
    const at = original.indexOf(head, search);
    if (at < 0) break;
    const after = at + head.length;
    if (original.startsWith(tail, after)) return `${head}${tail}`;
    const gap = /^\s+/.exec(original.slice(after));
    if (gap && original.startsWith(tail, after + gap[0].length)) return `${head} ${tail}`;
    search = at + 1;
  }
  return `${head} ${tail}`;
}

function moveWord(from: HTMLTableCellElement, to: HTMLTableCellElement, edge: "start" | "end", original: string) {
  const src = from.textContent || "";
  const match = edge === "start" ? /^\s*\S+/.exec(src) : /(\s*\S+)\s*$/.exec(src);
  if (!match || match.index === undefined) return false;
  const word = match[0].trim();
  if (!word) return false;
  from.textContent = edge === "start" ? src.slice(match[0].length).trimStart() : src.slice(0, match.index).trimEnd();
  const prev = to.textContent || "";
  to.textContent = edge === "start" ? glueText(prev, word, original) : glueText(word, prev, original);
  return true;
}

function tallestText(row: HTMLTableRowElement, flowing: boolean[]) {
  let best = -1;
  let height = 0;
  flowing.forEach((on, index) => {
    if (!on) return;
    const cell = row.cells[index];
    const text = cell?.textContent || "";
    if (!text.trim() || !cell) return;
    const measured = textHeight(cell, text);
    if (measured >= height) {
      height = measured;
      best = index;
    }
  });
  return best;
}

function joinPiece(prev: string, extra: string, original: string, from: number) {
  const text = glueText(prev, extra, original);
  const head = prev.replace(/\s+$/g, "");
  const tail = extra.replace(/^\s+/g, "");
  if (!head || !tail) return { text, next: from };
  let search = Math.max(0, from);
  while (search < original.length) {
    const at = original.indexOf(head, search);
    if (at < 0) break;
    const after = at + head.length;
    if (original.startsWith(tail, after)) return { text, next: after + tail.length };
    const gap = /^\s+/.exec(original.slice(after));
    if (gap && original.startsWith(tail, after + gap[0].length)) return { text, next: after + gap[0].length + tail.length };
    search = at + 1;
  }
  return { text, next: from };
}

export function splitOneRow(row: HTMLTableRowElement, first: number, later: number, bounds?: { pageBody?: number; left?: number }) {
  const cells = [...row.cells];
  if (!cells.length) return;
  const placeAt = placeColumn(row);
  const flowing = cells.map((cell, index) => flowingCell(cell, index, placeAt));
  if (!flowing.some(Boolean)) return;
  const source = cells.map((cell, index) => (flowing[index] ? cellPlain(cell) : ""));
  const placeName = placeAt >= 0 ? cellPlain(cells[placeAt]).replace(/\s*\(계속\)\s*$/, "") : "";
  const parts = source.map((text, index) => {
    if (!flowing[index] || !text) return [] as string[];
    const probe = (budget: number) => (sample: string) => textHeight(cells[index], sample) <= budget;
    return splitFittedText(text, probe(Math.max(lineBox(cells[index]) * 2, first - 8)), probe(Math.max(lineBox(cells[index]) * 2, later - 8)));
  });
  const count = Math.max(1, ...parts.map((part) => part.length));
  const rows: HTMLTableRowElement[] = [row];
  let anchor: HTMLTableRowElement = row;
  for (let piece = 0; piece < count; piece += 1) {
    const target = piece === 0 ? row : continuationRow(row, placeAt, placeName);
    const tds = [...target.cells];
    for (let index = 0; index < tds.length; index += 1) {
      if (!flowing[index]) continue;
      tds[index].textContent = parts[index][piece] || "";
    }
    if (piece > 0) {
      anchor.after(target);
      anchor = target;
      rows.push(target);
    }
  }
  const budgetFor = (index: number) => (index === 0 ? first : later);
  for (let index = 0; index < rows.length; index += 1) {
    const budget = budgetFor(index);
    const current = rows[index];
    if (!current) continue;
    let stalled = 0;
    for (let guard = 0; guard < 400 && current.offsetHeight > budget; guard += 1) {
      const cellIndex = tallestText(current, flowing);
      if (cellIndex < 0) break;
      let next = rows[index + 1];
      if (!next) {
        if (rows.length >= 40) break;
        next = continuationRow(row, placeAt, placeName);
        current.after(next);
        rows.push(next);
      }
      const from = current.cells[cellIndex];
      const to = next.cells[cellIndex];
      if (!from || !to) break;
      const before = current.offsetHeight;
      const snapshot = { from: from.textContent || "", to: to.textContent || "" };
      if (!moveWord(from, to, "end", source[cellIndex] || "")) break;
      if (shrinkStep(before, current.offsetHeight) === "undo") {
        from.textContent = snapshot.from;
        to.textContent = snapshot.to;
        break;
      }
      if (current.offsetHeight >= before) {
        stalled += 1;
        if (stalled >= 48) break;
      } else stalled = 0;
    }
    for (let guard = 0; guard < 400 && current.offsetHeight < budget - lineBox(current); guard += 1) {
      const donor = rows.slice(index + 1).find((item) => flowing.some((on, cell) => on && (item.cells[cell]?.textContent || "").trim()));
      if (!donor) break;
      const cellIndex = tallestText(donor, flowing);
      if (cellIndex < 0) break;
      const from = donor.cells[cellIndex];
      const to = current.cells[cellIndex];
      if (!from || !to) break;
      const snapshot = { from: from.textContent || "", to: to.textContent || "" };
      if (!moveWord(from, to, "start", source[cellIndex] || "")) break;
      if (current.offsetHeight > budget) {
        from.textContent = snapshot.from;
        to.textContent = snapshot.to;
        break;
      }
    }
  }
  const pageBody = bounds?.pageBody ?? later;
  const left = bounds?.left ?? first;
  const originAt = source.map(() => 0);
  for (let index = 0; index < rows.length; index += 1) {
    const current = rows[index];
    if (!current?.isConnected) continue;
    const limit = index === 0 && current.offsetHeight <= left ? left : pageBody;
    while (rows[index + 1]?.isConnected) {
      const next = rows[index + 1];
      if (!next) break;
      const snapshot = flowing.map((on, cell) => ({
        on,
        current: current.cells[cell]?.textContent || "",
        next: next.cells[cell]?.textContent || "",
      }));
      const joined = source.map(() => 0);
      let moved = false;
      snapshot.forEach((item, cell) => {
        if (!item.on || !item.next.trim()) return;
        const target = current.cells[cell];
        if (!target) return;
        const piece = joinPiece(item.current, item.next, source[cell] || "", originAt[cell] || 0);
        target.textContent = piece.text;
        joined[cell] = piece.next;
        moved = true;
      });
      if (!moved || current.offsetHeight > limit) {
        snapshot.forEach((item, cell) => {
          if (!item.on) return;
          if (current.cells[cell]) current.cells[cell].textContent = item.current;
          if (next.cells[cell]) next.cells[cell].textContent = item.next;
        });
        break;
      }
      joined.forEach((nextAt, cell) => {
        if (snapshot[cell]?.on) originAt[cell] = nextAt;
      });
      next.remove();
      rows.splice(index + 1, 1);
    }
  }
  rows.slice(1).forEach((extra) => {
    if (flowing.every((on, index) => !on || !(extra.cells[index]?.textContent || "").trim())) extra.remove();
  });
}

function sheetRows(root: HTMLElement) {
  return [...root.querySelectorAll<HTMLTableRowElement>("tr[data-pdf-block]")]
    .filter((row) => row.dataset.pdfBlock !== "head");
}

export function shrinkStep(before: number, after: number) {
  return after > before ? "undo" : "keep";
}

export function splitPassLimit(rowCount: number) {
  return Math.max(24, rowCount * 4 + 8);
}

export function splitTallRows(root: HTMLElement, pageCss: number) {
  const initial = sheetRows(root);
  if (!initial.some((row) => row.offsetHeight > 220)) return;
  const stuck = new Set<HTMLTableRowElement>();
  const limit = splitPassLimit(initial.length);
  for (let pass = 0; pass < limit; pass += 1) {
    const blocks = blockBoxes(root);
    const total = Math.max(root.scrollHeight, root.offsetHeight, 1);
    const starts = layoutPages(total, pageCss, blocks);
    const tall = sheetRows(root).find((row) => {
      if (stuck.has(row)) return false;
      const room = rowRoom(row, root, pageCss, starts, blocks);
      return row.offsetHeight > room.pageBody + 1;
    });
    if (!tall) return;
    const before = tall.offsetHeight;
    const room = rowRoom(tall, root, pageCss, starts, blocks);
    splitOneRow(tall, room.first, room.later, { pageBody: room.pageBody, left: room.left });
    if (!tall.isConnected || tall.offsetHeight > before - 1) stuck.add(tall);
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
