// Builds the #supporters section of partner-up/index.html from partner-up/sponsors.json.
// Usage:
//   node scripts/partner-up-supporters.mjs          rewrite the section in place
//   node scripts/partner-up-supporters.mjs --check  exit 1 if the page is out of step with the data (used by npm run build)
// The section stays static HTML so sponsor names are in the page for search, no-JS visitors and the offline preview.
import { readFile, writeFile } from "node:fs/promises";
import process from "node:process";

const PAGE = "partner-up/index.html";
const DATA = "partner-up/sponsors.json";
const BEGIN = "<!-- BEGIN supporters: generated from partner-up/sponsors.json by scripts/partner-up-supporters.mjs; edit the JSON, not this block -->";
const END = "<!-- END supporters -->";

const escape = text => String(text)
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const nameOf = entry => (typeof entry === "string" ? entry : entry.name);
// "Jason Glass (Glass Wagon Racing)" and "Jason Glass" are the same supporter.
const key = name => name.replace(/\s*\(.*\)\s*$/, "").trim().toLowerCase();

function listYears(years) {
  if (years.length === 1) return String(years[0]);
  return years.slice(0, -1).join(", ") + " and " + years[years.length - 1];
}

// Rotary: [2024 Bronze sponsor, 2025 Bronze Paw, 2026 Bronze Paw] -> "Bronze sponsor 2024 · Bronze Paw 2025 and 2026"
function levelLine(years) {
  const groups = [];
  for (const { year, level } of [...years].sort((a, b) => a.year - b.year)) {
    const last = groups[groups.length - 1];
    if (last && last.level === level) last.years.push(year);
    else groups.push({ level, years: [year] });
  }
  return groups.map(group => `${group.level} ${listYears(group.years)}`).join(" · ");
}

function logo(entry) {
  if (!entry.logo) return "";
  const [width, height] = entry.logoSize ?? [];
  const size = width && height ? ` width="${width}" height="${height}"` : "";
  return `<img src="${escape(entry.logo)}"${size} alt="" loading="lazy">`;
}

export function render(data) {
  const checks = [];
  const note = entry => { if (typeof entry === "object" && entry.check) checks.push(entry.check); };

  // How many dinners each supporter gave to, as a sponsor or an auction donor.
  const yearsBySupporter = new Map();
  for (const supper of data.suppers) {
    for (const entry of [...supper.sponsors, ...supper.donors]) {
      const id = key(nameOf(entry));
      if (!yearsBySupporter.has(id)) yearsBySupporter.set(id, new Set());
      yearsBySupporter.get(id).add(supper.year);
    }
  }
  const repeat = name => {
    const count = yearsBySupporter.get(key(name))?.size ?? 0;
    return count > 1 ? ` <span class="repeat" title="Supported ${count} of our dinners">${count} dinners</span>` : "";
  };

  const out = [];
  out.push(BEGIN);
  out.push(`<h2 id="thanks-title">Thank you to our sponsors and supporters</h2>`);

  out.push(`<h3 class="thanks-heading" id="paw-sponsors-title">Sponsors</h3>`);
  out.push(`<ul class="paw-sponsors" aria-labelledby="paw-sponsors-title">`);
  for (const sponsor of data.annualSponsors) {
    note(sponsor);
    out.push(`  <li>${logo(sponsor)}<span class="supporter-name">${escape(sponsor.name)}</span><span class="supporter-role">${escape(levelLine(sponsor.years))}</span></li>`);
  }
  out.push(`</ul>`);
  if (data.sponsorPhoto) {
    const { src, size, alt, caption } = data.sponsorPhoto;
    out.push(`<figure class="sponsor-photo"><img src="${escape(src)}" width="${size[0]}" height="${size[1]}" alt="${escape(alt)}" loading="lazy"><figcaption>${escape(caption)}</figcaption></figure>`);
  }

  out.push(`<h3 class="thanks-heading" id="suppers-title">Our annual fundraising dinner</h3>`);
  out.push(`<p class="thanks-lede">Thank you to everyone who sponsored our dinners and donated to the auctions.</p>`);
  out.push(`<div class="suppers">`);
  data.suppers.forEach((supper, index) => {
    const people = new Set([...supper.sponsors, ...supper.donors].map(entry => key(nameOf(entry))));
    const lead = supper.sponsors.filter(sponsor => /presenting|event sponsor/i.test(sponsor.role));
    const others = supper.sponsors.filter(sponsor => !lead.includes(sponsor));
    out.push(`<details class="supper"${index === 0 ? " open" : ""}>`);
    out.push(`  <summary><span class="supper-year">${supper.year}</span><span class="supper-title">${escape(supper.title)}</span><span class="supper-count">${people.size} supporters</span></summary>`);
    out.push(`  <div>`);
    if (supper.venue) out.push(`    <p class="supper-where">Held at ${escape(supper.venue)}, with silent and live auctions.</p>`);
    if (supper.sponsors.length) {
      out.push(`    <ul class="thanks-presenting" aria-label="${supper.year} dinner sponsors">`);
      for (const sponsor of lead) {
        note(sponsor);
        out.push(`      <li class="presenting">${logo(sponsor)}<span class="supporter-name">${escape(sponsor.name)}</span><span class="supporter-role">${escape(sponsor.role)}</span></li>`);
      }
      out.push(`    </ul>`);
      if (others.length) {
        out.push(`    <ul class="thanks-sponsors" aria-label="More ${supper.year} dinner sponsors">`);
        for (const sponsor of others) {
          note(sponsor);
          out.push(`      <li class="sponsor"><span class="supporter-name">${escape(sponsor.name)}</span><span class="supporter-role">${escape(sponsor.role)}</span></li>`);
        }
        out.push(`    </ul>`);
      }
    }
    out.push(`    <h4 class="thanks-subheading">Auction donors</h4>`);
    out.push(`    <ul class="thanks-supporters" aria-label="${supper.year} auction donors">`);
    for (const donor of supper.donors) {
      note(donor);
      out.push(`      <li>${escape(nameOf(donor))}${repeat(nameOf(donor))}</li>`);
    }
    out.push(`    </ul>`);
    out.push(`  </div>`);
    out.push(`</details>`);
  });
  out.push(`</div>`);

  out.push(`<a class="textlink" href="#sponsor">Become a sponsor</a>`);
  if (checks.length) {
    out.push(`<div class="thanks-note" id="sponsor-questions"><p><strong>Please confirm these sponsor details</strong></p>`);
    out.push(`<ul>${checks.map(check => `<li>${escape(check)}</li>`).join("")}</ul></div>`);
  }
  out.push(END);
  return out.join("\n");
}

async function main() {
  const [html, data] = await Promise.all([readFile(PAGE, "utf8"), readFile(DATA, "utf8").then(JSON.parse)]);
  const start = html.indexOf(BEGIN);
  const end = html.indexOf(END);
  if (start < 0 || end < start) throw new Error(`${PAGE}: supporters markers not found`);
  const indent = html.slice(html.lastIndexOf("\n", start) + 1, start);
  const block = render(data).split("\n").map((line, i) => (i === 0 ? line : indent + line)).join("\n");
  const next = html.slice(0, start) + block + html.slice(end + END.length);

  if (process.argv.includes("--check")) {
    if (next !== html) {
      console.error(`${PAGE} is out of step with ${DATA}. Run: node scripts/partner-up-supporters.mjs`);
      process.exitCode = 1;
    } else console.log("Supporters section matches sponsors.json");
    return;
  }
  if (next !== html) await writeFile(PAGE, next);
  console.log(next === html ? "Supporters section already up to date" : `Updated ${PAGE} from ${DATA}`);
}

await main();
