import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";

const base = process.env.APP_URL || "http://127.0.0.1:43123";
const outDir = "docs/screenshots";
await mkdir(outDir, { recursive: true });

const width = 4032;
const height = 3024;
const noise = Buffer.alloc(width * height);
for (let i = 0; i < noise.length; i += 4096) noise.set(crypto.getRandomValues(new Uint8Array(Math.min(4096, noise.length - i))), i);
const raw = Buffer.alloc(width * height * 3);
for (let y = 0; y < height; y += 1) {
  for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 3;
    const n = noise[y * width + x];
    raw[i] = (n + Math.round((x / width) * 70)) % 256;
    raw[i + 1] = (180 + Math.round(Math.sin(x / 40) * 40) + (n % 30)) % 256;
    raw[i + 2] = (90 + Math.round((y / height) * 80) + (n % 25)) % 256;
  }
}
const samplePath = "docs/screenshots/sample-phone.jpg";
await sharp(raw, { raw: { width, height, channels: 3 } })
  .jpeg({ quality: 92 })
  .withMetadata({ orientation: 6 })
  .toFile(samplePath);
const before = (await readFile(samplePath)).length;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

async function shot(url, name) {
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${outDir}/${name}.png` });
}

await shot(`${base}/?demo=1&view=setup`, "01-admin-first-run");
await shot(`${base}/?demo=1&view=setup&account=workspace`, "01b-admin-workspace");
await shot(`${base}/?demo=1`, "02-places");
await shot(`${base}/?demo=1&view=inspect`, "03-inspect");

await page.getByRole("button", { name: "콘센트 파손·탄 자국" }).click();
await page.getByRole("button", { name: /건 선택/ }).click();
const gallery = page.locator("input[type=file]").first();
await gallery.setInputFiles(samplePath);
await page.getByText("사진 줄이는 중").waitFor({ timeout: 8000 }).catch(() => undefined);
await page.waitForFunction(() => window.__lastPhotoStats, null, { timeout: 20000 });
const stats = await page.evaluate(() => window.__lastPhotoStats);
await page.screenshot({ path: `${outDir}/03b-inspect-photo.png` });

await shot(`${base}/?demo=1&view=month`, "04-month");

await page.setViewportSize({ width: 1280, height: 800 });
await shot(`${base}/?demo=1`, "05-places-desktop");

await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${base}/?demo=1&view=admin`, { waitUntil: "networkidle" });
await page.getByText("관리자 모드").first().waitFor();
await page.screenshot({ path: `${outDir}/06-admin-home.png` });

await page.setViewportSize({ width: 900, height: 1200 });
await page.getByRole("button", { name: "📄 월간 보고서" }).click();
const preview = page.frameLocator("iframe[title='보고서 미리보기']");
await preview.getByRole("heading", { name: /시설 안전점검 보고서/ }).waitFor({ timeout: 20000 });
await page.screenshot({ path: `${outDir}/07-report.png` });
const [download] = await Promise.all([
  page.waitForEvent("download", { timeout: 60000 }),
  page.getByRole("button", { name: "이 기기에 받기" }).click(),
]);
const pdfPath = await download.path();
const pdfBytes = await readFile(pdfPath);
if (pdfBytes.subarray(0, 5).toString() !== "%PDF-") throw new Error("보고서 PDF가 만들어지지 않았습니다.");

await browser.close();

const report = {
  sample: "4032x3024 JPEG, EXIF orientation 6, phone-like detail",
  beforeBytes: before,
  after: stats,
  reportPdfBytes: pdfBytes.length,
};
await writeFile("docs/screenshots/photo-measure.json", JSON.stringify(report, null, 2));
await rm(samplePath, { force: true });
console.log(JSON.stringify(report, null, 2));
