import { z } from "zod";

/** E.164 phone number, e.g. +919876543210 */
export const E164_REGEX = /^\+[1-9]\d{7,14}$/;

export const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s\-()]/g, ""))
  .refine((v) => E164_REGEX.test(v), {
    message: "Must be E.164 format, e.g. +91 98XXX XXXXX",
  });

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password is too long");

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const contactSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: phoneSchema,
  consent: z.boolean().default(false),
  consentSource: z.string().trim().max(200).optional(),
  isDND: z.boolean().default(false),
  isOptedOut: z.boolean().default(false),
});

export const contactUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  consent: z.boolean().optional(),
  consentSource: z.string().trim().max(200).optional(),
  isDND: z.boolean().optional(),
  isOptedOut: z.boolean().optional(),
});

export const smsSendSchema = z.object({
  to: phoneSchema,
  message: z
    .string()
    .trim()
    .min(1, "Message is required")
    .max(160, "Message must be 160 characters or less"),
});

export const queueAddSchema = z.object({
  numbers: z.array(z.string()).min(1, "Add at least one number").max(2000),
});

export const queueStartSchema = z.object({
  consentConfirmed: z.literal(true, {
    errorMap: () => ({ message: "You must confirm consent before starting the queue" }),
  }),
  audioId: z.string().min(1).nullable().optional(),
  simSlot: z.number().int().min(1).max(2).default(1),
  playDelaySec: z.number().int().min(0).max(30).default(1),
  autoCutSec: z.number().int().min(5).max(300).default(35),
  ringTimeoutSec: z.number().int().min(10).max(120).default(30),
  gapSec: z.number().int().min(1).max(600).default(30),
});

export const audioRouteSchema = z.enum(["phone_speaker", "pc_speaker", "system_default"]);

export const dialerCallSchema = z.object({
  phone: phoneSchema,
  audioId: z.string().min(1).nullable().optional(),
  autoPlay: z.boolean().default(true),
  playDelaySec: z.number().int().min(0).max(30).default(1),
  autoCutSec: z.number().int().min(5).max(300).default(35),
  ringTimeoutSec: z.number().int().min(10).max(120).default(30),
  gapSec: z.number().int().min(30).max(600).default(30),
  simSlot: z.number().int().min(1).max(2).default(1),
  route: audioRouteSchema.default("phone_speaker"),
});

export const webhookSchema = z.object({
  url: z
    .string()
    .trim()
    .url()
    .refine((u) => u.startsWith("http://") || u.startsWith("https://"), "URL must start with http:// or https://"),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

export const profileSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const aiAgentSchema = z.object({
  name: z.string().trim().max(80).default(""),
  greeting: z.string().trim().max(1000).default(""),
  voice: z.string().trim().max(60).default("en-IN-Female"),
  enabled: z.boolean().default(false),
});

export const v1CallsSchema = z.object({
  numbers: z.array(z.string()).min(1).max(100, "Maximum 100 numbers per request"),
  audioUrl: z.string().trim().url().optional(),
  audioId: z.string().min(1).optional(),
  simSlot: z.number().int().min(1).max(2).default(1),
  playDelay: z.number().int().min(0).max(30).default(1),
  autoCutSec: z.number().int().min(5).max(300).default(35),
  ringTimeoutSec: z.number().int().min(10).max(120).default(30),
  gapSec: z.number().int().min(30).max(600).default(30),
});

export const v1SmsSchema = z.object({
  number: phoneSchema,
  message: z.string().trim().min(1).max(160),
});

export const v1StatusSchema = z.object({
  callId: z.string().min(1).optional(),
  queueId: z.string().min(1).optional(),
});

export const pairSchema = z.object({
  roomId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]{8}$/, "Room ID must be 8 lowercase letters or digits"),
  pairingCode: z.string().trim().regex(/^\d{6}$/, "Pairing code must be 6 digits"),
  deviceId: z.string().trim().max(80).optional(),
  deviceName: z.string().trim().min(1).max(80).default("Android Phone"),
  model: z.string().trim().max(80).optional(),
  androidVersion: z.string().trim().max(40).optional(),
});

export type ContactInput = z.infer<typeof contactSchema>;
export type DialerCallInput = z.infer<typeof dialerCallSchema>;
export type QueueStartInput = z.infer<typeof queueStartSchema>;

/** First Zod error message, for API responses. */
export function zodMessage(error: z.ZodError): string {
  const first = error.errors[0];
  return first ? `${first.path.join(".") || "input"}: ${first.message}` : "Invalid input";
}
