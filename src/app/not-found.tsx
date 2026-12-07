import { withBase } from "@/lib/base-path";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold">찾는 화면이 없어요</h1>
      <p className="text-sm text-muted-foreground">주소가 바뀌었거나, 없는 화면이에요.</p>
      <a className="btn" href={withBase("/")}>처음 화면으로</a>
    </main>
  );
}
