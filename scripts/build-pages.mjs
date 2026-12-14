import fs from "node:fs/promises";
import path from "node:path";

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
for (const file of ["index.html", "app.js", "api.js", "style.css"]) {
  await fs.copyFile(path.join(root, "public", file), path.join(output, file));
}
await fs.writeFile(
  path.join(output, "config.js"),
  `export const appConfig = Object.freeze(${JSON.stringify({ appsScriptUrl: url.href })});\n`,
);
await fs.writeFile(path.join(output, ".nojekyll"), "");
console.log("GitHub Pages artifact ready: public interface only.");
