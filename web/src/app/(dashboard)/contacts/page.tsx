"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Trash2, UserPlus, Users } from "lucide-react";
import { api, errorMessage } from "@/lib/client";
import { useDashboard } from "@/components/dashboard/socket-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface ContactItem {
  id: string;
  name: string;
  phone: string;
  maskedPhone: string;
  consent: boolean;
  consentSource: string | null;
  consentAt: string | null;
  isOptedOut: boolean;
  isDND: boolean;
  createdAt: string;
}

export default function ContactsPage() {
  const { socket } = useDashboard();
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [consentSource, setConsentSource] = useState("Written consent on file");
  const [consent, setConsent] = useState(true);
  const [isDND, setIsDND] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ contacts: ContactItem[] }>("/api/contacts");
      setContacts(data.contacts);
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
    socket.on("contacts:update", onUpdate);
    return () => {
      socket.off("contacts:update", onUpdate);
    };
  }, [socket, load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q));
  }, [contacts, search]);

  async function onAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await api("/api/contacts", {
        method: "POST",
        body: {
          name,
          phone,
          consent,
          consentSource: consentSource || "Manual entry",
          isDND,
        },
      });
      toast.success("Contact added");
      setName("");
      setPhone("");
      setConsent(true);
      setIsDND(false);
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function patch(id: string, body: Record<string, boolean | string>) {
    setBusyId(id);
    try {
      await api(`/api/contacts/${id}`, { method: "PATCH", body });
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusyId(null);
    }
  }

  async function onDelete(id: string, contactName: string) {
    if (!window.confirm(`Delete ${contactName}? This also removes their ability to be called until you add them again.`)) {
      return;
    }
    setBusyId(id);
    try {
      await api(`/api/contacts/${id}`, { method: "DELETE" });
      toast.success("Contact deleted");
      await load();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Contacts &amp; Consent</h1>
        <p className="text-sm text-muted-foreground">
          Only contacts with Consent ON, DND OFF and Opt-out OFF can be called or messaged. These checks are enforced
          on the server.
        </p>
      </div>

      <Alert variant="warning">
        <AlertDescription>
          Add a contact only if that person agreed to receive calls or SMS from you. Use E.164 format including the
          country code, e.g. +91 98XXX XXXXX. Every consent change is written to the consent log.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserPlus className="h-4 w-4" /> Add Contact
          </CardTitle>
          <CardDescription>Name, phone and consent details.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onAdd} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="c-name">Name</Label>
                <Input
                  id="c-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contact name"
                  maxLength={120}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-phone">Phone (E.164)</Label>
                <Input
                  id="c-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98XXX XXXXX"
                  inputMode="tel"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="c-source">Consent source</Label>
                <Input
                  id="c-source"
                  value={consentSource}
                  onChange={(e) => setConsentSource(e.target.value)}
                  placeholder="e.g. Signed form, 22 Dec 2026"
                  maxLength={200}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-6">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} />
                Consent recorded
              </label>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={isDND} onCheckedChange={(v) => setIsDND(v === true)} />
                On DND registry
              </label>
            </div>
            <Button type="submit" disabled={saving}>
              <UserPlus className="h-4 w-4" />
              {saving ? "Adding..." : "Add contact"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-4 w-4" /> Your Contacts ({contacts.length})
              </CardTitle>
              <CardDescription>Toggle consent, DND and opt-out status here.</CardDescription>
            </div>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or number"
              className="w-full sm:w-64"
            />
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Consent</TableHead>
                  <TableHead>DND</TableHead>
                  <TableHead>Opted out</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                      {contacts.length === 0
                        ? "No contacts yet. Add a contact with recorded consent to start calling."
                        : "No contacts match your search."}
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((contact) => (
                    <TableRow key={contact.id}>
                      <TableCell className="font-medium">{contact.name}</TableCell>
                      <TableCell className="font-mono text-xs">{contact.phone}</TableCell>
                      <TableCell>
                        <Switch
                          checked={contact.consent}
                          disabled={busyId === contact.id}
                          onCheckedChange={(checked) => void patch(contact.id, { consent: checked })}
                        />
                      </TableCell>
                      <TableCell>
                        <Switch
                          checked={contact.isDND}
                          disabled={busyId === contact.id}
                          onCheckedChange={(checked) => void patch(contact.id, { isDND: checked })}
                        />
                      </TableCell>
                      <TableCell>
                        <Switch
                          checked={contact.isOptedOut}
                          disabled={busyId === contact.id}
                          onCheckedChange={(checked) => void patch(contact.id, { isOptedOut: checked })}
                        />
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate text-xs text-muted-foreground" title={contact.consentSource ?? ""}>
                        {contact.consentSource ?? "-"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void onDelete(contact.id, contact.name)}
                          disabled={busyId === contact.id}
                        >
                          <Trash2 className="h-4 w-4" />
                          Delete
                        </Button>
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
