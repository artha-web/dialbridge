"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  FileUp,
  ListOrdered,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  Trash2,
  Upload,
} from "lucide-react";
import type { QueueSnapshot } from "@/lib/queue-engine";
import { api, errorMessage } from "@/lib/client";
import { formatDuration, statusColor } from "@/lib/utils";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

interface AudioItem {
  id: string;
  fileName: string;
  url: string;
  sizeBytes: number;
}

interface RejectedItem {
  maskedPhone: string;
  reason: string;
}

interface AddResult {
  added: number;
  duplicates: number;
  rejected: RejectedItem[];
  pending: number;
}

const TERMINAL = ["COMPLETED", "FAILED", "NO_ANSWER", "BUSY", "REJECTED"];
const ACTIVE = ["DIALING", "PLAYING"];

function statusLabel(status: string): string {
  switch (status) {
    case "PENDING":
      return "Pending";
    case "DIALING":
      return "Dialing";
    case "PLAYING":
      return "Playing";
    case "COMPLETED":
      return "Completed";
    case "FAILED":
      return "Failed";
    case "NO_ANSWER":
      return "No Answer";
    case "BUSY":
      return "Busy";
    case "REJECTED":
      return "Rejected";
    default:
      return status;
  }
}

export default function QueuePage() {
  const { queue: liveQueue, phoneOnline, socket } = useDashboard();
  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(null);
  const [audioFiles, setAudioFiles] = useState<AudioItem[]>([]);
  const [numbersInput, setNumbersInput] = useState("");
  const [rejected, setRejected] = useState<RejectedItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [starting, setStarting] = useState(false);

  // Step 2 settings
  const [audioId, setAudioId] = useState("");
  const [simSlot, setSimSlot] = useState(1);
  const [playDelaySec, setPlayDelaySec] = useState(1);
  const [autoCutSec, setAutoCutSec] = useState(35);
  const [ringTimeoutSec, setRingTimeoutSec] = useState(30);
  const [gapSec, setGapSec] = useState(30);

  const importRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  const loadSnapshot = useCallback(async () => {
    try {
      setSnapshot(await api<QueueSnapshot>("/api/queue"));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  const loadAudio = useCallback(async () => {
    try {
      const data = await api<{ files: AudioItem[] }>("/api/audio");
      setAudioFiles(data.files);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
    void loadAudio();
  }, [loadSnapshot, loadAudio]);

  useEffect(() => {
    if (liveQueue) setSnapshot(liveQueue);
  }, [liveQueue]);

  const status = snapshot?.status ?? "idle";
  const isRunning = status === "running";
  const isPaused = status === "paused";
  const summary = snapshot?.summary ?? { total: 0, pending: 0, completed: 0, failed: 0, rejected: 0 };
  const items = snapshot?.items ?? [];
  const engineRejected = useMemo(() => items.filter((i) => i.status === "REJECTED"), [items]);
  const selectedAudio = audioFiles.find((f) => f.id === audioId) ?? null;

  async function onAdd() {
    if (!numbersInput.trim()) {
      toast.error("Enter at least one phone number");
      return;
    }
    setAdding(true);
    try {
      const result = await api<AddResult>("/api/queue/items", {
        method: "POST",
        body: { numbers: [numbersInput] },
      });
      setRejected(result.rejected);
      if (result.added > 0) setNumbersInput("");
      toast.success(
        `Added ${result.added} number(s)` +
          (result.duplicates ? `, removed ${result.duplicates} duplicate(s)` : "") +
          (result.rejected.length ? `, rejected ${result.rejected.length}` : ""),
      );
      await loadSnapshot();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setAdding(false);
    }
  }

  async function onImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const found = text.match(/\+?\d[\d\s\-()]{7,18}\d/g) ?? [];
      const cleaned = found.map((t) => t.trim()).filter(Boolean);
      if (cleaned.length === 0) {
        toast.error("No phone numbers found in the file");
        return;
      }
      setNumbersInput((current) => (current.trim() ? `${current.trim()}\n${cleaned.join("\n")}` : cleaned.join("\n")));
      toast.success(`Imported ${cleaned.length} number(s) into the text box. Review and press Add to Queue.`);
    } catch {
      toast.error("Could not read the file");
    }
  }

  async function onUploadAudio(event: React.ChangeEvent<HTMLInputElement>) {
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
      setAudioId(data.file.id);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setUploading(false);
    }
  }

  async function runAction(action: "pause" | "resume" | "stop" | "clear") {
    setBusyAction(action);
    try {
      if (action === "pause") {
        const data = await api<QueueSnapshot>("/api/queue/pause", { method: "POST" });
        setSnapshot(data);
        toast.success("Queue paused");
      } else if (action === "resume") {
        const data = await api<QueueSnapshot>("/api/queue/resume", { method: "POST" });
        setSnapshot(data);
        toast.success("Queue resumed");
      } else if (action === "stop") {
        const data = await api<QueueSnapshot>("/api/queue/stop", { method: "POST" });
        setSnapshot(data);
        toast.success("Queue stopped");
      } else {
        const data = await api<{ removed: number; snapshot: QueueSnapshot }>("/api/queue/clear", { method: "POST" });
        setSnapshot(data.snapshot);
        toast.success(`Cleared ${data.removed} finished item(s)`);
      }
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function onRetry(id: string) {
    setBusyAction(`retry:${id}`);
    try {
      await api(`/api/queue/items/${id}`, { method: "POST" });
      toast.success("Item set back to Pending");
      await loadSnapshot();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function onRemove(id: string) {
    setBusyAction(`remove:${id}`);
    try {
      await api(`/api/queue/items/${id}`, { method: "DELETE" });
      await loadSnapshot();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusyAction(null);
    }
  }

  async function onStart() {
    if (!consentChecked) return;
    setStarting(true);
    try {
      const data = await api<QueueSnapshot>("/api/queue/start", {
        method: "POST",
        body: {
          consentConfirmed: true,
          audioId: audioId || null,
          simSlot,
          playDelaySec,
          autoCutSec,
          ringTimeoutSec,
          gapSec,
        },
      });
      setSnapshot(data);
      setStartOpen(false);
      setConsentChecked(false);
      toast.success("Queue started. Calls run one at a time.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setStarting(false);
    }
  }

  function openStartDialog() {
    if (summary.pending === 0) {
      toast.error("Queue is empty. Add consented numbers first.");
      return;
    }
    if (!phoneOnline) {
      toast.error("Phone is offline. Connect the Android agent first.");
      return;
    }
    setConsentChecked(false);
    setStartOpen(true);
  }

  const statusVariant =
    isRunning ? "success" : isPaused ? "warning" : "secondary";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Bulk Call Queue &amp; Keypad IVR</h1>
        <p className="text-sm text-muted-foreground">
          Broadcast voice messages to consented contacts and log results.
        </p>
      </div>

      {snapshot?.error ? (
        <Alert variant="destructive">
          <AlertTitle>Queue paused</AlertTitle>
          <AlertDescription>{snapshot.error}</AlertDescription>
        </Alert>
      ) : null}

      {/* Step 1 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-600 text-xs font-bold text-white">
              1
            </span>
            Add Phone Numbers
          </CardTitle>
          <CardDescription>
            One number per line, or comma separated. Only contacts with recorded consent, no DND flag and no opt-out
            are accepted.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            rows={5}
            value={numbersInput}
            onChange={(e) => setNumbersInput(e.target.value)}
            placeholder={"+91 98XXX XXXXX\n+91 98XXX XXXXX"}
            className="font-mono text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void onAdd()} disabled={adding}>
              <Plus className="h-4 w-4" />
              {adding ? "Adding..." : "Add to Queue"}
            </Button>
            <input
              ref={importRef}
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              className="hidden"
              onChange={(e) => void onImport(e)}
            />
            <Button variant="outline" onClick={() => importRef.current?.click()}>
              <FileUp className="h-4 w-4" />
              Import CSV/TXT
            </Button>
          </div>

          {rejected.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Rejected: No Consent / DND / Invalid ({rejected.length})</AlertTitle>
              <AlertDescription>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                  {rejected.map((item, index) => (
                    <li key={`${item.maskedPhone}-${index}`} className="flex flex-wrap gap-2 text-xs">
                      <span className="font-mono">{item.maskedPhone}</span>
                      <span>- {item.reason}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="mt-2 text-xs underline"
                  onClick={() => setRejected([])}
                >
                  Clear rejected list
                </button>
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {/* Step 2 */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-600 text-xs font-bold text-white">
              2
            </span>
            Sound &amp; Out-call Settings
          </CardTitle>
          <CardDescription>Choose the voice message and the timing for every call in the queue.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Audio file</Label>
            <div className="flex flex-wrap gap-2">
              <Select
                value={audioId || "none"}
                onValueChange={(v) => setAudioId(v === "none" ? "" : v)}
              >
                <SelectTrigger className="w-full sm:w-80">
                  <SelectValue placeholder="Select audio" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No audio (silent call)</SelectItem>
                  {audioFiles.map((file) => (
                    <SelectItem key={file.id} value={file.id}>
                      {file.fileName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <input
                ref={uploadRef}
                type="file"
                accept=".mp3,.wav,audio/mpeg,audio/wav"
                className="hidden"
                onChange={(e) => void onUploadAudio(e)}
              />
              <Button variant="outline" onClick={() => uploadRef.current?.click()} disabled={uploading}>
                <Upload className="h-4 w-4" />
                {uploading ? "Uploading..." : "Upload new"}
              </Button>
            </div>
            {selectedAudio ? (
              <audio key={selectedAudio.id} controls src={selectedAudio.url} className="w-full max-w-xl" />
            ) : (
              <p className="text-xs text-muted-foreground">
                Upload an MP3 or WAV file (max 10 MB) or select an existing file.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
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
              <Label htmlFor="q-play-delay">Play delay (sec)</Label>
              <Input
                id="q-play-delay"
                type="number"
                min={0}
                max={30}
                value={playDelaySec}
                onChange={(e) => setPlayDelaySec(Math.min(30, Math.max(0, Number(e.target.value) || 0)))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-auto-cut">Auto-cut after (sec)</Label>
              <Input
                id="q-auto-cut"
                type="number"
                min={5}
                max={300}
                value={autoCutSec}
                onChange={(e) => setAutoCutSec(Math.min(300, Math.max(5, Number(e.target.value) || 35)))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-ring">Ring timeout (sec)</Label>
              <Input
                id="q-ring"
                type="number"
                min={10}
                max={120}
                value={ringTimeoutSec}
                onChange={(e) => setRingTimeoutSec(Math.min(120, Math.max(10, Number(e.target.value) || 30)))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="q-gap">Gap between calls (sec)</Label>
              <Input
                id="q-gap"
                type="number"
                min={30}
                max={600}
                value={gapSec}
                onChange={(e) => setGapSec(Math.max(30, Math.min(600, Number(e.target.value) || 30)))}
              />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            The server enforces a minimum gap of 30 seconds, one active call at a time, 100 numbers per queue and 200
            calls per day.
          </p>
        </CardContent>
      </Card>

      {/* Step 3 */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-violet-600 text-xs font-bold text-white">
                  3
                </span>
                <ListOrdered className="h-4 w-4" />
                Queue
              </CardTitle>
              <CardDescription className="mt-1">
                {summary.pending} Pending, {summary.completed} Completed, {summary.failed} Failed
                {summary.rejected > 0 ? `, ${summary.rejected} Rejected` : ""}
                {snapshot ? ` - ${snapshot.callsToday}/${snapshot.dailyLimit} calls used today` : ""}
              </CardDescription>
            </div>
            <Badge variant={statusVariant}>{status.toUpperCase()}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button variant="success" onClick={openStartDialog} disabled={isRunning || summary.pending === 0}>
              <Play className="h-4 w-4" />
              Start Queue
            </Button>
            <Button
              variant="outline"
              onClick={() => void runAction("pause")}
              disabled={!isRunning || busyAction !== null}
            >
              <Pause className="h-4 w-4" />
              Pause
            </Button>
            {isPaused ? (
              <Button onClick={() => void runAction("resume")} disabled={busyAction !== null}>
                <Play className="h-4 w-4" />
                Resume
              </Button>
            ) : null}
            <Button
              variant="destructive"
              onClick={() => void runAction("stop")}
              disabled={(status === "idle" && !isRunning) || busyAction !== null}
            >
              <Square className="h-4 w-4" />
              Stop
            </Button>
            <Button variant="outline" onClick={() => void runAction("clear")} disabled={busyAction !== null}>
              <CheckCircle2 className="h-4 w-4" />
              Clear Completed
            </Button>
          </div>

          {engineRejected.length > 0 ? (
            <Alert variant="destructive">
              <AlertTitle>Rejected: No Consent / DND</AlertTitle>
              <AlertDescription>
                <ul className="mt-1 space-y-1 text-xs">
                  {engineRejected.map((item) => (
                    <li key={item.id}>
                      <span className="font-mono">{item.maskedPhone}</span> - {item.error ?? "Rejected"}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">#</TableHead>
                  <TableHead>Number (masked)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                      No numbers in the queue yet. Add consented numbers in Step 1.
                    </TableCell>
                  </TableRow>
                ) : (
                  items.map((item, index) => {
                    const isActive = ACTIVE.includes(item.status);
                    const canRetry = TERMINAL.includes(item.status) && item.status !== "REJECTED";
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="text-muted-foreground">{index + 1}</TableCell>
                        <TableCell className="font-mono text-xs sm:text-sm">{item.maskedPhone}</TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${statusColor(item.status)}`}
                            title={item.error ?? undefined}
                          >
                            {statusLabel(item.status)}
                          </span>
                          {item.error && item.status !== "COMPLETED" ? (
                            <div className="mt-1 text-[11px] text-muted-foreground">{item.error}</div>
                          ) : null}
                        </TableCell>
                        <TableCell>{item.durationSec > 0 ? formatDuration(item.durationSec) : "-"}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {canRetry ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => void onRetry(item.id)}
                                disabled={busyAction !== null}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Retry
                              </Button>
                            ) : null}
                            {!isActive ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void onRemove(item.id)}
                                disabled={busyAction !== null}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Start confirmation */}
      <Dialog open={startOpen} onOpenChange={setStartOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start call queue?</DialogTitle>
            <DialogDescription>
              {summary.pending} number(s) will be dialed one at a time, with at least {Math.max(30, gapSec)} seconds
              between calls. The queue pauses automatically after 5 failures in a row.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm">
              <Checkbox
                checked={consentChecked}
                onCheckedChange={(checked) => setConsentChecked(checked === true)}
                className="mt-0.5"
              />
              <span>I confirm all numbers in this queue have given consent and are not on DND.</span>
            </label>
            <p className="text-xs text-muted-foreground">
              Only call between 9 AM and 9 PM local time. Every call is logged in the call log and consent log.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setStartOpen(false)}>
              Cancel
            </Button>
            <Button variant="success" onClick={() => void onStart()} disabled={!consentChecked || starting}>
              <Play className="h-4 w-4" />
              {starting ? "Starting..." : "Start Queue"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
