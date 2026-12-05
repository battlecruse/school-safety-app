"use client";

import { useState } from "react";
import { MANUAL } from "@/lib/manual-copy";
import { Modal } from "./ui";

export function ManualSheet({ open, admin, onClose }: { open: boolean; admin: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<"staff" | "admin">(admin ? "admin" : "staff");
  const page = MANUAL[admin ? tab : "staff"];
  return (
    <Modal open={open} title="📖 사용설명서" onClose={onClose}>
      {admin ? (
        <div className="seg mantabs">
          <button type="button" className={tab === "staff" ? "on" : ""} onClick={() => setTab("staff")}>👤 담당자용</button>
          <button type="button" className={tab === "admin" ? "on" : ""} onClick={() => setTab("admin")}>🔐 관리자용</button>
        </div>
      ) : null}
      <div className="man">
        <p className="mani">{page.i}</p>
        <ol className="mans">
          {page.s.map((step) => (
            <li key={step[0]}><b>{step[0]}</b><span>{step[1]}</span></li>
          ))}
        </ol>
        {page.x.map((extra) => (
          <div className="manx" key={extra[0]}><b>{extra[0]}</b><p>{extra[1]}</p></div>
        ))}
        <div className="manh">자주 묻는 질문</div>
        {page.f.map((faq) => (
          <details className="manq" key={faq[0]}>
            <summary>{faq[0]}</summary>
            <p>{faq[1]}</p>
          </details>
        ))}
      </div>
    </Modal>
  );
}
