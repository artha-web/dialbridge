import { prisma } from "./prisma";
import { maskPhone, maskPhoneIfOld } from "./mask";

export const LOG_STATUSES = ["COMPLETED", "NO_ANSWER", "BUSY", "REJECTED", "FAILED"] as const;

export interface LogFilters {
  from?: string | null;
  to?: string | null;
  status?: string | null;
  q?: string | null;
  page?: number;
  pageSize?: number;
}

export interface LogView {
  id: string;
  /** Full number for the last 24 hours, masked after that. */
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

export interface LogPage {
  logs: LogView[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function parseDayStart(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseDayEnd(value: string | null | undefined): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T23:59:59.999Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function buildWhere(userId: string, filters: LogFilters) {
  const startedAt: { gte?: Date; lte?: Date } = {};
  const from = parseDayStart(filters.from);
  const to = parseDayEnd(filters.to);
  if (from) startedAt.gte = from;
  if (to) startedAt.lte = to;

  const status = filters.status && (LOG_STATUSES as readonly string[]).includes(filters.status) ? filters.status : undefined;
  const digits = (filters.q ?? "").replace(/[^\d+]/g, "").slice(0, 16);

  return {
    userId,
    ...(from || to ? { startedAt } : {}),
    ...(status ? { status } : {}),
    ...(digits ? { phone: { contains: digits } } : {}),
  };
}

export async function queryLogs(userId: string, filters: LogFilters): Promise<LogPage> {
  const pageSize = Math.min(200, Math.max(1, Math.round(filters.pageSize ?? 20)));
  const page = Math.max(1, Math.round(filters.page ?? 1));
  const where = buildWhere(userId, filters);

  const [total, rows] = await Promise.all([
    prisma.callLog.count({ where }),
    prisma.callLog.findMany({
      where,
      orderBy: { startedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const now = new Date();
  return {
    logs: rows.map((row) => ({
      id: row.id,
      phone: maskPhoneIfOld(row.phone, row.startedAt, now),
      maskedPhone: maskPhone(row.phone),
      direction: row.direction,
      status: row.status,
      durationSec: row.durationSec,
      audioFileName: row.audioFileName,
      deviceName: row.deviceName,
      startedAt: row.startedAt.toISOString(),
      endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

function csvCell(value: string | number | null): string {
  if (value === null) return "";
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export async function buildLogsCsv(userId: string, filters: LogFilters): Promise<string> {
  const where = buildWhere(userId, filters);
  const rows = await prisma.callLog.findMany({
    where,
    orderBy: { startedAt: "desc" },
    take: 5000,
  });
  const now = new Date();
  const header = ["Date/Time", "Number", "Direction", "Status", "Duration (sec)", "Audio Used", "Device"];
  const lines = [header.join(",")];
  for (const row of rows) {
    lines.push(
      [
        csvCell(row.startedAt.toISOString()),
        csvCell(maskPhoneIfOld(row.phone, row.startedAt, now)),
        csvCell(row.direction),
        csvCell(row.status),
        csvCell(row.durationSec),
        csvCell(row.audioFileName),
        csvCell(row.deviceName),
      ].join(","),
    );
  }
  return `${lines.join("\r\n")}\r\n`;
}
