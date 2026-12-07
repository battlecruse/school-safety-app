import type { Metadata } from "next";
import Link from "next/link";
import { MANUAL, type ManualBook } from "@/lib/manual-copy";
import { withBase } from "@/lib/base-path";

export const metadata: Metadata = {
  title: "사용 설명서 · 학교 시설 안전점검",
  robots: { index: false, follow: false },
};

const books: ManualBook[] = [MANUAL.staff, MANUAL.admin];

export default function ManualPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" className="text-sm font-semibold text-primary">
        앱으로 돌아가기
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">학교 시설 안전점검 사용 설명서</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">
        기록은 학교 관리자의 구글 드라이브에만 저장됩니다.
      </p>
      {books.map((book) => (
        <ManualBookView key={book.t} book={book} />
      ))}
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

function ManualBookView({ book }: { book: ManualBook }) {
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">{book.t}</h2>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{book.i}</p>
      <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm leading-6">
        {book.s.map(([title, body]) => (
          <li key={title}>
            <span className="font-semibold">{title}</span>
            <span className="mt-1 block text-muted-foreground">{body}</span>
          </li>
        ))}
      </ol>
      {book.x.length ? (
        <div className="mt-4 space-y-3">
          {book.x.map(([title, body]) => (
            <div key={title} className="rounded-xl bg-muted px-3 py-2 text-sm leading-6">
              <p className="font-semibold">{title}</p>
              <p className="mt-1 text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      ) : null}
      <h3 className="mt-6 text-base font-semibold">자주 묻는 질문</h3>
      <div className="mt-2 divide-y divide-border text-sm leading-6">
        {book.f.map(([question, answer]) => (
          <details key={question} className="py-2">
            <summary className="cursor-pointer font-semibold">{question}</summary>
            <p className="mt-1 text-muted-foreground">{answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
