const STATUS_LABEL: Record<string, string> = {
  접수: "접수",
  수리중: "처리 중",
  완료: "완료",
};

function statusLabel(status: string) {
  return STATUS_LABEL[status] || status;
}

/** 고장 처리 상태가 바뀌면 관리자 모드와 상관없이 남길 한 줄입니다. 체험에서는 남기지 않습니다. */
export function faultStatusLog(input: {
  demo: boolean;
  previous: string;
  next: string;
  note: string;
  checkerName: string;
  userName: string;
  email: string;
}) {
  if (input.demo) return null;
  if (!input.next || input.previous === input.next) return null;
  const name = input.checkerName.trim() || input.userName.trim();
  const email = input.email.trim().toLowerCase();
  const who = [name, email].filter(Boolean).join(" ") || "알 수 없음";
  const line = `${statusLabel(input.previous)} → ${statusLabel(input.next)}`;
  const note = input.note.trim().slice(0, 60);
  return {
    action: "고장 처리 상태 변경",
    who,
    detail: note ? `${line} · ${note}` : line,
  };
}
