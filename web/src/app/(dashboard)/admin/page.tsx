"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AlertTriangle, KeyRound, Lock, PlugZap, Smartphone, User } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { formatDateTime } from "@/lib/utils";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";

interface AdminDevice {
  id: string;
  deviceName: string;
  model: string;
  androidVersion: string;
  battery: number;
  simSlot: number;
  dialerRole: string;
  isOnline: boolean;
  lastHeartbeatAt: string | null;
  createdAt: string;
}

interface Overview {
  user: { id: string; name: string; email: string; createdAt: string };
  devices: AdminDevice[];
  phoneOnline: boolean;
  usage: { callsToday: number; dailyLimit: number };
  activeKeys: number;
  contactCount: number;
}

export default function AdminPage() {
  const { socket } = useDashboard();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [name, setName] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<Overview>("/api/admin");
      setOverview(data);
      setName(data.user.name);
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
    socket.on("device:update", onUpdate);
    socket.on("call:update", onUpdate);
    socket.on("queue:update", onUpdate);
    return () => {
      socket.off("device:update", onUpdate);
      socket.off("call:update", onUpdate);
      socket.off("queue:update", onUpdate);
    };
  }, [socket, load]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingName(true);
    try {
      await api("/api/admin", { method: "PATCH", body: { name } });
      toast.success("Profile updated");
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSavingName(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword.length < 8) {
      toast.error("New password must be at least 8 characters");
      return;
    }
    setChangingPassword(true);
    try {
      await api("/api/admin/password", {
        method: "POST",
        body: { currentPassword, newPassword },
      });
      toast.success("Password changed");
      setCurrentPassword("");
      setNewPassword("");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setChangingPassword(false);
    }
  }

  async function disconnectDevice(id: string) {
    setBusy(`disconnect:${id}`);
    try {
      await api(`/api/devices/${id}/disconnect`, { method: "POST" });
      toast.success("Device disconnected");
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function unpairDevice(id: string) {
    if (!window.confirm("Unpair this device? You must pair it again with a new code.")) return;
    setBusy(`delete:${id}`);
    try {
      await api(`/api/devices/${id}`, { method: "DELETE" });
      toast.success("Device unpaired");
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function revokeAllKeys() {
    if (!window.confirm("Revoke ALL API keys? Automations using them will stop working immediately.")) return;
    setBusy("keys");
    try {
      const data = await api<{ revoked: number }>("/api/admin/revoke-keys", { method: "POST" });
      toast.success(`Revoked ${data.revoked} API key(s)`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function unpairAll() {
    if (!window.confirm("Unpair ALL devices? The phone will disconnect and must be paired again.")) return;
    setBusy("unpair");
    try {
      const data = await api<{ removed: number }>("/api/admin/unpair-all", { method: "POST" });
      toast.success(`Unpaired ${data.removed} device(s)`);
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const used = overview?.usage.callsToday ?? 0;
  const limit = overview?.usage.dailyLimit ?? 200;
  const percent = Math.min(100, Math.round((used / limit) * 100));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Admin</h1>
        <p className="text-sm text-muted-foreground">Manage your profile, devices, usage and security.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Profile */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="h-4 w-4" /> User Profile
            </CardTitle>
            <CardDescription>Your account details.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={saveProfile} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="admin-name">Name</Label>
                <Input
                  id="admin-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="admin-email">Email</Label>
                <Input id="admin-email" value={overview?.user.email ?? ""} disabled readOnly />
                {overview ? (
                  <p className="text-[11px] text-muted-foreground">
                    Account created {formatDateTime(overview.user.createdAt)}. Email cannot be changed.
                  </p>
                ) : null}
              </div>
              <Button type="submit" disabled={savingName || !overview}>
                {savingName ? "Saving..." : "Save profile"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Change password */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4" /> Change Password
            </CardTitle>
            <CardDescription>Use at least 8 characters.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={changePassword} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="current-password">Current password</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-password">New password</Label>
                <Input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <Button type="submit" disabled={changingPassword}>
                {changingPassword ? "Updating..." : "Change password"}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>

      {/* Daily usage */}
      <Card>
        <CardHeader>
          <CardTitle>Daily Usage</CardTitle>
          <CardDescription>Hard limit: {limit} calls per day per account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex items-end justify-between">
            <div className="text-2xl font-bold">
              {used} <span className="text-base font-normal text-muted-foreground">/ {limit} calls today</span>
            </div>
            <span className="text-sm text-muted-foreground">{percent}%</span>
          </div>
          <Progress
            value={percent}
            indicatorClassName={percent >= 90 ? "bg-red-500" : percent >= 70 ? "bg-amber-500" : "bg-emerald-500"}
          />
          <p className="text-xs text-muted-foreground">
            {overview ? `${overview.activeKeys} active API key(s), ${overview.contactCount} contact(s) on file.` : "Loading..."}
          </p>
        </CardContent>
      </Card>

      {/* Devices */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Smartphone className="h-4 w-4" /> Device Management
          </CardTitle>
          <CardDescription>
            {overview
              ? overview.devices.length === 0
                ? "No devices paired yet."
                : `${overview.devices.length} device(s), ${overview.phoneOnline ? "phone online" : "phone offline"}.`
              : "Loading..."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!overview || overview.devices.length === 0 ? (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              No devices paired. Use the Android APK page to pair your phone.
            </p>
          ) : (
            overview.devices.map((device) => (
              <div
                key={device.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    {device.deviceName}
                    <Badge variant={device.isOnline ? "success" : "secondary"}>
                      {device.isOnline ? "Online" : "Offline"}
                    </Badge>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {device.model} - Android {device.androidVersion} - Battery {device.battery}% - SIM {device.simSlot} -
                    Dialer: {device.dialerRole}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Paired {formatDateTime(device.createdAt)}
                    {device.lastHeartbeatAt ? ` - last heartbeat ${formatDateTime(device.lastHeartbeatAt)}` : ""}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void disconnectDevice(device.id)}
                    disabled={busy !== null || !device.isOnline}
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void unpairDevice(device.id)}
                    disabled={busy !== null}
                  >
                    Unpair
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Danger zone */}
      <Card className="border-red-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="h-4 w-4" /> Danger Zone
          </CardTitle>
          <CardDescription>These actions take effect immediately.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <AlertDescription>
              Revoking keys stops every third-party API call. Unpairing devices disconnects your phone and the queue
              stops.
            </AlertDescription>
          </Alert>
          <div className="flex flex-wrap gap-3">
            <Button variant="destructive" onClick={() => void revokeAllKeys()} disabled={busy !== null}>
              <KeyRound className="h-4 w-4" />
              Revoke all API keys
            </Button>
            <Button variant="destructive" onClick={() => void unpairAll()} disabled={busy !== null}>
              <PlugZap className="h-4 w-4" />
              Unpair all devices
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
