"use client";

import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { DEVELOPER_EMAIL, developerContact } from "@/lib/appInfo";
import { withBase } from "@/lib/base-path";
import { modeNote } from "@/lib/format";
import type { Settings as SchoolSettings } from "@/lib/types";
import { cn } from "@/lib/utils";

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground", className)}>
      <Shield className="size-6" aria-hidden />
    </span>
  );
}

export function Toast({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div id="toast" className="show" role="status">
      {text}
    </div>
  );
}

export function ModeNote({ email }: { email: string }) {
  return <p className="rounded-2xl bg-accent px-4 py-3 text-sm leading-6">{modeNote(email)}</p>;
}

export function manualHref(settings: SchoolSettings | null) {
  const custom = settings?.manualUrl.trim();
  return custom || withBase("/manual/");
}

export function DeveloperCredit() {
  return (
    <p className="devcredit">
      만든 사람 · <a className="devmail" href={`mailto:${DEVELOPER_EMAIL}`}>{developerContact()}</a>
    </p>
  );
}

export function LegalLinks({ className }: { className?: string }) {
  return (
    <nav className={cn("flex flex-wrap justify-center gap-x-3 gap-y-1 text-center text-xs leading-5", className)} aria-label="안내">
      <a className="text-primary" href={withBase("/privacy.html")}>
        개인정보처리방침
      </a>
      <a className="text-primary" href={withBase("/terms.html")}>
        이용약관
      </a>
    </nav>
  );
}

export function QrImage({ text, label }: { text: string; label: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    void import("qrcode").then((mod) =>
      mod.toDataURL(text, { margin: 1, width: 220, errorCorrectionLevel: "M" }).then((url) => {
        if (live) setSrc(url);
      }),
    );
    return () => {
      live = false;
    };
  }, [text]);
  if (!src) return <div className="size-44 rounded-xl bg-muted" />;
  return <img src={src} alt={label} className="size-44 rounded-xl border border-border bg-white p-2" />;
}
