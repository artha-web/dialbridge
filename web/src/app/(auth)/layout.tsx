import Link from "next/link";
import { PhoneCall } from "lucide-react";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-violet-600 text-white">
            <PhoneCall className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold text-white">DialBridge</h1>
          <p className="max-w-sm text-sm text-slate-400">
            Connect your own Android phone to your own dashboard. Call only contacts who gave consent.
          </p>
        </div>
        {children}
        <p className="mt-6 text-center text-xs text-slate-500">
          By using DialBridge you agree to follow TRAI DND and local telecom laws.{" "}
          <Link href="/compliance" className="underline">
            Compliance notes
          </Link>
        </p>
      </div>
    </div>
  );
}
