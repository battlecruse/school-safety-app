"use client";

import { useEffect, useState } from "react";
import { alignHistory, commitScreen, dismissTop, subscribeScreen } from "@/lib/screen-history";

type Ask = {
  title: string;
  body: string;
  ok: string;
  danger?: boolean;
  resolve: (yes: boolean) => void;
};

let openAsk: (ask: Ask) => void = () => {};

export function askConfirm(input: { title: string; body: string; ok?: string; danger?: boolean }) {
  return new Promise<boolean>((resolve) => {
    openAsk({ title: input.title, body: input.body, ok: input.ok || "확인", danger: input.danger, resolve });
  });
}

export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  useEffect(() => {
    openAsk = (next) => setAsk(next);
    return () => {
      openAsk = () => {};
    };
  }, []);
  useEffect(() => subscribeScreen((screen) => {
    if (screen.confirm) {
      setAsk((current) => {
        if (!current) alignHistory({ confirm: false });
        return current;
      });
      return;
    }
    setAsk((current) => {
      current?.resolve(false);
      return null;
    });
  }), []);
  useEffect(() => {
    commitScreen({ confirm: Boolean(ask) });
    return () => { commitScreen({ confirm: false }); };
  }, [ask]);
  if (!ask) return null;
  const close = (yes: boolean) => {
    const resolve = ask.resolve;
    setAsk(null);
    dismissTop((screen) => screen.confirm);
    resolve(yes);
  };
  return (
    <div className="sheet-bg" onClick={() => close(false)}>
      <div className="sheet confirm" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={(event) => event.stopPropagation()}>
        <div className="grab" aria-hidden />
        <h3 id="confirm-title">{ask.title}</h3>
        <p className="note">{ask.body}</p>
        <div className="btns">
          <button className="btn ghost" type="button" onClick={() => close(false)}>취소</button>
          <button className={ask.danger ? "btn red" : "btn"} type="button" onClick={() => close(true)}>{ask.ok}</button>
        </div>
      </div>
    </div>
  );
}
