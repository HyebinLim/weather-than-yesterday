import Link from "next/link";
import { ProfileForm } from "@/components/ProfileForm";

export default function SettingsPage() {
  return (
    <main>
      <header className="mb-5 mt-2 flex items-center gap-3">
        <Link href="/" className="grid size-9 place-items-center rounded-full bg-white dark:bg-slate-900 shadow-sm" aria-label="뒤로">
          ←
        </Link>
        <h1 className="text-xl font-bold">내 설정</h1>
      </header>
      <ProfileForm mode="edit" />
    </main>
  );
}
