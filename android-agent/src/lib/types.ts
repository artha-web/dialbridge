export interface BridgeConfig {
  serverUrl: string;
  roomId: string;
  pairingCode: string;
  deviceId: string;
  deviceName: string;
  token: string;
}

export interface BridgeSettings {
  autoPlayAudio: boolean;
  playDelaySec: number;
  autoCutSec: number;
}

export interface LogEntry {
  id: string;
  at: number;
  text: string;
}

export interface DeviceInfo {
  model: string;
  manufacturer: string;
  androidVersion: string;
  sdkInt: number;
  isDefaultDialer: boolean;
  dialerRole: string;
  simCount: number;
}

export interface PermissionStatus {
  callPhone: boolean;
  readPhoneState: boolean;
  readCallLog: boolean;
  postNotifications: boolean;
  defaultDialer: boolean;
}

export type BridgeStatus = "idle" | "connecting" | "connected" | "disconnected";

export type CallEndStatus = "COMPLETED" | "NO_ANSWER" | "BUSY" | "REJECTED" | "FAILED";

export const E164_REGEX = /^\+[1-9]\d{7,14}$/;

/** Mask a phone number for the screen: +919876543210 -> +91 98XXX XXXXX */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const ccLen = digits.length > 11 ? 3 : digits.length > 10 ? 2 : 1;
  const cc = digits.slice(0, ccLen);
  const national = digits.slice(ccLen);
  if (!cc || national.length <= 2) return "XXX";
  return `+${cc} ${national.slice(0, 2)}XXX XXXXX`;
}

export function loadJson<T>(key: string, value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(value) as object) } as T;
  } catch {
    return fallback;
  }
}
