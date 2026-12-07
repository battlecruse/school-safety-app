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

      <Section title="앱으로 설치">
        <p>컴퓨터 크롬에서는 주소창의 설치 버튼을 누릅니다. 안드로이드는 브라우저 메뉴의 홈 화면에 추가, 아이폰은 Safari 공유에서 홈 화면에 추가를 고릅니다.</p>
        <p>앱을 다시 열면 새 버전이 적용됩니다. 인터넷이 없으면 안내 화면만 나옵니다.</p>
      </Section>
      <Section title="이름 확인">
        <p>구글 로그인 뒤 내 이름을 고르고, 연락처 뒤 4자리 또는 관리자가 알려 준 PIN을 넣습니다. 한 번 확인하면 이 기기에서 30일 동안 기억합니다. 같은 기기를 다른 선생님이 쓸 때는 다른 사람으로 접속을 누릅니다.</p>
      </Section>
      <Section title="이상 없음">
        <p>홈이나 내 점검 목록에서 장소 옆 ✅ 이상없음을 누르고, 한 번 더 ✅ 이상 없음을 누릅니다. 남은 곳을 모두 이상 없음으로 기록할 수도 있습니다. 실제로 둘러본 뒤에 눌러 주세요.</p>
      </Section>
      <Section title="고장 신고">
        <p>🚨 고장 신고하기에서 장소를 고르고, 분야와 문제를 고른 뒤 사진을 찍습니다. 학생이 다칠 수 있을 때만 긴급을 켭니다. 신고하기를 누르면 접수됩니다.</p>
        <p>사진은 올리기 전에 긴 쪽이 1280px을 넘지 않도록 줄입니다. 줄이는 동안 사진 줄이는 중이라고만 표시됩니다. 날짜와 장소가 사진 아래에 찍힙니다.</p>
      </Section>
      <Section title="처리 현황">
        <p>아래 🛠️ 처리현황에서 접수된 고장을 봅니다. 조치중으로 바꾸거나, 조치 후 사진을 찍고 완료합니다.</p>
      </Section>
      <Section title="관리자">
        <p>데이터를 만든 계정은 🔐에서 PIN 없이 관리자 모드로 들어옵니다. 8시간 동안 유지되고, 담당자 모드로 돌아올 수 있습니다. 공동관리자는 처음 비밀번호 1234로 들어온 뒤 본인 PIN으로 바꿉니다.</p>
        <p>장소·담당자에서 장소를 추가하고 공동관리자를 지정합니다. 설정에서 학교 이름, 안전점검의 날, 사진 화질을 바꿉니다. 선생님은 점검 시트만 한 번 고릅니다. 사진은 각자 드라이브의 안전점검사진 폴더에 저장됩니다.</p>
        <p>관리자를 바꿀 때는 데이터를 새 관리자 드라이브로 복사합니다. 사진도 내 드라이브로 복사돼요. 예전 폴더는 그대로 두세요. 법정점검 증빙과 저장한 보고서 PDF도 같은 데이터 폴더의 증빙서류, 안전점검보고서PDF_그록으로 복사됩니다. 빠뜨린 파일은 설정에서 사진 다시 복사하기를 누릅니다. 개인 계정과 학교 계정 사이도 같습니다.</p>
        <p>통계에서 달을 고르고 이 달 결과 보고 만들기를 누르면, 조치 내용과 전후 사진이 들어간 결과 PDF와 공문 초안이 한 화면에 나옵니다. 본문을 복사해 에듀파인 기안에 붙여 넣은 뒤, PDF를 붙임으로 첨부합니다. 한글(.hwpx)과 Word(.docx)로도 받을 수 있습니다. 드라이브에 저장하면 앱이 만든 안전점검보고서PDF_그록 폴더에만 올라갑니다.</p>
        <p>같은 화면에서 월간 보고서와 학년도 전체 보고서를 PDF로 만듭니다. 이 기기에 받거나, 데이터 폴더 안의 안전점검보고서PDF_그록에 저장합니다. 법정점검의 증빙은 PDF나 사진을 고르면 증빙서류/항목 폴더에 올라가고, 최근 실시일과 다음 예정일이 바뀝니다.</p>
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
