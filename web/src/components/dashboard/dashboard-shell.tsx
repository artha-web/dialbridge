"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Bot,
  Download,
  History,
  KeyRound,
  ListOrdered,
  LogOut,
  MessageSquare,
  Network,
  Phone,
  PhoneCall,
  Settings,
  ShieldCheck,
  Smartphone,
  Stethoscope,
  Users,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DashboardProvider, useDashboard } from "@/components/dashboard/socket-provider";

interface NavItem {
  href: string;
  label: string;
  icon: typeof Phone;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dialer", label: "Dialer", icon: Phone },
  { href: "/queue", label: "Call Queue", icon: ListOrdered },
  { href: "/ai-agent", label: "AI Voice Agent", icon: Bot },
  { href: "/sms", label: "SMS", icon: MessageSquare },
  { href: "/contacts", label: "Contacts & Consent", icon: Users },
  { href: "/logs", label: "Call Log", icon: History },
  { href: "/api", label: "API & Webhooks", icon: KeyRound },
  { href: "/apk", label: "Android APK", icon: Smartphone },
  { href: "/architecture", label: "Architecture", icon: Network },
  { href: "/compliance", label: "Compliance", icon: ShieldCheck },
  { href: "/admin", label: "Admin", icon: Settings },
];

interface ShellProps {
  user: { id: string; name: string; email: string };
  roomId: string;
  children: ReactNode;
}

export function DashboardShell({ user, roomId, children }: ShellProps) {
  return (
    <DashboardProvider roomId={roomId}>
      <ShellLayout user={user} roomId={roomId}>
        {children}
      </ShellLayout>
    </DashboardProvider>
  );
}

function ShellLayout({ user, roomId, children }: ShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { phoneOnline, connected, activeDevice, socket, devices } = useDashboard();
  const [testerOpen, setTesterOpen] = useState(false);
  const [pingMs, setPingMs] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);
  const [apkAvailable, setApkAvailable] = useState(false);

  // Show the download button only when a real APK file exists on the server.
  useEffect(() => {
    let active = true;
    api<{ available: boolean }>("/api/apk")
      .then((info) => {
        if (active) setApkAvailable(info.available);
      })
      .catch(() => {
        if (active) setApkAvailable(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function runPhoneTest() {
    if (!socket) {
      toast.error("Socket is not connected");
      return;
    }
    setTesting(true);
    setPingMs(null);
    const started = Date.now();
    const timer = setTimeout(() => {
      setTesting(false);
      toast.error("No PONG from the phone within 5 seconds");
    }, 5000);
    socket.once("PONG", () => {
      clearTimeout(timer);
      setPingMs(Date.now() - started);
      setTesting(false);
      toast.success("Phone answered the ping");
    });
    socket.emit("PING");
  }

  async function signOut() {
    try {
      await api("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  const initials = user.name
    .split(" ")
    .map((part) => part.charAt(0).toUpperCase())
    .slice(0, 2)
    .join("") || "U";

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 flex w-60 flex-col bg-slate-900 text-slate-200">
        <div className="flex h-16 items-center gap-2 border-b border-slate-800 px-5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-white">
            <PhoneCall className="h-4 w-4" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white">DialBridge</span>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-violet-600 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white",
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-slate-800 p-4 text-[11px] leading-relaxed text-slate-500">
          Private use only. Call consented contacts, respect DND, and never use this tool for spam.
        </div>
      </aside>

      {/* Main column */}
      <div className="pl-60">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b bg-white px-6">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "h-2.5 w-2.5 rounded-full",
                phoneOnline ? "bg-emerald-500" : "bg-red-500",
              )}
            />
            <span className={cn("text-sm font-semibold", phoneOnline ? "text-emerald-700" : "text-red-700")}>
              {phoneOnline ? "Phone Online" : "Phone Offline"}
            </span>
            {activeDevice && phoneOnline ? (
              <span className="hidden text-xs text-muted-foreground md:inline">
                {activeDevice.deviceName} {activeDevice.model ? `(${activeDevice.model})` : ""}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setTesterOpen(true)}>
              <Stethoscope className="h-4 w-4" />
              Phone Tester
            </Button>
            {apkAvailable ? (
              <Button asChild variant="outline" size="sm">
                <a href="/api/apk/download" download>
                  <Download className="h-4 w-4" />
                  Download APK
                </a>
              </Button>
            ) : null}
            <Button asChild size="sm">
              <Link href="/apk">
                <Smartphone className="h-4 w-4" />
                Pair APK
              </Link>
            </Button>
            <div className="ml-2 flex items-center gap-2 border-l pl-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                {initials}
              </div>
              <div className="hidden leading-tight md:block">
                <div className="text-sm font-medium">{user.name}</div>
                <div className="text-[11px] text-muted-foreground">{user.email}</div>
              </div>
              <Button variant="ghost" size="icon" onClick={signOut} title="Sign out">
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl px-6 py-6">{children}</main>
      </div>

      <Dialog open={testerOpen} onOpenChange={setTesterOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Phone Tester</DialogTitle>
            <DialogDescription>
              Checks the live link between this dashboard and your paired Android phone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span>Dashboard socket</span>
              <Badge variant={connected ? "success" : "destructive"}>{connected ? "Connected" : "Disconnected"}</Badge>
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span>Room ID</span>
              <code className="rounded bg-muted px-2 py-0.5 text-xs">{roomId}</code>
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span>Paired devices</span>
              <span>{devices.length}</span>
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span>Phone link</span>
              <Badge variant={phoneOnline ? "success" : "destructive"}>{phoneOnline ? "Online" : "Offline"}</Badge>
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <span>PING / PONG</span>
              <span>{testing ? "Waiting..." : pingMs !== null ? `${pingMs} ms` : "Not tested"}</span>
            </div>
            {!phoneOnline ? (
              <p className="text-xs text-muted-foreground">
                The phone is offline. Open DialBridge Agent on Android, connect it to this server, then pair it from the
                Android APK page.
              </p>
            ) : null}
            <Button className="w-full" onClick={runPhoneTest} disabled={testing || !phoneOnline}>
              {testing ? "Testing..." : "Send PING to phone"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
