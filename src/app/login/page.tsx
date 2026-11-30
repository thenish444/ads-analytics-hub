import LoginForm from '@/components/LoginForm';
import { BRAND } from '@/lib/brand';

export default function Login() {
  return (
    <main className="grid min-h-screen place-items-center px-5">
      <div className="card w-full max-w-sm p-6">
        <p className="flex items-center gap-2.5 font-semibold">
          <span aria-hidden="true" className="grid h-8 w-8 place-items-center rounded-lg bg-ink font-mono text-sm text-white">A</span>
          {BRAND.appName}
        </p>
        <h1 className="mt-5 text-xl font-bold">Sign in</h1>
        <p className="mt-1 text-[15px] text-ink-2">Enter the dashboard password set by whoever hosts this.</p>
        <LoginForm />
      </div>
    </main>
  );
}
