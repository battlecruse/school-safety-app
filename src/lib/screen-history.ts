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

/** 뒤로 가면 이 앱을 벗어나 about:blank 같은 빈 문서로 나갈 수 있는 상태입니다. */
export function backWouldLeaveApp(input: { stackLength: number; historyLength: number; currentHasSafety: boolean }) {
  return input.stackLength < 2 || input.historyLength < 2 || !input.currentHasSafety;
}

/** 맨 위 화면만 지운 기록입니다. 브라우저 뒤로 가기는 쓰지 않습니다. */
export function screenAfterDismiss(stack: AppScreen[], matches?: (screen: AppScreen) => boolean) {
  const top = stack[stack.length - 1];
  if (!top || stack.length < 2 || (matches && !matches(top))) return { stack, dismissed: false };
  return { stack: stack.slice(0, -1), dismissed: true };
}

export function goBack(matches?: (screen: AppScreen) => boolean) {
  if (applying || typeof history === "undefined") return false;
  const top = stack[stack.length - 1];
  if (!top || stack.length < 2) return false;
  if (matches && !matches(top)) return false;
  const state = history.state as { safety?: AppScreen[] } | null;
  if (backWouldLeaveApp({
    stackLength: stack.length,
    historyLength: history.length,
    currentHasSafety: Boolean(state?.safety?.length),
  })) return false;
  history.back();
  return true;
}

/** 확인 창처럼 맨 위 화면을 닫습니다. 페이지를 떠나지 않도록 현재 기록을 바꿉니다. */
export function dismissTop(matches?: (screen: AppScreen) => boolean) {
  if (applying) return false;
  const next = screenAfterDismiss(stack, matches);
  if (!next.dismissed) return false;
  stack = next.stack;
  draft = stack[stack.length - 1] || draft;
  writeHistory("replace");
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
