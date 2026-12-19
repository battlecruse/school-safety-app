"use client";

import { useState } from "react";
import { WifiOff } from "lucide-react";
import { isPin } from "@/lib/format";
import { Button, Field, Input } from "./ui";
import { DeveloperCredit, LegalLinks, Logo, ModeNote } from "./bits";
import { useApp } from "./context";

export function LoadingView() {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="text-center">
        <Logo className="mx-auto" />
        <h1 className="mt-4 text-xl font-semibold">학교 시설 안전점검</h1>
        <p className="mt-2 text-sm text-muted-foreground">학교 정보를 불러오고 있어요</p>
      </div>
    </div>
  );
}

export function OfflineView() {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-sm text-center">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-muted">
          <WifiOff className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-xl font-semibold">인터넷이 끊겼어요</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          점검 내용은 학교 관리자의 구글 드라이브에 있어요. 연결한 뒤 다시 시도해 주세요.
        </p>
        <Button className="mt-6" onClick={() => window.location.reload()}>
          다시 시도
        </Button>
      </div>
    </div>
  );
}

export function DriveScopeView() {
  const app = useApp();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <Logo />
      <h1 className="mt-5 text-2xl font-semibold">드라이브 사용 권한이 필요해요</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        다시 로그인할 때 &quot;이 앱에서 사용하는 특정 Google Drive 파일&quot; 항목에 꼭 체크해 주세요.
      </p>
      <Button className="mt-8 w-full" size="lg" onClick={() => void app.login()} disabled={Boolean(app.busy)}>
        다시 권한 주기
      </Button>
      {app.busy ? <p className="mt-3 text-center text-sm font-medium text-primary" role="status">{app.busy}</p> : null}
    </div>
  );
}

export function WelcomeView() {
  const app = useApp();
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 py-8">
      <div className="flex flex-1 flex-col justify-center">
      <Logo />
      <h1 className="mt-5 text-2xl font-semibold">학교 시설 안전점검</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        내 장소를 점검하고, 고장을 사진과 함께 신고합니다. 데이터는 학교 관리자의 구글 드라이브에만 저장되고, 이 앱 서버에는 남지 않습니다.
      </p>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        개인 지메일과 학교 구글 계정 모두 로그인할 수 있습니다. 로그인할 때 계정을 고르면 됩니다.
      </p>
      <div className="mt-8 space-y-3">
        <Button className="w-full" size="lg" onClick={() => void app.login()} disabled={Boolean(app.busy)}>
          구글로 로그인
        </Button>
        {app.busy ? <p className="text-center text-sm font-medium text-primary" role="status">{app.busy}</p> : null}
        <Button className="w-full border border-[var(--ctrl-line)] bg-card text-foreground" size="lg" variant="secondary" onClick={() => void app.enterDemo("gmail")}>
          체험하기
        </Button>
        <p className="py-2 text-center text-sm text-muted-foreground">초대 링크가 있으면 로그인한 뒤 바로 연결됩니다.</p>
      </div>
      {app.error ? (
        <p className="mt-4 rounded-xl bg-[var(--red-bg)] px-3 py-2 text-sm text-[var(--red-tx)]" role="alert">
          {app.error}
        </p>
      ) : null}
      {app.installEvent ? (
        <Button className="mt-6" variant="outline" onClick={() => void app.install()}>
          앱 설치
        </Button>
      ) : (
        <p className="mt-8 text-xs leading-5 text-muted-foreground">
          컴퓨터는 크롬 주소창의 설치 버튼으로, 휴대폰은 홈 화면에 추가하면 앱처럼 열립니다. 아이폰은 Safari 공유에서 홈 화면에 추가를 고르세요.
        </p>
      )}
      <LegalLinks className="mt-6" />
      </div>
      <DeveloperCredit />
    </div>
  );
}

export function ChooseView() {
  const app = useApp();
  return (
    <div className="mx-auto w-full max-w-md px-5 py-8">
      <h1 className="text-xl font-semibold">{app.user?.email || "선생님"} 님</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">이 브라우저에 연결된 학교 데이터가 없습니다.</p>
      {app.user ? (
        <div className="mt-4">
          <ModeNote email={app.user.email} />
        </div>
      ) : null}
      <div className="mt-6 space-y-3">
        {app.found.map((school) => (
          <button
            key={school.connection.spreadsheetId}
            className="w-full rounded-2xl border border-border bg-card px-4 py-3 text-left"
            onClick={() => void app.openFound(school)}
          >
            <span className="block font-semibold">{school.schoolName}</span>
            <span className="text-sm text-muted-foreground">{school.adminEmail}</span>
          </button>
        ))}
        <Button className="w-full" onClick={() => app.go("setup")}>
          우리 학교 데이터 만들기
        </Button>
        <Button className="w-full" variant="secondary" onClick={() => app.go("join")}>
          초대받아 참여
        </Button>
        <Button className="w-full" variant="outline" disabled={Boolean(app.busy)} onClick={() => void app.switchAccount()}>
          다른 계정으로 로그인
        </Button>
        {app.hasInvite ? null : (
          <Button className="w-full" variant="outline" onClick={() => app.go("handover")}>
            관리자 넘겨받기
          </Button>
        )}
        {app.found.length ? (
          <button className="hit44 w-full text-sm text-muted-foreground" type="button" onClick={() => void app.disconnect()}>
            이 브라우저에서 학교 연결 끊기
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function SetupView() {
  const app = useApp();
  const [schoolName, setSchoolName] = useState("");
  const [office, setOffice] = useState("");
  const [realName, setRealName] = useState("");
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const email = app.user?.email || "";
  return (
    <div className="mx-auto w-full max-w-md px-5 py-8">
      <button className="hit44 text-sm text-primary" onClick={() => app.go(app.demo ? "welcome" : "choose")}>
        뒤로
      </button>
      <h1 className="mt-3 text-xl font-semibold">우리 학교 안전점검 만들기</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        이 구글 계정의 드라이브에 학교안전점검_데이터 폴더, 점검 시트, 안전점검사진 폴더를 만들어요. 다른 학교와 섞이지 않아요. 소유자 계정은 나중에 관리자 버튼으로 PIN 없이 관리자 모드에 들어와요.
      </p>
      {email ? (
        <div className="mt-4">
          <ModeNote email={email} />
        </div>
      ) : null}
      <form
        className="mt-6 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!schoolName.trim() || realName.trim().length < 2) {
            return;
          }
          if (!isPin(pin) || pin !== again) return;
          void app.createSchool(schoolName.trim(), pin, office.trim(), realName.trim());
        }}
      >
        <Field label="학교 이름">
          <Input value={schoolName} onChange={(event) => setSchoolName(event.target.value)} placeholder="현덕초등학교" required />
        </Field>
        <Field label="관리자 실명">
          <Input value={realName} maxLength={40} onChange={(event) => setRealName(event.target.value)} placeholder="예: 김민지" required />
        </Field>
        <p className="text-xs leading-5 text-muted-foreground">구글 계정 이름{app.user?.name ? ` (${app.user.name})` : ""}은 쓰지 않습니다. 학교 서류에 쓸 실명을 적어 주세요.</p>
        <Field label="관할 교육지원청">
          <Input value={office} maxLength={60} placeholder="경기도평택교육지원청" aria-label="관할 교육지원청" onChange={(event) => setOffice(event.target.value)} />
        </Field>
        <Field label="관리자 비밀번호 4자리">
          <Input
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
            placeholder="학생과 공유하지 마세요"
            required
          />
        </Field>
        <Field label="한 번 더 입력">
          <Input
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={again}
            onChange={(event) => setAgain(event.target.value.replace(/\D/g, "").slice(0, 4))}
            required
          />
        </Field>
        {pin && again && pin !== again ? <p className="text-sm text-destructive">비밀번호가 서로 다릅니다.</p> : null}
        <p className="text-xs leading-5 text-muted-foreground">이 번호는 관리자 비밀번호예요. 공동관리자 처음 비밀번호는 관리자에게 받으세요.</p>
        <Button className="w-full" type="submit" disabled={Boolean(app.busy) || !schoolName.trim() || realName.trim().length < 2 || !isPin(pin) || pin !== again}>
          드라이브에 만들기
        </Button>
      </form>
    </div>
  );
}

export function JoinView() {
  const app = useApp();
  return (
    <div className="mx-auto w-full max-w-md px-5 py-8">
      <button className="hit44 text-sm text-primary" onClick={() => app.go(app.connection ? "ready" : "choose")}>
        뒤로
      </button>
      <h1 className="mt-3 text-xl font-semibold">초대받아 참여</h1>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
        <li>관리자가 내 구글 계정을 편집자로 초대합니다. 개인 지메일과 학교 계정을 둘 다 쓰면 두 주소를 모두 초대합니다.</li>
        <li>점검 시트를 한 번만 고릅니다. 공유받은 파일은 ‘공유문서함’에서 고를 수 있습니다. 사진 폴더는 고르지 않습니다.</li>
        <li>내가 찍은 사진은 내 드라이브의 안전점검사진 폴더에 저장되고, 관리자 시트에 연결됩니다.</li>
      </ol>
      {app.hasInvite ? <p className="mt-4 text-sm">초대 링크를 확인했습니다. 아래 버튼으로 연결하세요.</p> : null}
      <Button className="mt-6 w-full" disabled={Boolean(app.busy)} onClick={() => void app.connectJoin()}>
        점검 파일 연결
      </Button>
    </div>
  );
}

export function HandoverView() {
  const app = useApp();
  const [pin, setPin] = useState("");
  const [again, setAgain] = useState("");
  const [realName, setRealName] = useState("");
  return (
    <div className="mx-auto w-full max-w-md px-5 py-8">
      <button className="hit44 text-sm text-primary" onClick={() => app.go(app.connection ? "ready" : "choose")}>
        뒤로
      </button>
      <h1 className="mt-3 text-xl font-semibold">관리자 넘겨받기</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        새 관리자 드라이브에 장소와 점검 기록을 복사합니다. 개인 구글 계정과 학교 계정이 달라도 이 방법으로 넘깁니다. 사진도 내 드라이브로 복사돼요. 예전 폴더는 그대로 두세요.
      </p>
      {app.busy?.includes("사진 복사") ? (
        <p className="mt-4 rounded-xl bg-primary/10 px-4 py-3 text-sm font-semibold text-primary" role="status">
          {app.busy}
        </p>
      ) : null}
      {app.copyReport ? <p className="mt-4 text-sm leading-6">{app.copyReport}</p> : null}
      {app.user ? (
        <div className="mt-4">
          <ModeNote email={app.user.email} />
        </div>
      ) : null}
      <form
        className="mt-6 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!isPin(pin) || pin !== again || realName.trim().length < 2) return;
          void app.runHandover(pin, realName.trim());
        }}
      >
        <Field label="새 관리자 실명">
          <Input value={realName} maxLength={40} onChange={(event) => setRealName(event.target.value)} placeholder="예: 김민지" required />
        </Field>
        <p className="text-xs leading-5 text-muted-foreground">구글 계정 이름은 쓰지 않습니다. 학교 서류에 쓸 실명을 적어 주세요.</p>
        <Field label="새 비밀번호 4자리">
          <Input
            inputMode="numeric"
            maxLength={4}
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
            required
          />
        </Field>
        <Field label="한 번 더 입력">
          <Input
            inputMode="numeric"
            maxLength={4}
            value={again}
            onChange={(event) => setAgain(event.target.value.replace(/\D/g, "").slice(0, 4))}
            required
          />
        </Field>
        <Button className="w-full" type="submit" disabled={Boolean(app.busy) || realName.trim().length < 2 || !isPin(pin) || pin !== again}>
          내 드라이브로 복사
        </Button>
        {app.connection ? (
          <Button className="w-full" variant="outline" type="button" disabled={Boolean(app.busy)} onClick={() => void app.recopyPhotos()}>
            사진 다시 복사하기
          </Button>
        ) : null}
      </form>
    </div>
  );
}
