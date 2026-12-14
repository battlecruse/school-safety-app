import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { chromium, type Page } from "playwright";

const require = createRequire(new URL("../package.json", import.meta.url));
const esbuild = require("esbuild") as typeof import("esbuild");

async function bundleSource() {
  const bundled = await esbuild.build({
    stdin: {
      contents: `import { splitOneRow, splitTallRows } from "./src/lib/pdf.ts";
globalThis.splitOneRow = splitOneRow;
globalThis.splitTallRows = splitTallRows;
`,
      resolveDir: new URL("..", import.meta.url).pathname,
      sourcefile: "pdf-row-entry.ts",
      loader: "ts",
    },
    bundle: true,
    format: "iife",
    write: false,
    platform: "browser",
    external: ["html2canvas", "jspdf"],
  });
  return bundled.outputFiles[0]?.text || "";
}

const css = `
  .report-pdf-sheet{font-family:"Malgun Gothic",sans-serif;width:794px;box-sizing:border-box;padding:20px 24px 10px}
  table{width:100%;border-collapse:collapse;table-layout:fixed}
  th,td{border:1px solid #d5deea;padding:5px 6px 7px;font-size:8.5pt;text-align:left;vertical-align:top;word-break:keep-all;line-height:1.45}
  .num{text-align:center}
  .nw{white-space:nowrap}
`;
const cols = `<colgroup><col style="width:4%"><col style="width:12%"><col style="width:11%"><col style="width:14%"><col style="width:6%"><col style="width:14%"><col style="width:9%"><col style="width:14%"><col style="width:8%"><col style="width:8%"></colgroup>`;
const head = `<tr data-pdf-block="head" data-pdf-table="finds"><th>번호</th><th>장소</th><th>위치·부위</th><th>점검항목</th><th>판정</th><th>지적 내용</th><th>조치 구분</th><th>조치 내용</th><th>상태</th><th>사진</th></tr>`;

function wordsOf(text: string) {
  return text.split(/\s+/).filter(Boolean);
}

async function openSheet(page: Page, body: string, source: string) {
  await page.setContent(`<!doctype html><style>${css}</style><div class="report-pdf-sheet"><table class="finds">${cols}${head}${body}</table></div>`);
  await page.evaluate(source);
}

test("여덟 줄을 넘는 긴 행도 페이지 안에 들어가고 단어 사이에서만 나뉜다", async () => {
  const source = await bundleSource();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    const sentence = "가나 다라 마바 사아 자차";
    const memo = Array.from({ length: 160 }, () => sentence).join(" ");
    const rows = Array.from({ length: 9 }, (_, index) => {
      const tag = `꼬리${index + 1}`;
      return `<tr data-pdf-block data-pdf-table="finds"><td class="num">${index + 1}</td><td>장소${index + 1}</td><td>바닥</td><td>점검 항목</td><td class="num">✕</td><td>${memo} ${tag}</td><td class="nw">자체</td><td>보수 완료 확인</td><td>완료</td><td></td></tr>`;
    }).join("");
    await openSheet(page, rows, source);
    const result = await page.evaluate(() => {
      const root = document.querySelector(".report-pdf-sheet") as HTMLElement;
      const pageCss = 794 * (285 / 210);
      (globalThis as unknown as { splitTallRows: (node: HTMLElement, pageCss: number) => void }).splitTallRows(root, pageCss);
      const body = [...root.querySelectorAll("tr[data-pdf-block]")].filter((row) => (row as HTMLElement).dataset.pdfBlock !== "head") as HTMLTableRowElement[];
      return {
        pageCss,
        rows: body.map((row) => ({
          name: row.cells[1]?.textContent || "",
          h: row.offsetHeight,
          memo: row.cells[5]?.textContent || "",
        })),
      };
    });
    const limit = result.pageCss - 16;
    for (const row of result.rows) assert.ok(row.h <= limit, `${row.name} ${row.h} > ${limit}`);
    const onPage = new Map<string, number>();
    let used = 0;
    let pageNo = 0;
    for (const row of result.rows) {
      if (used > 0 && used + row.h > result.pageCss) {
        pageNo += 1;
        used = 0;
      }
      used += row.h;
      if (!row.name.includes("(계속)")) continue;
      const key = `${pageNo}:${row.name.replace(/\s*\(계속\)\s*$/, "")}`;
      onPage.set(key, (onPage.get(key) || 0) + 1);
    }
    for (const [key, count] of onPage) assert.equal(count, 1, key);
    for (let index = 1; index <= 9; index += 1) {
      const pieces = result.rows.filter((row) => row.name.replace(/\s*\(계속\)\s*$/, "") === `장소${index}`);
      assert.ok(pieces.length >= 2, `장소${index} 조각 ${pieces.length}`);
      const got = wordsOf(pieces.map((piece) => piece.memo).join(" "));
      const want = wordsOf(`${Array.from({ length: 160 }, () => sentence).join(" ")} 꼬리${index}`);
      assert.deepEqual(got, want);
      for (let piece = 0; piece < pieces.length - 1; piece += 1) {
        assert.match(pieces[piece]?.memo || "", /(가나|다라|마바|사아|자차|꼬리\d+)$/);
      }
    }
    const counts = new Map<string, number>();
    for (const row of result.rows) {
      if (!row.name.includes("(계속)")) continue;
      const key = row.name.replace(/\s*\(계속\)\s*$/, "");
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    for (const [name, count] of counts) assert.equal(count >= 1, true, name);
  } finally {
    await browser.close();
  }
});

test("마지막 줄의 짧은 단어를 옮겨도 높이가 그대로면 그 줄을 비울 때까지 옮긴다", async () => {
  const source = await bundleSource();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    const memo = "가 나 다 라 마 바 사 아 자 차 ".repeat(6).trim();
    await openSheet(page, `<tr data-pdf-block data-pdf-table="finds"><td class="num">1</td><td>체육관</td><td>바닥</td><td>점검 항목</td><td class="num">✕</td><td>${memo}</td><td class="nw">자체</td><td>보수 완료</td><td>완료</td><td></td></tr>`, source);
    const result = await page.evaluate(() => {
      const row = document.querySelector("tr[data-pdf-block]:not([data-pdf-block='head'])") as HTMLTableRowElement;
      const cell = row.cells[5];
      if (!cell) return { full: 0, one: 0, budget: 0, rows: [] as { name: string; h: number; memo: string }[] };
      const fullText = cell.textContent || "";
      cell.textContent = "가";
      const one = row.offsetHeight;
      cell.textContent = fullText;
      const full = row.offsetHeight;
      const budget = one + Math.max(4, Math.round((full - one) / 4));
      (globalThis as unknown as { splitOneRow: (row: HTMLTableRowElement, first: number, later: number) => void }).splitOneRow(row, budget, budget);
      const rows = [...document.querySelectorAll("tr[data-pdf-block]")].filter((item) => (item as HTMLElement).dataset.pdfBlock !== "head") as HTMLTableRowElement[];
      return {
        full,
        one,
        budget,
        rows: rows.map((item) => ({ name: item.cells[1]?.textContent || "", h: item.offsetHeight, memo: item.cells[5]?.textContent || "" })),
      };
    });
    assert.ok(result.full > result.budget, `full ${result.full} budget ${result.budget}`);
    assert.ok(result.rows[0] && result.rows[0].h <= result.budget, `첫 조각 ${result.rows[0]?.h} 한도 ${result.budget} 한 줄 ${result.one} 전체 ${result.full}`);
    assert.ok(result.rows.length >= 2);
    const got = wordsOf(result.rows.map((row) => row.memo).join(" "));
    assert.deepEqual(got, wordsOf(memo));
    for (const row of result.rows) {
      if (!row.memo) continue;
      assert.match(row.memo, /^(가|나|다|라|마|바|사|아|자|차)/);
    }
  } finally {
    await browser.close();
  }
});

test("한 페이지에 들어가는 짧은 꼬리는 같은 행 조각에 합친다", async () => {
  const source = await bundleSource();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    const bits = ["바닥", "마감", "들뜸", "미끄럼", "학생", "안전"];
    const words = (target: number) => {
      let text = "";
      let index = 0;
      while (text.length < target) text += `${bits[index++ % bits.length]} `;
      return text.trim();
    };
    const memo = words(1315);
    const fix = words(297);
    const findsCss = `${css}
      table.finds td{font-size:7.5pt}
      th{background:#e4edf5;font-weight:700;text-align:center;padding-top:7px}
    `;
    await page.setContent(`<!doctype html><style>${findsCss}</style><div class="report-pdf-sheet"><table class="finds">${cols}${head}<tr data-pdf-block data-pdf-table="finds"><td class="num">1</td><td>정문</td><td>바닥</td><td>점검 항목</td><td class="num">◯</td><td>이상 없음</td><td class="nw">자체</td><td>해당 없음</td><td>완료</td><td></td></tr></table></div>`);
    await page.evaluate(source);
    const shortSame = await page.evaluate(() => {
      const root = document.querySelector(".report-pdf-sheet") as HTMLElement;
      const before = root.innerHTML;
      (globalThis as unknown as { splitTallRows: (node: HTMLElement, pageCss: number) => void }).splitTallRows(root, 794 * (285 / 210));
      return root.innerHTML === before;
    });
    assert.equal(shortSame, true);
    await page.setContent(`<!doctype html><style>${findsCss}</style><div class="report-pdf-sheet"><table class="finds">${cols}${head}<tr class="x" data-pdf-block data-pdf-table="finds"><td class="num">8</td><td>본관 2층 화장실</td><td>바닥</td><td>점검 항목 확인</td><td class="num">✕</td><td>${memo}</td><td class="nw">자체수리</td><td>${fix}</td><td>완료</td><td class="pics">없음</td></tr></table></div>`);
    await page.evaluate(source);
    const result = await page.evaluate(() => {
      const root = document.querySelector(".report-pdf-sheet") as HTMLElement;
      const pageCss = 794 * (285 / 210);
      (globalThis as unknown as { splitTallRows: (node: HTMLElement, pageCss: number) => void }).splitTallRows(root, pageCss);
      const head = root.querySelector("tr[data-pdf-block='head']");
      const headH = head?.getBoundingClientRect().height || 0;
      const reserve = headH < 8 ? 40 : Math.min(72, Math.max(24, headH + 2));
      const pageBody = Math.max(240, pageCss - reserve);
      const body = [...root.querySelectorAll("tr[data-pdf-block]")].filter((row) => (row as HTMLElement).dataset.pdfBlock !== "head") as HTMLTableRowElement[];
      const rows = body.map((row) => ({
        name: row.cells[1]?.textContent || "",
        h: row.offsetHeight,
        memo: row.cells[5]?.textContent || "",
        fix: row.cells[7]?.textContent || "",
      }));
      let foldable = false;
      for (let index = 0; index < body.length - 1; index += 1) {
        const current = body[index];
        const next = body[index + 1];
        if (!current || !next) continue;
        const currentPlace = (current.cells[1]?.textContent || "").replace(/\s*\(계속\)\s*$/, "");
        const nextPlace = (next.cells[1]?.textContent || "").replace(/\s*\(계속\)\s*$/, "");
        if (currentPlace !== nextPlace) continue;
        const cells = [5, 7];
        const snapshot = cells.map((cell) => ({
          cell,
          current: current.cells[cell]?.textContent || "",
          next: next.cells[cell]?.textContent || "",
        }));
        for (const item of snapshot) {
          const extra = item.next.trim();
          const target = current.cells[item.cell];
          if (!extra || !target) continue;
          const prev = item.current.trim();
          target.textContent = prev ? `${prev} ${extra}` : extra;
        }
        if (current.offsetHeight <= pageBody + 1) foldable = true;
        for (const item of snapshot) {
          const target = current.cells[item.cell];
          if (target) target.textContent = item.current;
        }
      }
      return { pageBody, foldable, rows };
    });
    assert.equal(result.foldable, false);
    assert.ok(result.rows.length >= 2);
    for (const row of result.rows) assert.ok(row.h <= result.pageBody + 1, `${row.name} ${row.h} > ${result.pageBody}`);
    const gotMemo = wordsOf(result.rows.map((row) => row.memo).join(" "));
    const gotFix = wordsOf(result.rows.map((row) => row.fix).join(" "));
    assert.deepEqual(gotMemo, wordsOf(memo));
    assert.deepEqual(gotFix, wordsOf(fix));
    for (let index = 0; index < result.rows.length - 1; index += 1) {
      assert.match(result.rows[index]?.memo || "", /(바닥|마감|들뜸|미끄럼|학생|안전)$/);
    }
    let used = 0;
    let pageNo = 0;
    const onPage = new Map<string, number>();
    for (const row of result.rows) {
      if (used > 0 && used + row.h > result.pageBody + 1) {
        pageNo += 1;
        used = 0;
      }
      used += row.h;
      const key = `${pageNo}:${row.name.replace(/\s*\(계속\)\s*$/, "")}`;
      onPage.set(key, (onPage.get(key) || 0) + 1);
    }
    for (const [key, count] of onPage) assert.equal(count, 1, key);
  } finally {
    await browser.close();
  }
});

test("공백 없이 잘린 꼬리를 다시 붙일 때 띄어쓰기를 넣지 않는다", async () => {
  const source = await bundleSource();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  try {
    const token = `가${"나".repeat(180)}다`;
    const tightCss = `${css} td{overflow-wrap:anywhere;word-break:break-all}`;
    await page.setContent(`<!doctype html><style>${tightCss}</style><div class="report-pdf-sheet"><table class="finds">${cols}${head}<tr data-pdf-block data-pdf-table="finds"><td class="num">1</td><td>주소</td><td>바닥</td><td>점검 항목</td><td class="num">✕</td><td>${token}</td><td class="nw">자체</td><td>확인</td><td>완료</td><td></td></tr></table></div>`);
    await page.evaluate(source);
    const result = await page.evaluate(() => {
      const row = document.querySelector("tr[data-pdf-block]:not([data-pdf-block='head'])") as HTMLTableRowElement;
      const full = row.offsetHeight;
      (globalThis as unknown as { splitOneRow: (row: HTMLTableRowElement, first: number, later: number, bounds?: { pageBody?: number; left?: number }) => void }).splitOneRow(row, 160, 160, { pageBody: 4000, left: 4000 });
      const rows = [...document.querySelectorAll("tr[data-pdf-block]")].filter((item) => (item as HTMLElement).dataset.pdfBlock !== "head") as HTMLTableRowElement[];
      return { full, memos: rows.map((item) => item.cells[5]?.textContent || "") };
    });
    assert.ok(result.full > 160, `전체 높이 ${result.full}`);
    assert.equal(result.memos.join(""), token);
    for (const memo of result.memos) assert.equal(memo.includes(" "), false);
  } finally {
    await browser.close();
  }
});
