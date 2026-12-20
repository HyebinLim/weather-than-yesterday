import { ProfileForm } from "@/components/ProfileForm";

export default function OnboardingPage() {
  return (
    <main>
      <header className="mb-5 mt-2">
        <p className="text-sm font-medium text-blue-600 dark:text-blue-400">15초면 끝나요</p>
        <h1 className="mt-1 text-2xl font-bold leading-snug">
          딱 4가지만 알려주세요.
          <br />
          나머지는 매일 맞춰갈게요.
        </h1>
      </header>
      <ProfileForm mode="onboarding" />
    </main>
  );
}
