"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  Server,
  Smartphone,
  Terminal,
} from "lucide-react";
import { api, copyToClipboard, errorMessage } from "@/lib/client";
import { formatBytes, formatDateTime } from "@/lib/utils";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface RoomInfo {
  roomId: string;
  pairingCode: string;
  pairingExpiresAt: string;
}

interface ApkInfo {
  available: boolean;
  fileName: string;
  sizeBytes?: number;
  builtAt?: string;
  downloadUrl?: string;
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => {
        const ok = await copyToClipboard(text);
        if (!ok) {
          toast.error("Could not copy");
          return;
        }
        setCopied(true);
        toast.success("Copied");
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {label ?? "Copy"}
    </Button>
  );
}

export default function ApkPage() {
  const { phoneOnline, activeDevice } = useDashboard();
  const [serverUrl, setServerUrl] = useState("");
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [remainingSec, setRemainingSec] = useState(0);
  const [apk, setApk] = useState<ApkInfo | null>(null);
  const [dialogOpen, setDialogOpen] = useState(true);
  const [rotating, setRotating] = useState(false);
  const rotatingRef = useRef(false);

  useEffect(() => {
    setServerUrl(window.location.origin);
  }, []);

  const loadRoom = useCallback(async () => {
    try {
      const data = await api<RoomInfo>("/api/room");
      setRoom(data);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  const rotateCode = useCallback(async () => {
    if (rotatingRef.current) return;
    rotatingRef.current = true;
    setRotating(true);
    try {
      const data = await api<RoomInfo>("/api/room", { method: "POST" });
      setRoom(data);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      rotatingRef.current = false;
      setRotating(false);
    }
  }, []);

  const loadApk = useCallback(async () => {
    try {
      setApk(await api<ApkInfo>("/api/apk"));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    void loadRoom();
    void loadApk();
  }, [loadRoom, loadApk]);

  // The pairing code is single use. When the phone connects, fetch the freshly rotated code.
  useEffect(() => {
    if (phoneOnline) void loadRoom();
  }, [phoneOnline, loadRoom]);

  // Countdown for the 5 minute pairing window.
  useEffect(() => {
    if (!room) return;
    const expiresAt = Date.parse(room.pairingExpiresAt);
    const tick = () => {
      const left = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setRemainingSec(left);
      if (left === 0) void rotateCode();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [room, rotateCode]);

  const minutes = Math.floor(remainingSec / 60);
  const seconds = remainingSec % 60;
  const countdown = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const curlCommand = room
    ? `curl -X POST ${serverUrl}/api/v1/devices/pair -H 'Content-Type: application/json' -d '{"roomId":"${room.roomId}","pairingCode":"${room.pairingCode}"}'`
    : "";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Android APK</h1>
          <p className="text-sm text-muted-foreground">
            Install DialBridge Agent on your own Android phone and pair it with this dashboard.
          </p>
        </div>
        <Button onClick={() => setDialogOpen(true)}>
          <Smartphone className="h-4 w-4" />
          Pair Android APK
        </Button>
      </div>

      <Alert variant={phoneOnline ? "success" : "info"}>
        <AlertTitle className="flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${phoneOnline ? "bg-emerald-500" : "bg-slate-400"}`} />
          {phoneOnline ? "Phone connected" : "No phone connected"}
        </AlertTitle>
        <AlertDescription>
          {phoneOnline && activeDevice
            ? `${activeDevice.deviceName} (${activeDevice.model || "Android"}) is online on SIM ${activeDevice.simSlot} with ${activeDevice.battery}% battery. Dialer role: ${activeDevice.dialerRole}.`
            : "Open DialBridge Agent on the phone, enter the three values from the pairing dialog and tap Pair & Connect."}
        </AlertDescription>
      </Alert>

      {/* Download APK */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Download className="h-4 w-4" /> Download APK
          </CardTitle>
          <CardDescription>The debug APK is built from the /android-agent folder in this repository.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {apk?.available ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4">
              <div className="text-sm">
                <div className="font-medium">{apk.fileName}</div>
                <div className="text-xs text-muted-foreground">
                  {apk.sizeBytes ? formatBytes(apk.sizeBytes) : ""}
                  {apk.builtAt ? ` - built ${formatDateTime(apk.builtAt)}` : ""}
                </div>
              </div>
              <Button asChild variant="success">
                <a href="/api/apk/download" download>
                  <Download className="h-4 w-4" />
                  Download APK
                </a>
              </Button>
            </div>
          ) : (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>No APK built yet - Run npm run build:apk</AlertTitle>
              <AlertDescription>
                <p className="mt-1">
                  Build the APK on a machine with Java 17 and the Android SDK installed. The file then appears here
                  automatically.
                </p>
                <pre className="mt-3 overflow-x-auto rounded-md bg-slate-950 p-3 text-xs text-slate-100">
{`npm install
npm run build:apk
# Output: android-agent/android/app/build/outputs/apk/debug/app-debug.apk
# The build:apk script copies it to web/public/downloads/dialbridge-agent.apk`}
                </pre>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Pairing dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>Pair Android APK</DialogTitle>
            <DialogDescription>
              Enter these three values in the DialBridge Agent app on your phone.
            </DialogDescription>
          </DialogHeader>

          <div className="min-w-0 space-y-4">
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Server className="h-3.5 w-3.5" /> Server URL
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-3 py-2 text-sm">{serverUrl}</code>
                <CopyButton text={serverUrl} />
              </div>
              <p className="text-[11px] text-muted-foreground">
                The phone must be able to reach this URL. On a local network, use your computer&apos;s LAN address.
              </p>
            </div>

            <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <Smartphone className="h-3.5 w-3.5" /> Room ID (8 characters)
                </div>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 font-mono text-sm tracking-widest sm:text-base">
                    {room?.roomId ?? "........"}
                  </code>
                  {room ? <CopyButton text={room.roomId} /> : null}
                </div>
              </div>
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <KeyRound className="h-3.5 w-3.5" /> Pairing Code (6 digits)
                </div>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 font-mono text-sm tracking-widest sm:text-base">
                    {room?.pairingCode ?? "------"}
                  </code>
                  {room ? <CopyButton text={room.pairingCode} /> : null}
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className={remainingSec > 0 ? "text-emerald-700" : "text-red-600"}>
                    {remainingSec > 0 ? `Expires in ${countdown}` : "Expired - generating a new code..."}
                  </span>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 font-medium text-primary underline disabled:opacity-50"
                    onClick={() => void rotateCode()}
                    disabled={rotating}
                  >
                    <RefreshCw className={rotating ? "h-3 w-3 animate-spin" : "h-3 w-3"} />
                    New code
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <Terminal className="h-3.5 w-3.5" /> Copy curl test command
                </span>
                {curlCommand ? <CopyButton text={curlCommand} label="Copy curl" /> : null}
              </div>
              <pre className="overflow-x-auto rounded-md bg-slate-950 p-3 text-xs leading-relaxed text-slate-100">
                {curlCommand || "Loading pairing details..."}
              </pre>
              <p className="text-[11px] text-muted-foreground">
                The code is single use and expires after 5 minutes. A new code appears after every successful pairing.
              </p>
            </div>

            <div className="rounded-md border p-4">
              <div className="mb-2 text-sm font-semibold">Steps</div>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
                <li>Install DialBridge Agent on Android.</li>
                <li>Enter these 3 values.</li>
                <li>Tap Pair &amp; Connect.</li>
                <li>Set as Default Phone App.</li>
              </ol>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
