import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function statusColor(status: string): string {
  switch (status) {
    case "COMPLETED":
    case "SENT":
    case "RECEIVED":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "PENDING":
    case "SENDING":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "DIALING":
    case "PLAYING":
      return "bg-violet-100 text-violet-800 border-violet-200";
    case "FAILED":
    case "REJECTED":
    case "BUSY":
      return "bg-red-100 text-red-800 border-red-200";
    case "NO_ANSWER":
      return "bg-slate-100 text-slate-700 border-slate-200";
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}
