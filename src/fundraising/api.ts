export class FundraisingError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    cache: "no-store",
    ...options,
  });
  if (!response.ok) {
    const message = (await response.text()).trim();
    let detail = response.statusText;
    if (response.headers.get("content-type")?.includes("json")) {
      try {
        detail = JSON.parse(message).error || detail;
      } catch {
        /* Use status on malformed responses. */
      }
    } else if (message && !message.startsWith("<")) {
      detail = message;
    }
    throw new FundraisingError(response.status, detail || "Request failed.");
  }
  return response.json();
}

export function write<T>(path: string, method: string, body: object) {
  return request<T>(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const currency = new Intl.NumberFormat("en-CA", {
  style: "currency",
  currency: "CAD",
});
export const dollars = (cents: number) => currency.format(cents / 100);
export function cents(raw: string): number | null {
  if (!raw.trim()) return null;
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw))
    throw new Error("Enter a CAD amount with up to two decimal places.");
  const [whole, fraction = ""] = raw.split(".");
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(value)) throw new Error("Amount is too large.");
  return value;
}

// Mirrors the v1 checks for immediate feedback. The API validates every write.
const RAFFLE_PATTERN =
  /\b(raffles?|lotter(y|ies)|sweepstakes?)\b|\b50\s*\/\s*50\b|\bfifty[-\s]fifty\b|\bchance\s+to\s+win\b|\bprize\s+draws?\b|\bdraws?\b[^.!?\n]{0,40}\b(win|wins|winner|prizes?)\b|\b(win|winner|prizes?)\b[^.!?\n]{0,40}\bdraws?\b/i;

const TAX_PATTERN =
  /\btax[-\s]?(deductible|deductions?|receipts?|credits?)\b|\bcharitable\s+(tax\s+)?receipts?\b|\breceipts?\s+for\s+(income\s+)?tax\b/i;

export function checkCopy(fields: string[], receiptEligible: boolean) {
  for (const field of fields) {
    if (RAFFLE_PATTERN.test(field))
      throw new Error(
        "Remove raffle, lottery, or prize-draw wording before saving.",
      );
    if (!receiptEligible && TAX_PATTERN.test(field))
      throw new Error(
        "Remove the tax claim before saving. Charity verification is required.",
      );
  }
}

export function donationUrl(raw: string) {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a valid HTTPS donation page URL.");
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    url.protocol !== "https:" ||
    host === "grandeprairie.dev" ||
    host.endsWith(".grandeprairie.dev") ||
    raw.length > 500
  )
    throw new Error(
      "Use the organization’s external HTTPS donation page (500 characters maximum).",
    );
  return raw;
}

export function displayDate(value: string) {
  const utc = value.includes("T") ? value : value.replace(" ", "T") + "Z";
  const date = new Date(utc);
  if (Number.isNaN(date.valueOf())) return value;
  return (
    new Intl.DateTimeFormat("en-CA", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(date) + " UTC"
  );
}
