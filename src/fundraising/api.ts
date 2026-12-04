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

// Mirrors the server's checks (functions/lib/fundraising.ts) for immediate feedback.
// The API validates every write; keep these in sync with the server patterns.
const RAFFLE_PATTERN = new RegExp(
  [
    String.raw`\braffl\w*`,
    String.raw`\blotter(y|ies)\b`,
    String.raw`\blotto\b`,
    String.raw`\bsweepstakes?\b`,
    String.raw`\bbingo\b`,
    String.raw`\b50\s*[-/:\s]\s*50\b`,
    String.raw`\bfifty\s*[-/:\s]\s*fifty\b`,
    String.raw`\benter(ed)?\s+(now\s+)?(in)?to\s+win\b`,
    String.raw`\bentered\s+(in)?to\s+(a|the)\s+draw\b`,
    String.raw`\byou\s+could\s+win\b`,
    String.raw`\bdoor\s+prizes?\b`,
    String.raw`\bentr(y|ies)\b[^.!?\n]{0,30}\b(draw|prizes?)\b`,
    String.raw`\bchances?\s+to\s+win\b`,
    String.raw`\bprize\s+draw(s|ing|ings)?\b`,
    // "winning" is left out on purpose: "award-winning" and "a winning team" are ordinary copy.
    String.raw`\bdraw(s|n|ing|ings)?\b[^.!?\n]{0,40}\b(win|wins|winner|winners|prizes?)\b`,
    String.raw`\b(win|wins|winner|winners|prizes?)\b[^.!?\n]{0,40}\bdraw(s|n|ing|ings)?\b`,
  ].join("|"),
  "i",
);

const TAX_PATTERN = new RegExp(
  [
    String.raw`\btax\s*-?\s*(deduct[ia]ble|deductions?|receipts?|credits?|exempt|free)\b`,
    // Not a bare "deductible": an insurance deductible is ordinary copy.
    String.raw`\b(fully|100\s*%|completely|totally)\s+deduct[ia]ble\b`,
    String.raw`\bdeduct[ia]ble\s+(gifts?|donations?|contributions?)\b`,
    String.raw`\bdeduct\s+(it|this|them|your\s+(gift|donation))\b[^.!?\n]{0,20}\btax`,
    String.raw`\breceiptable\b`,
    String.raw`\b(charitable|official|donation|cra|income\s+tax)\s+(tax\s+)?(donation\s+)?receipts?\b`,
    String.raw`\breceipts?\s+for\s+(your\s+)?(income\s+)?tax(es)?\b`,
    String.raw`\bclaim\b[^.!?\n]{0,30}\bon\s+your\s+(income\s+)?tax(es)?\b`,
    String.raw`\bfor\s+tax\s+purposes\b`,
  ].join("|"),
  "i",
);

function normalizeForCompliance(value: string) {
  return value
    .normalize("NFKC")
    .replace(/[\u00AD\u200B-\u200F\u2060\uFEFF]/g, "")
    .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-")
    .replace(/\s+/g, " ");
}

export function checkCopy(fields: string[], receiptEligible: boolean) {
  for (const raw of fields) {
    const field = normalizeForCompliance(raw);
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
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (
    url.protocol !== "https:" ||
    host === "grandeprairie.dev" ||
    host.endsWith(".grandeprairie.dev") ||
    host === "grandeprairie-dev.pages.dev" ||
    host.endsWith(".grandeprairie-dev.pages.dev") ||
    raw.length > 500
  )
    throw new Error(
      "Use the organization’s external HTTPS donation page (500 characters maximum).",
    );
  return raw;
}

const LOCAL_DATE = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Edmonton",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's Grande Prairie calendar date, YYYY-MM-DD. Campaign dates are local dates (see contract). */
export function todayLocal() {
  return LOCAL_DATE.format(new Date());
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
