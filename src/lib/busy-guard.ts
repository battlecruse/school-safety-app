/** 진행 표시를 켠 작업이 성공이든 오류든 끝나면 표시를 끕니다. 이미 진행 중이면 다시 켜지 않습니다. */
export async function runBusyTask(input: {
  busy: { current: boolean };
  label: string;
  setBusy: (label: string | null) => void;
  task: () => Promise<void>;
  onError: (error: unknown) => void;
}) {
  if (input.busy.current) return false;
  input.busy.current = true;
  input.setBusy(input.label);
  try {
    await input.task();
    return true;
  } catch (error) {
    input.onError(error);
    return false;
  } finally {
    input.busy.current = false;
    input.setBusy(null);
  }
}
