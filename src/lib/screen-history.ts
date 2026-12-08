export type AppScreen = {
  tab: string;
  adm: string;
  mode: string;
  step: number;
  done: boolean;
  openId: string;
  hintId: string;
  fold: string;
  formGuide: boolean;
  guide: boolean;
  manual: boolean;
  name: boolean;
  pin: boolean;
  qr: boolean;
  loc: boolean;
  ask: boolean;
  confirm: boolean;
};

export function sameScreen(a: AppScreen, b: AppScreen) {
  return (Object.keys(a) as (keyof AppScreen)[]).every((key) => a[key] === b[key]);
}

export function commitStack(stack: AppScreen[], next: AppScreen): { stack: AppScreen[]; op: "push" | "replace" | "same" } {
  const top = stack[stack.length - 1];
  if (!top) return { stack: [next], op: "push" };
  if (sameScreen(top, next)) return { stack, op: "same" };
  if (!top.done && next.done && top.tab === next.tab && top.step === next.step && top.mode === next.mode && top.openId === next.openId && top.hintId === next.hintId) {
    return { stack: [...stack.slice(0, -1), next], op: "replace" };
  }
  return { stack: [...stack, next], op: "push" };
}

type Listener = (screen: AppScreen) => void;

let stack: AppScreen[] = [];
let draft: AppScreen | null = null;
let applying = false;
let pending = false;
let booted = false;
const listeners = new Set<Listener>();

export function isApplyingHistory() {
  return applying;
}

export function historyTop() {
  return stack[stack.length - 1] || null;
}

export function historyRecord(safety: AppScreen[], current: unknown = typeof history === "undefined" ? null : history.state) {
  const base = current && typeof current === "object" ? { ...(current as Record<string, unknown>) } : {};
  return { ...base, safety };
}

function writeHistory(op: "push" | "replace") {
  if (typeof history === "undefined") return;
  const data = historyRecord(stack);
  if (op === "replace") history.replaceState(data, "");
  else history.pushState(data, "");
}

export function bootScreenHistory(home: AppScreen) {
  if (booted) return;
  booted = true;
  draft = home;
  stack = [home];
  writeHistory("replace");
}

export function subscribeScreen(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function flushScreen() {
  pending = false;
  if (applying || !draft) return;
  const result = commitStack(stack, draft);
  if (result.op === "same") return;
  stack = result.stack;
  writeHistory(result.op === "replace" ? "replace" : "push");
}

export function alignHistory(partial: Partial<AppScreen>) {
  if (!draft || !stack.length) return;
  const next = { ...draft, ...partial };
  draft = next;
  if (sameScreen(stack[stack.length - 1], next)) return;
  stack = [...stack.slice(0, -1), next];
  writeHistory("replace");
}

export function commitScreen(partial: Partial<AppScreen>) {
  if (!draft || applying) return;
  draft = { ...draft, ...partial };
  if (applying || pending) return;
  pending = true;
  queueMicrotask(flushScreen);
}

export function goBack(matches?: (screen: AppScreen) => boolean) {
  if (applying) return false;
  const top = stack[stack.length - 1];
  if (!top || stack.length < 2) return false;
  if (matches && !matches(top)) return false;
  history.back();
  return true;
}

export function bindScreenHistory() {
  if (typeof window === "undefined") return () => {};
  const onPop = (event: PopStateEvent) => {
    const next = (event.state as { safety?: AppScreen[] } | null)?.safety;
    if (!next?.length) return;
    stack = next;
    draft = next[next.length - 1] || draft;
    applying = true;
    const screen = draft;
    if (screen) for (const listener of listeners) listener(screen);
    requestAnimationFrame(() => requestAnimationFrame(() => { applying = false; }));
  };
  window.addEventListener("popstate", onPop);
  return () => window.removeEventListener("popstate", onPop);
}
