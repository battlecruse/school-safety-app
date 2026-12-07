"use client";

import { useEffect, useRef, useState } from "react";
import { basePath } from "@/lib/base-path";
import { localDay, yearLabel } from "@/lib/format";
import { downloadBlob, embedReportFonts, htmlToPdf } from "@/lib/pdf";
import { officerLabel } from "@/lib/result-report";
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
          <Button onClick={() => setReport(buildReport({ school: settings.schoolName, yearMode: settings.yearMode, locations: app.locations, records: app.records, kind: "month", ym, author: officerLabel(settings.officerName, settings.officerTitle) || app.user?.email, fontBase: `${window.location.origin}${basePath()}` }))}>📄 월간 보고서</Button>
          <Button variant="outline" onClick={() => setReport(buildReport({ school: settings.schoolName, yearMode: settings.yearMode, locations: app.locations, records: app.records, kind: "year", ym, author: officerLabel(settings.officerName, settings.officerTitle) || app.user?.email, fontBase: `${window.location.origin}${basePath()}` }))}>📚 {yl} 전체 보고서</Button>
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
    void embedReportFonts(report.html)
      .then((next) => {
        if (live) setHtml(next);
      })
      .catch((error: unknown) => {
        if (live) setLocalError(error instanceof Error ? error.message : "글꼴을 불러오지 못했습니다.");
      });
    return () => {
      live = false;
    };
  }, [report.html]);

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
