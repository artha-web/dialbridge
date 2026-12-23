"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Bot, Save } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/client";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface AiConfig {
  name: string;
  greeting: string;
  voice: string;
  enabled: boolean;
  updatedAt: string | null;
}

const VOICES = ["en-IN-Female", "en-IN-Male", "en-US-Female", "en-US-Male", "hi-IN-Female", "hi-IN-Male"];

export default function AiAgentPage() {
  const [config, setConfig] = useState<AiConfig>({
    name: "",
    greeting: "",
    voice: "en-IN-Female",
    enabled: false,
    updatedAt: null,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const data = await api<{ config: AiConfig }>("/api/ai-agent");
        setConfig(data.config);
      } catch (error) {
        toast.error(errorMessage(error));
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const data = await api<{ config: AiConfig }>("/api/ai-agent", {
        method: "PUT",
        body: {
          name: config.name,
          greeting: config.greeting,
          voice: config.voice,
          enabled: config.enabled,
        },
      });
      setConfig(data.config);
      toast.success("AI agent settings saved. Nothing is dialed automatically.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">AI Voice Agent</h1>
        <p className="text-sm text-muted-foreground">
          Prepare the settings for the future AI voice agent. Saving does not place any call.
        </p>
      </div>

      <Alert variant="info">
        <AlertTitle>AI Agent coming soon - currently uses pre-recorded audio</AlertTitle>
        <AlertDescription>
          Calls in DialBridge play your uploaded MP3 or WAV file. The settings below are stored so they are ready when
          the AI agent is released.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bot className="h-4 w-4" /> Agent Configuration
          </CardTitle>
          <CardDescription>Saved to your account only. No automatic calling.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSave} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="agent-name">Agent Name</Label>
              <Input
                id="agent-name"
                value={config.name}
                maxLength={80}
                onChange={(e) => setConfig((c) => ({ ...c, name: e.target.value }))}
                placeholder="e.g. Appointment Reminder Agent"
                disabled={loading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="agent-greeting">Greeting Script</Label>
              <Textarea
                id="agent-greeting"
                rows={4}
                maxLength={1000}
                value={config.greeting}
                onChange={(e) => setConfig((c) => ({ ...c, greeting: e.target.value }))}
                placeholder="Hello, this is a courtesy call from ... You agreed to receive this call."
                disabled={loading}
              />
              <p className="text-xs text-muted-foreground">{config.greeting.length} / 1000 characters</p>
            </div>
            <div className="space-y-2">
              <Label>Voice</Label>
              <Select
                value={config.voice}
                onValueChange={(v) => setConfig((c) => ({ ...c, voice: v }))}
                disabled={loading}
              >
                <SelectTrigger className="w-full sm:w-64">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VOICES.map((voice) => (
                    <SelectItem key={voice} value={voice}>
                      {voice}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between rounded-md border p-3">
              <div>
                <div className="text-sm font-medium">Enable AI Agent</div>
                <div className="text-xs text-muted-foreground">
                  Stores your choice only. Calls still use pre-recorded audio.
                </div>
              </div>
              <Switch
                checked={config.enabled}
                onCheckedChange={(checked) => setConfig((c) => ({ ...c, enabled: checked }))}
                disabled={loading}
              />
            </div>
            <div className="flex items-center gap-3">
              <Button type="submit" disabled={saving || loading}>
                <Save className="h-4 w-4" />
                {saving ? "Saving..." : "Save"}
              </Button>
              {config.updatedAt ? (
                <span className="text-xs text-muted-foreground">
                  Last saved {new Date(config.updatedAt).toLocaleString()}
                </span>
              ) : null}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
