import { ArrowLeftRight, Bot, Globe, Network, Server, ShieldCheck, Smartphone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const EVENTS: { name: string; direction: string; description: string }[] = [
  {
    name: "DIAL",
    direction: "Server -> Phone",
    description:
      "Starts a call. Payload: callId, phone (E.164), signed audioUrl, autoPlay, playDelaySec, autoCutSec, ringTimeoutSec, simSlot, route.",
  },
  {
    name: "ANSWER",
    direction: "Server -> Phone",
    description: "Answers a ringing incoming call when you press Answer on the dashboard.",
  },
  {
    name: "HANGUP",
    direction: "Server -> Phone",
    description: "Ends the active call. Requires the Default Phone App role on the phone.",
  },
  {
    name: "SEND_SMS",
    direction: "Server -> Phone",
    description: "Sends one SMS through the phone's SIM. Payload: smsId, to, message.",
  },
  {
    name: "CALL_ENDED",
    direction: "Phone -> Server",
    description:
      "Call finished. Payload: callId, durationSec, status (COMPLETED, NO_ANSWER, BUSY, REJECTED, FAILED). Saved to CallLog and ConsentLog.",
  },
  {
    name: "HEARTBEAT",
    direction: "Phone -> Server",
    description: "Every 15 seconds with battery %, signal and connection state. The server marks the phone offline after 45 seconds without one.",
  },
  {
    name: "PING / PONG",
    direction: "Both ways",
    description: "Live link test. The Phone Tester in the top bar sends PING and measures PONG latency.",
  },
];

export default function ArchitecturePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Architecture</h1>
        <p className="text-sm text-muted-foreground">
          How the dashboard, the server and your phone work together. Your phone does every call and SMS through its own
          SIM.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Network className="h-4 w-4" /> Data Flow
          </CardTitle>
          <CardDescription>All traffic is authenticated. The browser keeps the JWT in an httpOnly cookie.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-stretch gap-3 lg:flex-row lg:items-center">
            <div className="flex-1 rounded-lg border-2 border-slate-200 bg-slate-50 p-4 text-center">
              <Globe className="mx-auto h-6 w-6 text-slate-700" />
              <div className="mt-2 font-semibold">Browser Dashboard</div>
              <div className="mt-1 text-xs text-muted-foreground">Next.js 14, React, Tailwind, shadcn/ui</div>
              <div className="mt-2 text-[11px] text-muted-foreground">Socket.io namespace / (JWT cookie)</div>
            </div>
            <ArrowLeftRight className="mx-auto h-5 w-5 rotate-90 text-violet-600 lg:rotate-0" />
            <div className="flex-1 rounded-lg border-2 border-violet-300 bg-violet-50 p-4 text-center">
              <Server className="mx-auto h-6 w-6 text-violet-700" />
              <div className="mt-2 font-semibold">WebSocket + API Server</div>
              <div className="mt-1 text-xs text-muted-foreground">Next.js API routes, Socket.io, Prisma + SQLite</div>
              <div className="mt-2 text-[11px] text-muted-foreground">Queue engine, consent gate, webhooks</div>
            </div>
            <ArrowLeftRight className="mx-auto h-5 w-5 rotate-90 text-violet-600 lg:rotate-0" />
            <div className="flex-1 rounded-lg border-2 border-emerald-300 bg-emerald-50 p-4 text-center">
              <Smartphone className="mx-auto h-6 w-6 text-emerald-700" />
              <div className="mt-2 font-semibold">Android Agent</div>
              <div className="mt-1 text-xs text-muted-foreground">React + Capacitor 6, CallPlugin.java</div>
              <div className="mt-2 text-[11px] text-muted-foreground">Socket.io namespace /agent (device token)</div>
            </div>
            <ArrowLeftRight className="mx-auto h-5 w-5 rotate-90 text-emerald-600 lg:rotate-0" />
            <div className="flex-1 rounded-lg border-2 border-amber-300 bg-amber-50 p-4 text-center">
              <Bot className="mx-auto h-6 w-6 text-amber-700" />
              <div className="mt-2 font-semibold">Carrier SIM</div>
              <div className="mt-1 text-xs text-muted-foreground">Your own SIM 1 or SIM 2</div>
              <div className="mt-2 text-[11px] text-muted-foreground">Voice call audio and SMS</div>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Socket Events</CardTitle>
          <CardDescription>
            Commands only reach an agent inside its own room. The server checks the token, the room owner and the device
            before any command is sent.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead>Direction</TableHead>
                  <TableHead>Purpose</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {EVENTS.map((event) => (
                  <TableRow key={event.name}>
                    <TableCell>
                      <Badge variant="outline" className="font-mono">
                        {event.name}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-xs">{event.direction}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{event.description}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" /> Security Boundaries
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>- Dashboard sockets use the httpOnly JWT cookie and can only join their own room.</p>
            <p>- Agent sockets use a device token from pairing; the server also checks the room owner and device row.</p>
            <p>
              - Pairing codes are 6 digits, random, valid for 5 minutes, and rotate after every successful pairing.
            </p>
            <p>- API keys are stored as SHA-256 hashes and are limited to 60 requests per minute.</p>
            <p>- Audio files are served only through signed URLs that expire after 1 hour.</p>
            <p>- Phone numbers in logs and consent entries are masked after 24 hours.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Queue Engine</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>1. Re-checks consent, opt-out and DND for every number right before dialing.</p>
            <p>2. Calls one number at a time, waits the gap (minimum 30 seconds), then dials the next.</p>
            <p>3. Pauses automatically after 5 failures in a row.</p>
            <p>4. Stops when the phone goes offline, the daily limit (200 calls) is reached, or you press Stop.</p>
            <p>5. Writes every call to CallLog and every compliance event to ConsentLog.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
