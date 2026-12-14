import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const builder = new URL("../scripts/build-pages.mjs", import.meta.url);
const endpoint = "https://script.google.com/macros/s/TEST_DEPLOYMENT_ID/exec";
const runBuild = (value) =>
  spawnSync(process.execPath, [builder.pathname], {
    env: { ...process.env, APPS_SCRIPT_URL: value },
    encoding: "utf8",
  });

test("the Pages build refuses missing, insecure and editor-only API URLs", () => {
  for (const value of [
    "",
    endpoint.replace("https:", "http:"),
    endpoint.replace("/exec", "/dev"),
  ]) {
    assert.notEqual(runBuild(value).status, 0);
  }
});

test("the public artifact versions assets and module dependencies by their contents", async () => {
  assert.equal(runBuild(endpoint).status, 0);
  const directory = new URL("../dist/", import.meta.url);
  const files = (await fs.readdir(directory)).sort();
  assert.deepEqual(files, [
    ".nojekyll",
    "api.js",
    "app.js",
    "config.js",
    "index.html",
    "style.css",
  ]);
  const assets = Object.fromEntries(
    await Promise.all(
      files.map(async (file) => [
        file,
        await fs.readFile(new URL(file, directory), "utf8"),
      ]),
    ),
  );
  const version = (file) =>
    createHash("sha256").update(assets[file]).digest("hex").slice(0, 12);
  assert.ok(
    assets["index.html"].includes(`./style.css?v=${version("style.css")}`),
  );
  assert.ok(assets["index.html"].includes(`./app.js?v=${version("app.js")}`));
  assert.ok(assets["app.js"].includes(`./api.js?v=${version("api.js")}`));
  assert.ok(assets["api.js"].includes(`./config.js?v=${version("config.js")}`));
  assert.ok(assets["config.js"].includes(endpoint));
  assert.equal(runBuild(endpoint).status, 0);
  assert.equal(
    await fs.readFile(new URL("index.html", directory), "utf8"),
    assets["index.html"],
  );
});
