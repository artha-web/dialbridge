"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { formatDateTime } from "@/lib/utils";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface ConsentEntry {
  id: string;
  phone: string;
  action: string;
  source: string;
  createdAt: string;
}

const RULES: { title: string; body: string }[] = [
  {
    title: "Consent first",
    body: "Call or message only contacts who gave you clear consent. The server rejects any number that has no consent, is on DND, or opted out. The UI cannot bypass this.",
  },
  {
    title: "TRAI DND (India)",
    body: "Respect the TRAI DND registry and the Telecom Commercial Communications Customer Preference Regulations. Never call or SMS numbers registered on DND for commercial communication.",
  },
  {
    title: "TCPA (United States)",
    body: "The TCPA requires prior express written consent for automated calls and texts, and requires an easy opt-out. A reply of STOP or UNSUBSCRIBE marks the contact as opted out here automatically.",
  },
  {
    title: "Calling hours",
    body: "Only call consented contacts between 9 AM - 9 PM local time.",
  },
  {
    title: "Daily limits",
    body: "Maximum 200 calls per account per day, 100 numbers per queue, one active call at a time, a gap of at least 30 seconds between calls, and an automatic pause after 5 failures in a row.",
  },
  {
    title: "Use your own SIM",
    body: "DialBridge only works through your own paired Android phone and your own SIM. It is not for cold calling, spam, robocalling or calling unknown numbers.",
  },
];

function actionVariant(action: string): "success" | "destructive" | "secondary" | "warning" {
  if (action.startsWith("CONSENT_GRANTED") || action === "CALL" || action === "SMS") return "success";
  if (action.includes("REVOKED") || action.includes("OPT_OUT") || action.includes("REJECTED") || action === "DND_SET")
    return "destructive";
  if (action === "QUEUED") return "warning";
  return "secondary";
}

export default function CompliancePage() {
  const { socket } = useDashboard();
  const [entries, setEntries] = useState<ConsentEntry[]>([]);

  const load = useCallback(async () => {
    try {
      const data = await api<{ entries: ConsentEntry[] }>("/api/consent?limit=100");
      setEntries(data.entries);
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
    socket.on("logs:update", onUpdate);
    socket.on("contacts:update", onUpdate);
    return () => {
      socket.off("logs:update", onUpdate);
      socket.off("contacts:update", onUpdate);
    };
  }, [socket, load]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Compliance</h1>
        <p className="text-sm text-muted-foreground">
          Rules that are built into the server and the Android app. They cannot be turned off from the UI.
        </p>
      </div>

      <Alert variant="warning">
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>Only call consented contacts between 9 AM - 9 PM local time.</AlertTitle>
        <AlertDescription>
          TRAI DND and TCPA note: use DialBridge only for people who agreed to hear from you. Keep proof of consent,
          honour opt-outs immediately, and follow the telecom laws that apply where you live.
        </AlertDescription>
      </Alert>

      <div className="grid gap-4 md:grid-cols-2">
        {RULES.map((rule) => (
          <Card key={rule.title}>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                {rule.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">{rule.body}</CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Consent Log</CardTitle>
          <CardDescription>
            Every consent change, queue admission, call, SMS and opt-out is recorded. Numbers are masked after 24 hours.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>Number</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                      No consent events yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  entries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap text-xs">{formatDateTime(entry.createdAt)}</TableCell>
                      <TableCell className="font-mono text-xs">{entry.phone}</TableCell>
                      <TableCell>
                        <Badge variant={actionVariant(entry.action)}>{entry.action}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{entry.source}</TableCell>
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
