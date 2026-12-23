"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Copy, KeyRound, Send, Trash2, Webhook } from "lucide-react";
import { api, copyToClipboard, errorMessage } from "@/lib/client";
import { formatDateTime } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface KeyView {
  id: string;
  prefix: string;
  lastUsedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

interface WebhookView {
  id: string;
  url: string;
  secret: string;
  isActive: boolean;
  createdAt: string;
}

interface DeliveryView {
  event: string;
  url: string;
  ok: boolean;
  statusCode: number | null;
  attempts: number;
  at: string;
  error: string | null;
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function onCopy() {
    const ok = await copyToClipboard(text);
    if (!ok) {
      toast.error("Could not copy to clipboard");
      return;
    }
    setCopied(true);
    toast.success("Copied");
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <Button type="button" variant="outline" size="sm" onClick={() => void onCopy()}>
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {label}
    </Button>
  );
}

export default function ApiPage() {
  const [origin, setOrigin] = useState("");
  const [keys, setKeys] = useState<KeyView[]>([]);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [webhook, setWebhook] = useState<WebhookView | null>(null);
  const [lastDelivery, setLastDelivery] = useState<DeliveryView | null>(null);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [savingHook, setSavingHook] = useState(false);
  const [testingHook, setTestingHook] = useState(false);
  const [creatingKey, setCreatingKey] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const loadKeys = useCallback(async () => {
    try {
      const data = await api<{ keys: KeyView[] }>("/api/keys");
      setKeys(data.keys);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  const loadWebhook = useCallback(async () => {
    try {
      const data = await api<{ webhook: WebhookView | null; lastDelivery: DeliveryView | null }>("/api/webhook");
      setWebhook(data.webhook);
      setWebhookUrl(data.webhook?.url ?? "");
      setLastDelivery(data.lastDelivery);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    void loadKeys();
    void loadWebhook();
  }, [loadKeys, loadWebhook]);

  async function generateKey() {
    setCreatingKey(true);
    try {
      const data = await api<{ key: string }>("/api/keys", { method: "POST" });
      setNewKey(data.key);
      await loadKeys();
      toast.success("API key created. Copy it now.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setCreatingKey(false);
    }
  }

  async function revokeKey(id: string) {
    try {
      await api(`/api/keys/${id}`, { method: "DELETE" });
      toast.success("API key revoked");
      await loadKeys();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function saveWebhook() {
    setSavingHook(true);
    try {
      const data = await api<{ webhook: WebhookView }>("/api/webhook", {
        method: "PUT",
        body: { url: webhookUrl },
      });
      setWebhook(data.webhook);
      toast.success("Webhook saved");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSavingHook(false);
    }
  }

  async function testWebhook() {
    setTestingHook(true);
    try {
      const data = await api<{ delivery: DeliveryView }>("/api/webhook", { method: "POST" });
      setLastDelivery(data.delivery);
      if (data.delivery.ok) toast.success(`Test delivered (HTTP ${data.delivery.statusCode ?? ""})`);
      else toast.error(`Test failed: ${data.delivery.error ?? "unknown error"}`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setTestingHook(false);
    }
  }

  const base = origin || "https://your-server.example";
  const docs = useMemo(
    () => [
      {
        title: "Queue calls",
        method: "POST",
        path: "/api/v1/calls",
        description:
          "Queue up to 100 consented numbers and start the queue. Numbers without consent, DND or opt-out are rejected and listed in the response.",
        curl: `curl -X POST ${base}/api/v1/calls \\
  -H "Authorization: Bearer <YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{"numbers":["+91 98XXX XXXXX"],"audioUrl":"https://your-server.example/api/audio/stream/<id>?token=<signed>","simSlot":1,"playDelay":1,"autoCutSec":35}'`,
      },
      {
        title: "Send SMS",
        method: "POST",
        path: "/api/v1/sms",
        description: "Send one SMS (max 160 characters) from your paired phone to a consented contact.",
        curl: `curl -X POST ${base}/api/v1/sms \\
  -H "Authorization: Bearer <YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{"number":"+91 98XXX XXXXX","message":"Hello, this is a consented message."}'`,
      },
      {
        title: "Read call logs",
        method: "GET",
        path: "/api/v1/logs",
        description: "Paged call log. Numbers are masked after 24 hours. Query params: limit, page, status, from, to.",
        curl: `curl "${base}/api/v1/logs?limit=50&page=1" \\
  -H "Authorization: Bearer <YOUR_API_KEY>"`,
      },
      {
        title: "Queue / call status",
        method: "POST",
        path: "/api/v1/calls/status",
        description: "Check the queue status, or pass queueId or callId for details.",
        curl: `curl -X POST ${base}/api/v1/calls/status \\
  -H "Authorization: Bearer <YOUR_API_KEY>" \\
  -H "Content-Type: application/json" \\
  -d '{"queueId":"q_xxxxxxxxxxxx"}'`,
      },
    ],
    [base],
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">API &amp; Webhooks</h1>
        <p className="text-sm text-muted-foreground">
          Build your own automations on top of your own phone. Every request is authenticated with your API key.
        </p>
      </div>

      {/* API keys */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" /> Third-party API Key
          </CardTitle>
          <CardDescription>
            Rate limit: 60 req/min per key, 100 numbers max per request, 200 calls per day per account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {newKey ? (
            <Alert variant="success">
              <AlertTitle>Copy this key now - it is shown only once</AlertTitle>
              <AlertDescription>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <code className="break-all rounded bg-white px-2 py-1 text-xs">{newKey}</code>
                  <CopyButton text={newKey} label="Copy key" />
                </div>
                <p className="mt-2 text-xs">
                  Only a SHA-256 hash is stored on the server. If you lose the key, revoke it and generate a new one.
                </p>
              </AlertDescription>
            </Alert>
          ) : keys.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed p-4">
              <span className="text-sm text-muted-foreground">No API key created yet</span>
              <Button onClick={() => void generateKey()} disabled={creatingKey}>
                <KeyRound className="h-4 w-4" />
                {creatingKey ? "Generating..." : "Generate API Key"}
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Prefix</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead>Last used</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {keys.map((key) => (
                      <TableRow key={key.id}>
                        <TableCell className="font-mono text-xs">{key.prefix}...</TableCell>
                        <TableCell className="text-xs">{formatDateTime(key.createdAt)}</TableCell>
                        <TableCell className="text-xs">{key.lastUsedAt ? formatDateTime(key.lastUsedAt) : "Never"}</TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" onClick={() => void revokeKey(key.id)}>
                            <Trash2 className="h-3.5 w-3.5" />
                            Revoke
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Button variant="outline" onClick={() => void generateKey()} disabled={creatingKey || keys.length >= 10}>
                <KeyRound className="h-4 w-4" />
                {creatingKey ? "Generating..." : "Generate another key"}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Send the key as <code>Authorization: Bearer &lt;key&gt;</code> or <code>X-API-KEY: &lt;key&gt;</code>. A key
            only works for your own account. Never share it or put it in client-side code.
          </p>
        </CardContent>
      </Card>

      {/* REST docs */}
      <Card>
        <CardHeader>
          <CardTitle>REST Endpoints</CardTitle>
          <CardDescription>Copyable curl examples. Replace the API key and the placeholder numbers.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {docs.map((doc) => (
            <div key={doc.path} className="rounded-md border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant={doc.method === "GET" ? "secondary" : "default"}>{doc.method}</Badge>
                  <code className="text-sm font-semibold">{doc.path}</code>
                </div>
                <CopyButton text={doc.curl} label="Copy curl" />
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{doc.description}</p>
              <pre className="mt-3 overflow-x-auto rounded-md bg-slate-950 p-3 text-xs leading-relaxed text-slate-100">
                {doc.curl}
              </pre>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Webhook */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Webhook className="h-4 w-4" /> Webhook
          </CardTitle>
          <CardDescription>
            DialBridge POSTs events (call.started, call.ended, queue.paused, queue.completed, sms.sent, sms.received,
            sms.optout) with header <code>X-DialBridge-Signature</code> = HMAC-SHA256 of the raw body using your secret.
            Failed deliveries retry 3 times with backoff.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="webhook-url">Webhook URL</Label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="webhook-url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://your-app.example/webhooks/dialbridge"
                className="min-w-[240px] flex-1"
              />
              <Button onClick={() => void saveWebhook()} disabled={savingHook || !webhookUrl.trim()}>
                {savingHook ? "Saving..." : "Save Webhook"}
              </Button>
              <Button variant="outline" onClick={() => void testWebhook()} disabled={testingHook || !webhook}>
                <Send className="h-4 w-4" />
                {testingHook ? "Sending..." : "Send Test"}
              </Button>
            </div>
          </div>

          {webhook ? (
            <div className="space-y-1.5 rounded-md border p-3">
              <div className="text-xs font-medium text-muted-foreground">Signing secret</div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="break-all rounded bg-muted px-2 py-1 text-xs">{webhook.secret}</code>
                <CopyButton text={webhook.secret} label="Copy secret" />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Verify each request by computing HMAC-SHA256(secret, rawBody) and comparing it to the header value after{" "}
                <code>sha256=</code>.
              </p>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No webhook saved yet.</p>
          )}

          <div className="rounded-md border p-3">
            <div className="text-xs font-medium text-muted-foreground">Last delivery</div>
            {lastDelivery ? (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                <Badge variant={lastDelivery.ok ? "success" : "destructive"}>
                  {lastDelivery.ok ? "Delivered" : "Failed"}
                </Badge>
                <span className="text-xs">
                  {lastDelivery.event} - {lastDelivery.statusCode ? `HTTP ${lastDelivery.statusCode}` : lastDelivery.error ?? "no response"} -
                  attempts {lastDelivery.attempts} - {formatDateTime(lastDelivery.at)}
                </span>
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">Nothing delivered yet. Press Send Test.</p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
