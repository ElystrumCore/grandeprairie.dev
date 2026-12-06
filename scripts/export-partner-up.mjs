import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";

// Keep the review copy usable offline. Public API data is only loaded on the hosted page.
// Assets live in partner-up/ (not public/), so `npm run build` does not ship them to dist/ before
// the foundation approves the photos; Vite's dev server still serves them at /partner-up/....
const output = process.argv[2];
if (!output) throw new Error("Pass the destination HTML file as the first argument.");
const html = await readFile("partner-up/index.html", "utf8");
const css = await readFile("src/partner-up/site.css", "utf8");
const bundle = await build({
  configFile: false,
  publicDir: false,
  build: { write: false, lib: { entry: "src/partner-up/page.ts", formats: ["iife"], name: "partnerUp" } }
});
const result = Array.isArray(bundle) ? bundle[0] : bundle;
const outputText = result.output[0].code;
const licenses = await Promise.all(["dm-serif-text", "source-sans-3"].map(
  face => readFile(`partner-up/fonts/${face}-OFL.txt`, "utf8")
));

let standalone = html
  .replace(/\s*<link rel="preload"[^>]+>/g, "")
  // The share card needs a real host; a file:// preview has none, so leave it out until hosting is decided.
  .replace(/\s*<meta (?:property="og:image[^"]*"|name="twitter:card")[^>]*>/g, "")
  .replace(/ srcset="[^"]+" sizes="[^"]+"/g, "")
  .replace('<script type="module" src="/src/partner-up/giving.tsx"></script>', "")
  .replace('<link rel="stylesheet" href="/src/partner-up/site.css">', () => `<style>/*\n${licenses.join("\n")}\n*/\n${css}</style>`)
  .replace('<script type="module" src="/src/partner-up/page.ts"></script>', () => `<script>${outputText}</script>`);
const mime = {
  png: "image/png", webp: "image/webp", jpg: "image/jpeg", jpeg: "image/jpeg",
  woff2: "font/woff2", mp4: "video/mp4", webm: "video/webm", vtt: "text/vtt",
};
const localAsset = /"((?:\/partner-up\/)[^"\n]+?\.(?:png|webp|jpe?g|woff2|mp4|webm|vtt))"/g;
const embedded = new Map();
for (const [, path] of standalone.matchAll(localAsset)) {
  if (embedded.has(path)) continue;
  const bytes = await readFile(`.${path}`);
  const type = mime[path.split(".").pop()];
  embedded.set(path, `data:${type};base64,${bytes.toString("base64")}`);
}
standalone = standalone.replace(localAsset, (_, path) => JSON.stringify(embedded.get(path)));
await writeFile(resolve(output), standalone);
