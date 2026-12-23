"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download, History, Search } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { formatDateTime, formatDuration, statusColor } from "@/lib/utils";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface LogView {
  id: string;
  phone: string;
  maskedPhone: string;
  direction: string;
  status: string;
  durationSec: number;
  audioFileName: string | null;
  deviceName: string | null;
  startedAt: string;
  endedAt: string | null;
}

interface LogPage {
  logs: LogView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const STATUSES = ["COMPLETED", "NO_ANSWER", "BUSY", "REJECTED", "FAILED"];

export default function LogsPage() {
  const { socket } = useDashboard();
  const [data, setData] = useState<LogPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const buildParams = useCallback(
    (pageNumber: number) => {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      if (status !== "all") params.set("status", status);
      if (search.trim()) params.set("q", search.trim());
      params.set("page", String(pageNumber));
      return params;
    },
    [from, to, status, search],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = buildParams(page);
      const result = await api<LogPage>(`/api/logs?${params.toString()}`);
      setData(result);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [buildParams, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!socket) return;
    const onUpdate = () => void load();
    socket.on("logs:update", onUpdate);
    return () => {
      socket.off("logs:update", onUpdate);
    };
  }, [socket, load]);

  function exportCsv() {
    const params = buildParams(1);
    params.delete("page");
    window.location.href = `/api/logs/export?${params.toString()}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Call Log</h1>
          <p className="text-sm text-muted-foreground">
            Every call is logged. Phone numbers are masked after 24 hours.
          </p>
        </div>
        <Button variant="outline" onClick={exportCsv}>
          <Download className="h-4 w-4" />
          Export CSV
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Search className="h-4 w-4" /> Filters
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="log-from">From date</Label>
              <Input
                id="log-from"
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="log-to">To date</Label>
              <Input
                id="log-to"
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select
                value={status}
                onValueChange={(value) => {
                  setStatus(value);
                  setPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="log-search">Search by number</Label>
              <Input
                id="log-search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="+91 98XXX XXXXX"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4" /> Calls
          </CardTitle>
          <CardDescription>
            {data ? `${data.total} call(s) found - page ${data.page} of ${data.totalPages}` : "Loading..."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date / Time</TableHead>
                  <TableHead>Number (masked)</TableHead>
                  <TableHead>Direction</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Audio Used</TableHead>
                  <TableHead>Device</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!data || data.logs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                      {loading ? "Loading..." : "No calls match these filters."}
                    </TableCell>
                  </TableRow>
                ) : (
                  data.logs.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell className="whitespace-nowrap text-xs">{formatDateTime(log.startedAt)}</TableCell>
                      <TableCell className="font-mono text-xs">{log.phone}</TableCell>
                      <TableCell>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                            log.direction === "IN"
                              ? "border-violet-200 bg-violet-50 text-violet-700"
                              : "border-slate-200 bg-slate-50 text-slate-700"
                          }`}
                        >
                          {log.direction === "IN" ? "Incoming" : "Outgoing"}
                        </span>
                      </TableCell>
                      <TableCell>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${statusColor(log.status)}`}
                        >
                          {log.status}
                        </span>
                      </TableCell>
                      <TableCell>{formatDuration(log.durationSec)}</TableCell>
                      <TableCell className="max-w-[160px] truncate text-xs" title={log.audioFileName ?? ""}>
                        {log.audioFileName ?? "-"}
                      </TableCell>
                      <TableCell className="text-xs">{log.deviceName ?? "-"}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              {data ? `${data.total} entries, ${data.pageSize} per page` : ""}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={!data || data.page <= 1}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => p + 1)}
                disabled={!data || data.page >= data.totalPages}
              >
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
