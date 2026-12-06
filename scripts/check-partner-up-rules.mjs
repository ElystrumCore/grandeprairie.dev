// Content rules the Partner Up preview must keep. Usage:
//   node scripts/check-partner-up-rules.mjs [path/to/exported-preview.html]
// Exits 1 on any violation. Runs offline.
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

const sources = ["partner-up/index.html", "partner-up/approved-content.json", "src/partner-up/content.ts", "src/partner-up/giving.tsx"];
if (process.argv[2]) sources.push(process.argv[2]);

// Visible text only: drop scripts, styles, tags and data URIs before matching words.
const text = html => html
  .replace(/data:[^"')\s]+/g, "")
  .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/&[a-z]+;|&#\d+;/gi, " ");

const rules = [
  { name: "no raffle, 50/50, lottery or draw wording", re: /\b(raffles?|lotter(?:y|ies)|50\s*[/-]\s*50|draws?)\b/gi },
  { name: "the past October 3 dinner is not advertised", re: /\bOct(?:ober|\.)?\s*3(?:rd)?\b/gi },
  { name: "no Google Calendar links", re: /calendar\.google\.com|google\.com\/calendar/gi, raw: true },
];
const allowedReceipt = /can.t issue charitable tax receipts|Will I get a tax receipt for my donation\?|Tax receipts\s*:\s*please confirm the FAQ answer/i;

const problems = [];
for (const file of sources) {
  const raw = await readFile(file, "utf8");
  const body = text(raw);
  for (const rule of rules) {
    for (const m of (rule.raw ? raw : body).matchAll(rule.re)) problems.push(`${file}: ${rule.name}: "${m[0]}"`);
  }
  // Every mention of a tax receipt must be the FAQ's honest "we can't issue" answer or the review question.
  for (const m of body.matchAll(/[^.?!]{0,120}tax[- ]receipt[^.?!]{0,120}[.?!]?/gi)) {
    if (!allowedReceipt.test(m[0])) problems.push(`${file}: tax receipt wording outside the FAQ answer: "${m[0].trim()}"`);
  }
}

// The original puppies photo shows phone numbers on a dog tag; it must never ship.
const banned = new Set();
try {
  const original = await readFile("/home/atlaszeta/Documents/GrandePrairie-dev/partner-up-supplied/puppies-academy-vests-ORIGINAL-has-phone-tag.jpg");
  banned.add(createHash("sha256").update(original).digest("hex"));
} catch { /* the supplied folder is only on the owner's machine */ }
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (banned.has(createHash("sha256").update(await readFile(path)).digest("hex"))) problems.push(`${path}: is the unblurred phone-tag photo`);
  }
}
if (banned.size) for (const dir of ["partner-up", "public/partner-up"]) await walk(dir);
for (const p of problems) console.error(p);
console.log(problems.length ? `${problems.length} rule violation(s)` : `Rules OK (${sources.length} files)`);
if (problems.length) process.exitCode = 1;
