import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const endpoint = process.env.APPS_SCRIPT_URL;
if (!endpoint)
  throw new Error("Set APPS_SCRIPT_URL to the deployed Apps Script /exec URL.");
const url = new URL(endpoint);
if (
  url.protocol !== "https:" ||
  url.hostname !== "script.google.com" ||
  !/^\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(url.pathname) ||
  url.search ||
  url.hash
) {
  throw new Error(
    "APPS_SCRIPT_URL must be an HTTPS Apps Script deployment URL ending in /exec.",
  );
}
const root = path.resolve(import.meta.dirname, "..");
const output = path.join(root, "dist");
await fs.mkdir(output, { recursive: true });
for (const existing of await fs.readdir(output)) {
  await fs.rm(path.join(output, existing), { recursive: true, force: true });
}
const assetVersions = new Map();
for (const file of ["style.css", "config.js", "api.js", "app.js"]) {
  let content =
    file === "config.js"
      ? `export const appConfig = Object.freeze(${JSON.stringify({ appsScriptUrl: url.href })});\n`
      : await fs.readFile(path.join(root, "public", file), "utf8");
  for (const [dependency, version] of assetVersions) {
    content = content.replaceAll(
      `./${dependency}`,
      `./${dependency}?v=${version}`,
    );
  }
  await fs.writeFile(path.join(output, file), content);
  assetVersions.set(
    file,
    createHash("sha256").update(content).digest("hex").slice(0, 12),
  );
}
let index = await fs.readFile(path.join(root, "public", "index.html"), "utf8");
for (const [file, version] of assetVersions) {
  index = index.replaceAll(`./${file}`, `./${file}?v=${version}`);
}
await fs.writeFile(path.join(output, "index.html"), index);
await fs.writeFile(path.join(output, ".nojekyll"), "");
console.log("GitHub Pages artifact ready: public interface only.");
