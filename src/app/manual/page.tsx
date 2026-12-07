import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { withBase } from "@/lib/base-path";

export const metadata: Metadata = {
  title: "사용 설명서 · 학교 시설 안전점검",
  robots: { index: false, follow: false },
};

export default function ManualPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" className="text-sm font-semibold text-primary">
        앱으로 돌아가기
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">학교 시설 안전점검 사용 설명서</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        휴대폰으로 내 장소를 점검하고, 고장을 신고하는 방법입니다. 기록은 학교 관리자의 구글 드라이브에만 저장됩니다.
      </p>

      <Section title="담당자용">
        <p>QR을 찍고 이름을 고른 뒤, 연락처 뒤 4자리 또는 관리자가 알려 준 PIN을 넣습니다. 한 번 확인하면 이 기기에서 30일 동안 기억합니다.</p>
        <p>장소를 고른 뒤 점검 시작을 누릅니다. 항목마다 ◯ △ ✕를 고르고, 판정 도움말에서 안내 사진을 봅니다. △나 ✕에는 사진과 한 줄 메모를 남깁니다. ✕는 처리 현황에 고장으로 올라갑니다. 다 고르기 전에는 임시 저장을 하고, 제출한 뒤에도 그 달 안에서는 다시 고칠 수 있습니다.</p>
        <p>맨 아래 조치·수정 내용은 선택입니다. 첫 화면의 점검 안내에서는 여섯 분야를 검색할 수 있습니다.</p>
        <p>앱 설치는 선택입니다. 컴퓨터는 크롬 주소창의 설치, 안드로이드는 홈 화면에 추가, 아이폰은 Safari 공유의 홈 화면에 추가입니다. 설치하지 않아도 기능은 같습니다. 홈 아래에서 만든 사람을 볼 수 있습니다.</p>
      </Section>
      <Section title="관리자용">
        <p>데이터를 만든 계정은 🔐에서 PIN 없이 관리자 모드로 들어옵니다. 공동관리자는 처음 비밀번호 1234로 들어온 뒤 본인 PIN으로 바꿉니다.</p>
        <p>학교를 만들 때와 설정에서 학교 이름 옆에 관할 교육지원청을 적을 수 있습니다. 예: 경기도평택교육지원청. 비워도 됩니다.</p>
        <p>장소·담당자에서 장소마다 점검 분야를 고릅니다. 해당 없는 항목만 끌 수 있고, 끄지 않으면 그 분야 항목을 모두 점검합니다.</p>
        <p>통계에서 달을 고르면 체크리스트 한눈에 장소별 ◯ △ ✕와 미제출이 나옵니다. 칸을 누르면 메모와 사진을 봅니다. 월간·연간 PDF는 그 화면에서 그대로 만듭니다. 결과 보고서 PDF와 기안문 초안은 준비 중이라 아직 파일이 나오지 않습니다.</p>
        <p>관리자를 바꿀 때는 넘겨받기로 새 드라이브에 복사합니다. 체크리스트와 항목 사진도 함께 복사되고, 예전 파일은 그대로 둡니다.</p>
        <p>설정의 앱 정보에서 만든 사람과 버전을 봅니다. 이 앱은 알림 메일을 보내지 않습니다. 미점검 안내는 통계에서 문구를 복사합니다.</p>
      </Section>
      <Section title="잘 안될 때">
        <p>로그인이 거절되면 학교 구글 관리자가 이 앱을 허용했는지 확인합니다. 파일 선택이 안 되면 관리자가 그 이메일로 편집자 초대를 보냈는지 확인합니다.</p>
        <p>화면만 먼저 보려면 첫 화면의 체험하기를 누릅니다. 체험 기록은 구글 드라이브에 올라가지 않습니다.</p>
      </Section>
      <p className="mt-10 text-sm">
        <a className="text-primary" href={withBase("/privacy.html")}>
          개인정보처리방침
        </a>
        <span className="mx-2 text-muted-foreground">·</span>
        <a className="text-primary" href={withBase("/terms.html")}>
          이용약관
        </a>
      </p>
    </main>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8 space-y-2 text-sm leading-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}
