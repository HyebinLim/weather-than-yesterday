import { LoginForm } from "./LoginForm";

export default function LoginPage() {
  return (
    <main className="flex min-h-[85dvh] flex-col justify-center">
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 grid size-16 place-items-center rounded-2xl bg-gradient-to-b from-blue-400 to-blue-600 text-3xl shadow-lg shadow-blue-500/30">
          ⛅
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Weather than Yesterday</h1>
        <p className="mt-1 text-sm text-slate-500">어제보다 몇 도? 오늘 뭐 입지?</p>
      </div>
      <LoginForm />
    </main>
  );
}
