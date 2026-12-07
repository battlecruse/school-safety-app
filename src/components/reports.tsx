"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { getToken } from "@/lib/auth";
import { basePath } from "@/lib/base-path";
import { localDay, yearLabel } from "@/lib/format";
import { buildGongmun, DEFAULT_RELATED, seoulDay } from "@/lib/gongmun";
import { monthSnapshot } from "@/lib/month-result";
import { buildDocx, buildHwpx } from "@/lib/office-export";
import { downloadBlob, embedReportFonts, embedReportPhotos, htmlToPdf } from "@/lib/pdf";
import { buildReport, recentMonths, type BuiltReport } from "@/lib/report";
import type { LegalItem } from "@/lib/types";
import { useApp } from "./context";
import { Button, Field, Input, Modal } from "./ui";

export function AdminReports({ ym, onYm }: { ym: string; onYm: (ym: string) => void }) {
  const app = useApp();
  const settings = app.settings;
  const [report, setReport] = useState<BuiltReport | null>(null);
  const [evidence, setEvidence] = useState<LegalItem | null>(null);
  if (!settings) return null;
  const yl = yearLabel(settings.yearMode);
  const reportInput = { school: settings.schoolName, yearMode: settings.yearMode, locations: app.locations, records: app.records, ym, author: app.user?.name || app.user?.email, fontBase: `${window.location.origin}${basePath()}` };
  return (
    <div className="space-y-3">
      <section className="rounded-2xl bg-card p-4 shadow-sm">
        <h2 id="pdf-report" className="font-semibold">📄 보고서 PDF</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">‘안전점검보고서PDF_그록’ 폴더에 저장돼요. 이 기기에도 바로 받을 수 있어요.</p>
        <label className="mt-2 block text-sm">
          월
          <select className="mt-1 w-full rounded-xl border border-border bg-card px-3 py-2" value={ym} onChange={(event) => onYm(event.target.value)}>
            {recentMonths().map((month) => (
              <option key={month} value={month}>{month}</option>
            ))}
          </select>
        </label>
        <div className="mt-2 grid grid-cols-1 gap-2">
          <Button onClick={() => setReport(buildReport({ ...reportInput, kind: "month" }))}>📄 월간 보고서</Button>
          <Button variant="outline" onClick={() => setReport(buildReport({ ...reportInput, kind: "year" }))}>📚 {yl} 전체 보고서</Button>
        </div>
      </section>
      <section className="rounded-2xl bg-card p-4 shadow-sm">
        <h2 className="font-semibold">📎 법정점검 증빙</h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">증빙(PDF·사진)을 올리면 &apos;증빙서류/항목&apos; 폴더에 저장되고, 최근실시일이 기록되며 다음 예정일이 주기만큼 미뤄집니다.</p>
        {app.legal.map((item) => (
          <div key={item.name} className="flex items-center justify-between gap-2 border-b py-2 text-sm last:border-0">
            <span>
              {item.name}
              <small className="block text-muted-foreground">주기 {item.months}개월 · 최근 {item.last || "-"} · 다음 {item.next || "예정일 없음"}</small>
              {item.evidence.startsWith("http") ? <a className="text-primary" href={item.evidence} target="_blank" rel="noreferrer">증빙 폴더</a> : item.evidence ? <small className="text-muted-foreground">증빙 기록됨</small> : null}
            </span>
            <Button size="sm" variant="outline" onClick={() => setEvidence(item)}>증빙</Button>
          </div>
        ))}
      </section>
      {report ? <ReportPreview report={report} onClose={() => setReport(null)} /> : null}
      {evidence ? <EvidenceModal item={evidence} onClose={() => setEvidence(null)} /> : null}
    </div>
  );
}

function ReportPreview({ report, onClose }: { report: BuiltReport; onClose: () => void }) {
  const app = useApp();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState("");
  const [working, setWorking] = useState("");
  const [localError, setLocalError] = useState("");
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const token = app.demo ? "" : await getToken(false).catch(() => "");
        const withPhotos = await embedReportPhotos(report.html, app.records, token ? { token } : null);
        const next = await embedReportFonts(withPhotos);
        if (live) setHtml(next);
      } catch (error: unknown) {
        if (live) setLocalError(error instanceof Error ? error.message : "글꼴을 불러오지 못했습니다.");
      }
    })();
    return () => {
      live = false;
    };
  }, [report.html, app.demo, app.records]);
  const long = useLongReport(frameRef, html);

  async function makePdf() {
    if (!html) throw new Error("보고서를 아직 그리는 중입니다.");
    setWorking("PDF 보고서 만드는 중… (10초쯤 걸려요)");
    setLocalError("");
    try {
      return await htmlToPdf(html, frameRef.current);
    } finally {
      setWorking("");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#e8edf7]">
      <div className="flex items-center justify-between gap-2 border-b bg-card px-3 py-2">
        <b className="truncate text-sm">{report.title}</b>
        <button className="shrink-0 rounded-lg px-2 py-1 text-sm text-primary" onClick={onClose}>닫기</button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {html ? (
          <iframe ref={frameRef} title="보고서 미리보기" srcDoc={html} className="mx-auto block h-[1120px] w-[794px] max-w-full border-0 bg-white shadow" />
        ) : (
          <p className="text-center text-sm">{localError || "보고서를 그리는 중…"}</p>
        )}
        {long ? <p className="mt-2 text-center text-sm text-muted-foreground">페이지가 많아 뒤가 잘릴 수 있어요</p> : null}
      </div>
      <div className="space-y-2 border-t bg-card p-3">
        {working ? <p className="text-center text-sm">{working}</p> : null}
        {localError ? <p className="text-center text-sm text-destructive">{localError}</p> : null}
        <div className="grid grid-cols-2 gap-2">
          <Button
            disabled={!html || Boolean(working)}
            onClick={() => {
              void makePdf()
                .then((blob) => downloadBlob(blob, report.filename))
                .catch((error: unknown) => setLocalError(error instanceof Error ? error.message : "PDF를 만들지 못했습니다."));
            }}
          >
            이 기기에 받기
          </Button>
          <Button
            variant="outline"
            disabled={!html || Boolean(working) || Boolean(app.busy)}
            onClick={() => {
              void makePdf()
                .then((blob) => app.saveReportFile(blob, report.filename))
                .catch((error: unknown) => setLocalError(error instanceof Error ? error.message : "PDF를 만들지 못했습니다."));
            }}
          >
            드라이브에 저장
          </Button>
        </div>
      </div>
    </div>
  );
}

function useLongReport(frameRef: { current: HTMLIFrameElement | null }, html: string) {
  const [long, setLong] = useState(false);
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !html) return;
    const measure = () => setLong((frame.contentDocument?.body?.scrollHeight || 0) > 1123 * 40);
    frame.addEventListener("load", measure);
    const timer = window.setTimeout(measure, 400);
    return () => {
      frame.removeEventListener("load", measure);
      window.clearTimeout(timer);
    };
  }, [frameRef, html]);
  return long;
}

export function ResultReport({ ym, onClose }: { ym: string; onClose: () => void }) {
  const app = useApp();
  const settings = app.settings!;
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [receiver, setReceiver] = useState("내부결재");
  const [related, setRelated] = useState(DEFAULT_RELATED);
  const [sender, setSender] = useState(`${settings.schoolName}장`);
  const [drafter, setDrafter] = useState(app.user?.name || app.checkerName || "");
  const [enacted, setEnacted] = useState(seoulDay());
  const [signature, setSignature] = useState(true);
  const [photos, setPhotos] = useState(true);
  const [excludeTest, setExcludeTest] = useState(true);
  const [saveDocx, setSaveDocx] = useState(true);
  const [saveHwpx, setSaveHwpx] = useState(false);
  const [html, setHtml] = useState("");
  const [working, setWorking] = useState("");
  const [localError, setLocalError] = useState("");
  const report = useMemo(
    () =>
      buildReport({
        school: settings.schoolName,
        yearMode: settings.yearMode,
        locations: app.locations,
        records: app.records,
        kind: "month",
        ym,
        author: drafter,
        fontBase: typeof window === "undefined" ? "" : `${window.location.origin}${basePath()}`,
        includeTest: !excludeTest,
        signature,
        photos,
      }),
    [settings.schoolName, settings.yearMode, app.locations, app.records, ym, drafter, excludeTest, signature, photos],
  );
  const draft = useMemo(() => {
    const snapshot = monthSnapshot({ school: settings.schoolName, ym, locations: app.locations, records: app.records, includeTest: !excludeTest });
    return buildGongmun({ snapshot, pdfFilename: report.filename, receiver, related, sender, drafter, today: enacted });
  }, [settings.schoolName, ym, app.locations, app.records, excludeTest, report.filename, receiver, related, sender, drafter, enacted]);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        let next = report.html;
        if (photos) {
          const token = app.demo ? "" : await getToken(false).catch(() => "");
          next = await embedReportPhotos(next, app.records, token ? { token } : null);
        }
        next = await embedReportFonts(next);
        if (live) setHtml(next);
      } catch (error: unknown) {
        if (live) setLocalError(error instanceof Error ? error.message : "보고서를 그리지 못했습니다.");
      }
    })();
    return () => {
      live = false;
    };
  }, [report.html, photos, app.demo, app.records]);
  const long = useLongReport(frameRef, html);

  async function makePdf() {
    if (!html) throw new Error("보고서를 아직 그리는 중입니다.");
    setWorking("PDF 보고서 만드는 중… (10초쯤 걸려요)");
    setLocalError("");
    try {
      return await htmlToPdf(html, frameRef.current);
    } finally {
      setWorking("");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#e8edf7]">
      <div className="flex items-center justify-between gap-2 border-b bg-card px-3 py-2">
        <b className="truncate text-sm">{report.label} 결과 보고</b>
        <button className="shrink-0 rounded-lg px-2 py-1 text-sm text-primary" onClick={onClose}>닫기</button>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-auto lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.8fr)]">
        <div className="p-3">
          {html ? (
            <iframe ref={frameRef} title="결과 보고서 미리보기" srcDoc={html} className="mx-auto block h-[2800px] w-[794px] max-w-full border-0 bg-white shadow" />
          ) : (
            <p className="text-center text-sm">{localError || "보고서를 그리는 중…"}</p>
          )}
          {long ? <p className="mt-2 text-center text-sm">페이지가 많아 뒤가 잘릴 수 있어요</p> : null}
        </div>
        <div className="space-y-2 border-t bg-card p-3 lg:border-l lg:border-t-0">
          <div className="flex flex-wrap gap-3 text-sm">
            <label><input type="checkbox" checked={signature} onChange={(event) => setSignature(event.target.checked)} /> 서명란 넣기</label>
            <label><input type="checkbox" checked={photos} onChange={(event) => setPhotos(event.target.checked)} /> 사진 넣기</label>
            <label><input type="checkbox" checked={excludeTest} onChange={(event) => setExcludeTest(event.target.checked)} /> 테스트 기록 제외</label>
          </div>
          <Field label="수신">
            <Input value={receiver} onChange={(event) => setReceiver(event.target.value)} />
          </Field>
          <Field label="관련">
            <Input value={related} onChange={(event) => setRelated(event.target.value)} />
          </Field>
          <p className="text-xs text-muted-foreground">문서번호가 있으면 “1. 관련: ○○과-1234(2026. 12. 1.)”처럼 적어 주세요.</p>
          <Field label="발신명의">
            <Input value={sender} onChange={(event) => setSender(event.target.value)} />
          </Field>
          <Field label="기안자">
            <Input value={drafter} onChange={(event) => setDrafter(event.target.value)} />
          </Field>
          <Field label="시행일">
            <Input type="date" value={enacted} onChange={(event) => setEnacted(event.target.value)} />
          </Field>
          <textarea aria-label="공문 초안" readOnly className="h-72 w-full rounded-xl border border-border bg-white p-3 text-sm leading-6 text-black" value={draft.bodyText} />
          <Button
            onClick={() => {
              void navigator.clipboard.writeText(draft.bodyText).then(() => app.notify("에누리/K-에듀파인 기안 본문에 붙여 넣으세요."));
            }}
          >
            본문 복사
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => void buildHwpx(draft.bodyText).then((blob) => downloadBlob(blob, `${draft.filenameBase}.hwpx`)).catch((error: unknown) => setLocalError(error instanceof Error ? error.message : "한글 문서를 만들지 못했습니다."))}>한글 문서(.hwpx) 받기</Button>
            <Button variant="outline" onClick={() => void buildDocx(draft.bodyText).then((blob) => downloadBlob(blob, `${draft.filenameBase}.docx`)).catch((error: unknown) => setLocalError(error instanceof Error ? error.message : "Word 문서를 만들지 못했습니다."))}>Word(.docx) 받기</Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              disabled={!html || Boolean(working)}
              onClick={() => {
                void makePdf().then((blob) => downloadBlob(blob, report.filename)).catch((error: unknown) => setLocalError(error instanceof Error ? error.message : "PDF를 만들지 못했습니다."));
              }}
            >
              이 기기에 받기
            </Button>
            <Button
              variant="outline"
              disabled={!html || Boolean(working) || Boolean(app.busy)}
              onClick={() => {
                void makePdf()
                  .then(async (blob) => {
                    await app.saveReportFile(blob, report.filename);
                    if (app.demo) return;
                    if (saveDocx) await app.saveReportFile(await buildDocx(draft.bodyText), `${draft.filenameBase}.docx`);
                    if (saveHwpx) await app.saveReportFile(await buildHwpx(draft.bodyText), `${draft.filenameBase}.hwpx`);
                  })
                  .catch((error: unknown) => setLocalError(error instanceof Error ? error.message : "저장하지 못했습니다."));
              }}
            >
              드라이브에 저장
            </Button>
          </div>
          <label className="block text-sm"><input type="checkbox" checked={saveDocx} onChange={(event) => setSaveDocx(event.target.checked)} /> 공문 Word도 드라이브에 저장</label>
          <label className="block text-sm"><input type="checkbox" checked={saveHwpx} onChange={(event) => setSaveHwpx(event.target.checked)} /> 공문 한글도 드라이브에 저장</label>
          {app.demo ? <p className="text-xs text-muted-foreground">체험 모드에서는 드라이브에 저장하지 않습니다. 이 기기에 받기로 PDF를 받을 수 있습니다.</p> : null}
          {working ? <p className="text-center text-sm">{working}</p> : null}
          {localError ? <p className="text-center text-sm text-destructive">{localError}</p> : null}
        </div>
      </div>
    </div>
  );
}

function EvidenceModal({ item, onClose }: { item: LegalItem; onClose: () => void }) {
  const app = useApp();
  const [done, setDone] = useState(localDay(new Date().toISOString()));
  const [file, setFile] = useState<File | null>(null);
  return (
    <Modal open title="증빙 올리기" onClose={onClose}>
      <p className="text-sm">{item.name}</p>
      <p className="text-xs text-muted-foreground">주기 {item.months}개월 · 최근 실시 {item.last || "없음"} · 다음 {item.next || "예정일 없음"}</p>
      <Field label="실시일">
        <Input type="date" value={done} onChange={(event) => setDone(event.target.value)} />
      </Field>
      <Field label="PDF 또는 사진 고르기">
        <Input
          type="file"
          accept="application/pdf,image/*"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </Field>
      <Button
        className="mt-2 w-full"
        disabled={!file || Boolean(app.busy)}
        onClick={() => {
          if (!file) return;
          void app.uploadEvidence(item.name, file, done).then((ok) => {
            if (ok) onClose();
          });
        }}
      >
        올리기
      </Button>
    </Modal>
  );
}
