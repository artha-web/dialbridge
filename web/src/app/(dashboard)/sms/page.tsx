"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { MessageSquare, Send } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { formatDateTime, statusColor } from "@/lib/utils";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

interface SmsView {
  id: string;
  maskedPhone: string;
  direction: string;
  body: string;
  status: string;
  createdAt: string;
}

export default function SmsPage() {
  const { socket, phoneOnline } = useDashboard();
  const [messages, setMessages] = useState<SmsView[]>([]);
  const [to, setTo] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ messages: SmsView[] }>("/api/sms");
      setMessages(data.messages);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!socket) return;
    const onUpdate = () => void load();
    socket.on("sms:update", onUpdate);
    return () => {
      socket.off("sms:update", onUpdate);
    };
  }, [socket, load]);

  async function onSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSending(true);
    try {
      await api("/api/sms", { method: "POST", body: { to, message } });
      toast.success("SMS sent through your phone");
      setMessage("");
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSending(false);
    }
  }

  const remaining = 160 - message.length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">SMS</h1>
        <p className="text-sm text-muted-foreground">
          Send an SMS from your own SIM to a consented contact. Replies show up in the inbox below.
        </p>
      </div>

      <Alert variant="info">
        <AlertDescription>
          Only contacts with consent, no DND flag and no opt-out can receive SMS. A reply of STOP or UNSUBSCRIBE marks
          the contact as opted out automatically.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Send className="h-4 w-4" /> Send SMS
          </CardTitle>
          <CardDescription>
            {phoneOnline ? "Your phone is online. The SMS leaves from its SIM." : "Phone is offline. Connect the Android agent to send SMS."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSend} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sms-to">To number</Label>
              <Input
                id="sms-to"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="+91 98XXX XXXXX"
                inputMode="tel"
                required
              />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="sms-body">Message</Label>
                <span className={remaining < 0 ? "text-xs text-red-600" : "text-xs text-muted-foreground"}>
                  {message.length}/160
                </span>
              </div>
              <Textarea
                id="sms-body"
                rows={3}
                maxLength={160}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Your message (max 160 characters)"
                required
              />
            </div>
            <Button type="submit" disabled={sending || !phoneOnline}>
              <Send className="h-4 w-4" />
              {sending ? "Sending..." : "Send via SIM"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4" /> Inbox
          </CardTitle>
          <CardDescription>Numbers are masked for privacy.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Direction</TableHead>
                  <TableHead>From / To</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {messages.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-sm text-muted-foreground">
                      No messages yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  messages.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        {item.direction === "IN" ? (
                          <span className="rounded-full border border-violet-200 bg-violet-50 px-2 py-0.5 text-xs font-semibold text-violet-700">
                            Inbox
                          </span>
                        ) : (
                          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700">
                            Sent
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{item.maskedPhone}</TableCell>
                      <TableCell className="max-w-md whitespace-pre-wrap break-words">{item.body}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDateTime(item.createdAt)}
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${statusColor(item.status)}`}
                        >
                          {item.status}
                        </span>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
