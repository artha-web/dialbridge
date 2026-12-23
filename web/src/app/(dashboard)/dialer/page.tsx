"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  BatteryMedium,
  Delete,
  Phone,
  PhoneCall,
  PhoneIncoming,
  PhoneOff,
  Play,
  RefreshCw,
  Smartphone,
  Upload,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { cn, formatDuration } from "@/lib/utils";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface AudioItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  url: string;
  createdAt: string;
}

interface ContactItem {
  id: string;
  name: string;
  phone: string;
  consent: boolean;
  isOptedOut: boolean;
  isDND: boolean;
}

type AudioRoute = "phone_speaker" | "pc_speaker" | "system_default";

const E164_REGEX = /^\+[1-9]\d{7,14}$/;
const KEYPAD = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];

function statusLabel(status: string): string {
  switch (status) {
    case "DIALING":
      return "Dialing";
    case "RINGING":
      return "Ringing";
    case "PLAYING":
      return "Playing audio";
    case "ENDED":
      return "Ended";
    default:
      return status;
  }
}

export default function DialerPage() {
  const { phoneOnline, activeDevice, call, incoming, socket, devices } = useDashboard();

  const [phone, setPhone] = useState("");
  const [audioFiles, setAudioFiles] = useState<AudioItem[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>("");
  const [autoPlay, setAutoPlay] = useState(true);
  const [playDelaySec, setPlayDelaySec] = useState(1);
  const [autoCutSec, setAutoCutSec] = useState(35);
  const [ringTimeoutSec, setRingTimeoutSec] = useState(30);
  const [gapSec, setGapSec] = useState(30);
  const [route, setRoute] = useState<AudioRoute>("phone_speaker");
  const [simSlot, setSimSlot] = useState(1);
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [placing, setPlacing] = useState(false);
  const [incomingBusy, setIncomingBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadAudio = useCallback(async () => {
    try {
      const data = await api<{ files: AudioItem[] }>("/api/audio");
      setAudioFiles(data.files);
      setSelectedAudioId((current) => {
        if (current && data.files.some((f) => f.id === current)) return current;
        return data.files[0]?.id ?? "";
      });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  const loadContacts = useCallback(async () => {
    try {
      const data = await api<{ contacts: ContactItem[] }>("/api/contacts");
      setContacts(data.contacts);
    } catch {
      // Non-fatal: the Call button stays disabled until consent can be checked.
    }
  }, []);

  useEffect(() => {
    void loadAudio();
    void loadContacts();
  }, [loadAudio, loadContacts]);

  useEffect(() => {
    if (activeDevice) {
      setSimSlot(activeDevice.simSlot === 2 ? 2 : 1);
    }
  }, [activeDevice]);

  useEffect(() => {
    if (!socket) return;
    const onContacts = () => void loadContacts();
    socket.on("contacts:update", onContacts);
    return () => {
      socket.off("contacts:update", onContacts);
    };
  }, [socket, loadContacts]);

  useEffect(() => {
    if (!call || call.status === "ENDED") return;
    const started = Date.parse(call.startedAt);
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - started) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [call]);

  const normalizedPhone = phone.replace(/[\s\-()]/g, "");
  const isE164 = E164_REGEX.test(normalizedPhone);
  const contact = useMemo(
    () => contacts.find((c) => c.phone === normalizedPhone) ?? null,
    [contacts, normalizedPhone],
  );
  const consentReason = !isE164
    ? null
    : !contact
      ? "No consent on file. Add this contact with consent first."
      : contact.isOptedOut
        ? "This contact opted out. Calling is blocked."
        : contact.isDND
          ? "This contact is on DND. Calling is blocked."
          : !contact.consent
            ? "Consent is not recorded for this contact."
            : null;
  const canCall = phoneOnline && isE164 && consentReason === null && !placing && call?.status !== "DIALING" && call?.status !== "PLAYING" && call?.status !== "RINGING";
  const selectedAudio = audioFiles.find((f) => f.id === selectedAudioId) ?? null;

  function pressKey(key: string) {
    setPhone((current) => (current.length < 20 ? current + key : current));
  }

  async function onUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const data = await api<{ file: AudioItem }>("/api/audio", { method: "POST", formData: form });
      toast.success(`Uploaded ${data.file.fileName}`);
      await loadAudio();
      setSelectedAudioId(data.file.id);
      setAutoPlay(true);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setUploading(false);
    }
  }

  async function onCall() {
    if (!canCall) return;
    setPlacing(true);
    try {
      await api("/api/dialer/call", {
        method: "POST",
        body: {
          phone: normalizedPhone,
          audioId: autoPlay && selectedAudioId ? selectedAudioId : null,
          autoPlay,
          playDelaySec,
          autoCutSec,
          ringTimeoutSec,
          gapSec,
          simSlot,
          route,
        },
      });
      toast.success("Call started");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPlacing(false);
    }
  }

  async function onHangup() {
    try {
      await api("/api/dialer/hangup", { method: "POST" });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function onIncoming(action: "answer" | "reject") {
    setIncomingBusy(true);
    try {
      await api(`/api/dialer/${action}`, { method: "POST" });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setIncomingBusy(false);
    }
  }

  const callActive = call !== null && call.status !== "ENDED";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Dialer</h1>
        <p className="text-sm text-muted-foreground">
          Place a call from your own SIM to a contact who gave consent. Your phone does the dialing.
        </p>
      </div>

      {/* Line status */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Smartphone className="h-4 w-4" />
            Line Status
          </CardTitle>
        </CardHeader>
        <CardContent>
          {phoneOnline && activeDevice ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-emerald-700">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                <span className="font-semibold">Controlling {activeDevice.model || activeDevice.deviceName}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">Device Name</div>
                  <div className="mt-1 font-medium">{activeDevice.deviceName}</div>
                </div>
                <div className="rounded-md border p-3">
                  <div className="flex items-center gap-1 text-xs text-muted-foreground">
                    <BatteryMedium className="h-3.5 w-3.5" /> Battery
                  </div>
                  <div className="mt-1 font-medium">{activeDevice.battery}%</div>
                </div>
                <div className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">SIM Slot</div>
                  <div className="mt-1 font-medium">SIM {activeDevice.simSlot}</div>
                </div>
                <div className="rounded-md border p-3">
                  <div className="text-xs text-muted-foreground">Dialer Role</div>
                  <div className="mt-1 flex items-center gap-2 font-medium">
                    {activeDevice.dialerRole}
                    <Badge variant={activeDevice.dialerRole === "Default" ? "success" : "warning"}>
                      {activeDevice.dialerRole === "Default" ? "Default" : "Not Default"}
                    </Badge>
                  </div>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Android {activeDevice.androidVersion || "unknown"} - {activeDevice.model}
              </p>
            </div>
          ) : (
            <Alert variant="warning">
              <AlertTitle>No phone connected - Pair Android APK</AlertTitle>
              <AlertDescription className="mt-1 flex flex-wrap items-center gap-3">
                <span>
                  {devices.length > 0
                    ? "Your paired phone is offline. Open DialBridge Agent on the phone and reconnect."
                    : "Install the DialBridge Agent app, pair it with the code from the Android APK page, then keep the bridge connected."}
                </span>
                <Button asChild size="sm" variant="outline">
                  <Link href="/apk">Open Android APK page</Link>
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Incoming call */}
      {incoming ? (
        <Card className="border-violet-300">
          <CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 animate-pulse items-center justify-center rounded-full bg-violet-100 text-violet-700">
                <PhoneIncoming className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xs font-medium uppercase tracking-wide text-violet-700">Incoming Call</div>
                <div className="text-xl font-semibold">{incoming.maskedPhone}</div>
                {incoming.answered ? <div className="text-xs text-emerald-700">Answered</div> : null}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="success" onClick={() => void onIncoming("answer")} disabled={incomingBusy}>
                <PhoneCall className="h-4 w-4" />
                Answer
              </Button>
              <Button variant="destructive" onClick={() => void onIncoming("reject")} disabled={incomingBusy}>
                <PhoneOff className="h-4 w-4" />
                Reject
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Outgoing call */}
      {call ? (
        <Card className={cn(callActive ? "border-emerald-300" : "border-slate-200")}>
          <CardContent className="pt-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Outgoing Call {call.source !== "dialer" ? `(${call.source})` : ""}
                </div>
                <div className="text-xl font-semibold">{call.maskedPhone}</div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Badge variant={call.status === "ENDED" ? "secondary" : "default"}>
                    {statusLabel(call.status)}
                    {call.status === "ENDED" && call.result ? `: ${call.result}` : ""}
                  </Badge>
                  <span className="font-mono text-base">
                    {formatDuration(call.status === "ENDED" ? call.durationSec : elapsed)}
                  </span>
                  {call.audioFileName ? (
                    <span className="text-xs text-muted-foreground">Audio: {call.audioFileName}</span>
                  ) : null}
                </div>
              </div>
              {callActive ? (
                <Button variant="destructive" onClick={() => void onHangup()}>
                  <PhoneOff className="h-4 w-4" />
                  End Call
                </Button>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Dialpad */}
        <Card>
          <CardHeader>
            <CardTitle>Direct SIM Dialpad</CardTitle>
            <CardDescription>Calls go out from your paired phone using SIM {simSlot}.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="dial-number">Phone number</Label>
              <Input
                id="dial-number"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Enter phone number, e.g. +91 98XXX XXXXX"
                inputMode="tel"
                autoComplete="off"
              />
              {normalizedPhone.length > 0 ? (
                consentReason === null && isE164 ? (
                  <p className="text-xs text-emerald-700">
                    Consent verified{contact ? ` for ${contact.name}` : ""}. Ready to call.
                  </p>
                ) : (
                  <p className="text-xs text-amber-700">
                    {isE164 ? consentReason : "Use E.164 format including country code, e.g. +91 98XXX XXXXX"}
                    {isE164 && consentReason ? (
                      <>
                        {" "}
                        <Link href="/contacts" className="font-medium underline">
                          Manage contacts
                        </Link>
                      </>
                    ) : null}
                  </p>
                )
              ) : null}
            </div>

            <div className="grid grid-cols-3 gap-2">
              {KEYPAD.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => pressKey(key)}
                  className="h-12 rounded-lg border bg-slate-50 text-lg font-semibold transition-colors hover:bg-violet-50 active:bg-violet-100"
                >
                  {key}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setPhone((p) => p.slice(0, -1))}>
                <Delete className="h-4 w-4" />
                Backspace
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPhone("")}>
                Clear
              </Button>
              <div className="ml-auto flex gap-2">
                <Button variant="success" size="lg" onClick={() => void onCall()} disabled={!canCall}>
                  <Phone className="h-4 w-4" />
                  {placing ? "Starting..." : "Call"}
                </Button>
                <Button variant="destructive" size="lg" onClick={() => void onHangup()} disabled={!callActive}>
                  <PhoneOff className="h-4 w-4" />
                  Hangup
                </Button>
              </div>
            </div>
            {!phoneOnline ? (
              <p className="text-xs text-muted-foreground">The Call button is disabled while the phone is offline.</p>
            ) : null}
          </CardContent>
        </Card>

        {/* Audio and call settings */}
        <Card>
          <CardHeader>
            <CardTitle>Audio & Call Settings</CardTitle>
            <CardDescription>Upload a voice message (MP3 or WAV, max 10 MB) and control when it plays.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between rounded-md border p-3">
              <div>
                <div className="text-sm font-medium">Auto-play audio</div>
                <div className="text-xs text-muted-foreground">
                  Play the selected audio shortly after the call connects.
                </div>
              </div>
              <Switch checked={autoPlay} onCheckedChange={setAutoPlay} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="audio-select">Audio file</Label>
              <div className="flex gap-2">
                <Select value={selectedAudioId} onValueChange={setSelectedAudioId}>
                  <SelectTrigger id="audio-select">
                    <SelectValue placeholder={audioFiles.length ? "Select audio" : "No audio uploaded yet"} />
                  </SelectTrigger>
                  <SelectContent>
                    {audioFiles.map((file) => (
                      <SelectItem key={file.id} value={file.id}>
                        {file.fileName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mp3,.wav,audio/mpeg,audio/wav"
                  className="hidden"
                  onChange={(e) => void onUpload(e)}
                />
                <Button variant="outline" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                  {uploading ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  Upload
                </Button>
              </div>
              {selectedAudio ? (
                <div className="space-y-1 pt-1">
                  <audio key={selectedAudio.id} controls src={selectedAudio.url} className="w-full" />
                  <p className="text-[11px] text-muted-foreground">
                    Preview uses a signed URL valid for 1 hour. The phone gets a fresh signed URL for each call.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Upload an MP3 or WAV file to select it here.</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="play-delay">Play delay (sec)</Label>
                <Input
                  id="play-delay"
                  type="number"
                  min={0}
                  max={30}
                  value={playDelaySec}
                  onChange={(e) => setPlayDelaySec(Math.min(30, Math.max(0, Number(e.target.value) || 0)))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auto-cut">Auto-cut after (sec)</Label>
                <Input
                  id="auto-cut"
                  type="number"
                  min={5}
                  max={300}
                  value={autoCutSec}
                  onChange={(e) => setAutoCutSec(Math.min(300, Math.max(5, Number(e.target.value) || 35)))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ring-timeout">Ring timeout (sec)</Label>
                <Input
                  id="ring-timeout"
                  type="number"
                  min={10}
                  max={120}
                  value={ringTimeoutSec}
                  onChange={(e) => setRingTimeoutSec(Math.min(120, Math.max(10, Number(e.target.value) || 30)))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gap-calls">Gap between calls (sec)</Label>
                <Input
                  id="gap-calls"
                  type="number"
                  min={30}
                  max={600}
                  value={gapSec}
                  onChange={(e) => setGapSec(Math.max(30, Math.min(600, Number(e.target.value) || 30)))}
                />
              </div>
              <div className="space-y-1.5">
                <Label>SIM slot</Label>
                <Select value={String(simSlot)} onValueChange={(v) => setSimSlot(v === "2" ? 2 : 1)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1">SIM 1</SelectItem>
                    <SelectItem value="2">SIM 2</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Phone audio route</Label>
                <Select value={route} onValueChange={(v) => setRoute(v as AudioRoute)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="phone_speaker">Phone Speaker</SelectItem>
                    <SelectItem value="pc_speaker">PC Speaker</SelectItem>
                    <SelectItem value="system_default">System Default</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Minimum gap is 30 seconds and is enforced on the server. Play delay, auto-cut and ring timeout are sent
              to the phone with each call.
            </p>
            {selectedAudio && autoPlay ? (
              <p className="flex items-center gap-1 text-xs text-violet-700">
                <Play className="h-3 w-3" /> {selectedAudio.fileName} plays after {playDelaySec}s and the call is cut
                after {autoCutSec}s.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
