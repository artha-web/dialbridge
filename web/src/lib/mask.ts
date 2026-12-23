/**
 * Mask an E.164 phone number for display and logs.
 * Example: +919876543210 -> "+91 98XXX XXXXX"
 */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  // Split out a plausible country code (1-3 digits) and show 2 leading national digits.
  const ccLen = digits.length > 11 ? 3 : digits.length > 10 ? 2 : 1;
  const cc = digits.slice(0, ccLen);
  const national = digits.slice(ccLen);
  const lead = national.slice(0, 2);
  if (!cc || national.length <= 2) return "XXX";
  return `+${cc} ${lead}XXX XXXXX`;
}

/** True when the timestamp is older than 24 hours. */
export function isOlderThan24h(date: Date, now: Date = new Date()): boolean {
  return now.getTime() - date.getTime() > 24 * 60 * 60 * 1000;
}

/** Mask a phone number in logs once it is older than 24 hours. */
export function maskPhoneIfOld(phone: string, date: Date, now: Date = new Date()): string {
  return isOlderThan24h(date, now) ? maskPhone(phone) : phone;
}
