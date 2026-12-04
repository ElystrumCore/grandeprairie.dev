// Check the published references, including HTTP 200 pages that announce their own expiry.
import { readFile } from "node:fs/promises";
import process from "node:process";
import { setTimeout as delay } from "node:timers/promises";

const html = await readFile("partner-up/index.html", "utf8");
const approved = JSON.parse(await readFile("partner-up/approved-content.json", "utf8"));
const links = new Set([...html.matchAll(/<a\b[^>]*\bhref="(https?:\/\/[^"]+)"/gi)].map(match => match[1]));
function collect(value) {
  if (typeof value === "string" && /^https?:\/\//.test(value)) links.add(value);
  else if (value && typeof value === "object") Object.values(value).forEach(collect);
}
collect(approved);

async function check(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error("HTTP " + res.status);
  if (res.headers.get("content-type")?.includes("text/html")) {
    const html = await res.text();
    const headings = [...html.matchAll(/<(title|h1)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(match => match[2].replace(/<[^>]+>/g, ""));
    if (headings.some(text => /website expired|page (?:not found|does not exist)|404 not found|content isn.t available/i.test(text))) {
      throw new Error("Missing or expired page");
    }
    if (new URL(url).hostname === "www.facebook.com" && !headings.some(text => /Partner Up Foundation/i.test(text))) {
      throw new Error("Facebook did not return the foundation profile");
    }
  }
}

await Promise.all([...links].map(async url => {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await check(url);
      console.log("OK", url);
      return;
    } catch (error) {
      if (attempt === 3) {
        console.error(url, error.message, error.cause?.message ?? "");
        process.exitCode = 1;
      } else await delay(1000 * attempt);
    }
  }
}));
