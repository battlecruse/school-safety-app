export const LEGAL_YEAR_MIN = 2000;
export const LEGAL_YEAR_MAX = 2100;

export type LegalDateVerdict = { commit: false; hint: string } | { commit: true; date: string };

/** 확정된 날짜만 저장합니다. 비우기는 허용하고, 2000–2100 밖의 연도는 거절합니다. */
export function legalDateVerdict(value: string): LegalDateVerdict {
  const text = value.trim();
  if (!text) return { commit: true, date: "" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return { commit: false, hint: "" };
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  if (year < LEGAL_YEAR_MIN || year > LEGAL_YEAR_MAX) return { commit: false, hint: "2000년부터 2100년 사이로 적어 주세요." };
  const parsed = new Date(Date.UTC(year, month - 1, day));
  const real = parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
  if (!real) return { commit: false, hint: "날짜를 다시 확인해 주세요." };
  return { commit: true, date: text };
}

/** 입력 중인 날짜는 저장값이 바뀌어도 유지하고, 포커스가 없으면 저장된 날짜를 보여 줍니다. */
export function legalDateDraft(input: { focused: boolean; saved: string; draft: string }) {
  return input.focused ? input.draft : input.saved;
}

/** 캘린더 링크에 넣을 수 있는 확정 날짜입니다. 범위를 벗어난 값은 빈 문자열입니다. */
export function legalCalendarDate(value: string) {
  const verdict = legalDateVerdict(value);
  return verdict.commit ? verdict.date : "";
}

type TimerControls = {
  set: (fn: () => void, ms: number) => number;
  clear: (id: number) => void;
};

/** 기다리는 동안 들어온 값 중 마지막만 실행합니다. */
export function createLatestSchedule<T>(delayMs: number, timers: TimerControls) {
  let timer = 0;
  let generation = 0;
  let queued: T | undefined;
  let has = false;
  let fire: ((value: T) => void) | null = null;
  const emit = () => {
    if (!has || !fire) return;
    const next = queued as T;
    const emitNow = fire;
    has = false;
    queued = undefined;
    generation += 1;
    emitNow(next);
  };
  return {
    push(value: T, onFire: (value: T) => void) {
      queued = value;
      has = true;
      fire = onFire;
      generation += 1;
      const mine = generation;
      timers.clear(timer);
      timer = timers.set(() => {
        if (!has || mine !== generation) return;
        emit();
      }, delayMs);
    },
    flush() {
      timers.clear(timer);
      emit();
    },
  };
}
