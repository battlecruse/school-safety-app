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
        <p>내 점검 목록에서 ✅ 이상없음 또는 ⚠️ 이상있음을 누릅니다. 문제를 고른 화면 맨 아래에 조치·수정 내용을 적을 수 있고, 비워도 됩니다. 그 내용은 그 달 기록과 함께 저장되고, 나중에 그 기록을 고칠 때 다시 고칠 수 있습니다.</p>
        <p>📖 무엇을 점검하나요?를 누르면 그 장소의 점검 항목이 나옵니다. 첫 화면의 점검 안내에서는 여섯 분야를 검색할 수 있습니다. 출처는 교육시설 안전점검 안내서입니다.</p>
        <p>앱 설치는 선택입니다. 컴퓨터는 크롬 주소창의 설치, 안드로이드는 홈 화면에 추가, 아이폰은 Safari 공유의 홈 화면에 추가입니다. 설치하지 않아도 기능은 같습니다. 홈 아래에서 만든 사람을 볼 수 있습니다.</p>
      </Section>
      <Section title="관리자용">
        <p>데이터를 만든 계정은 🔐에서 PIN 없이 관리자 모드로 들어옵니다. 공동관리자는 처음 비밀번호 1234로 들어온 뒤 본인 PIN으로 바꿉니다.</p>
        <p>학교를 만들 때와 설정에서 학교 이름 옆에 관할 교육지원청을 적을 수 있습니다. 예: 경기도평택교육지원청. 비워도 됩니다.</p>
        <p>장소·담당자에서 장소마다 점검 분야를 고릅니다. 교실, 관리실, 실험실, 건축물, 놀이시설, 체육시설, 통학로, 통학버스, 급식실, 기숙사, 체육관 중 하나이고, 장소 이름에 맞춰 제안합니다.</p>
        <p>통계에서 달을 고르면 그 달의 이상발견, 미점검, 조치·수정 내용이 나옵니다. 월간·연간 PDF는 그 화면에서 그대로 만듭니다. 이 달 결과 보고 만들기의 결과 보고서 PDF와 기안문 초안은 준비 중이라 아직 파일이 나오지 않습니다.</p>
        <p>관리자를 바꿀 때는 넘겨받기로 새 드라이브에 복사합니다. 장소, 기록, 점검 분야, 교육지원청, 조치·수정 내용과 함께 사진, 증빙서류, 보고서 PDF가 복사됩니다. 예전 파일은 그대로 둡니다. 빠뜨린 파일은 설정에서 사진 다시 복사하기를 누릅니다.</p>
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
