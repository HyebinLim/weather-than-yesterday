import { Suspense } from "react";
import { LoginForm } from "./LoginForm";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex min-h-[85dvh] flex-col justify-center">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-gradient-to-b from-blue-400 to-blue-600 text-3xl shadow-lg shadow-blue-500/30">
          ⛅
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Weather than Yesterday</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">어제보다 몇 도? 오늘 뭐 입지?</p>
      </div>
      {/* ?error= 는 요청 시점 값이라 Suspense 안에서 읽는다 (Cache Components) */}
      <Suspense fallback={<LoginForm />}>
        <LoginFormWithError searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function LoginFormWithError({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { error } = await searchParams;
  return <LoginForm initialError={typeof error === "string" ? error : undefined} />;
}
