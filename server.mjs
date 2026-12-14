import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fingerprint, draw, validateDraw, resolvePerson } from "./core.mjs";
import { loadExcel, syncExcel } from "./excel.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const mode = process.argv.includes("--real") ? "real" : "pruebas";
const original = path.join(ROOT, "Intercambio Vargas.xlsx");
const excel =
  mode === "real"
    ? original
    : path.join(ROOT, "Intercambio Vargas - PRUEBAS.xlsx");
const privateDir = path.join(ROOT, "privado");
await fs.mkdir(privateDir, { recursive: true, mode: 0o700 });
const statePath = path.join(privateDir, `sorteo-${mode}.json`);
try {
  await fs.access(excel);
} catch {
  await fs.copyFile(original, excel, 1);
}
const lockPath = path.join(privateDir, `servidor-${mode}.lock`);
let lock;
try {
  lock = await fs.open(lockPath, "wx", 0o600);
  await lock.writeFile(String(process.pid));
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  const pid = Number(await fs.readFile(lockPath, "utf8"));
  try {
    process.kill(pid, 0);
    console.error(`Ya hay un servidor ${mode} activo (PID ${pid}).`);
    process.exit(1);
  } catch (e) {
    if (e.code !== "ESRCH") throw e;
  }
  await fs.unlink(lockPath);
  lock = await fs.open(lockPath, "wx", 0o600);
  await lock.writeFile(String(process.pid));
}
async function cleanup() {
  await lock?.close();
  await fs.rm(lockPath, { force: true });
}
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, async () => {
    await cleanup();
    process.exit(0);
  });
const { participants } = await loadExcel(excel);
let state;
try {
  state = JSON.parse(await fs.readFile(statePath, "utf8"));
  if (state.fingerprint !== fingerprint(participants))
    throw new Error(
      "Cambió la lista del Excel. Se conserva el sorteo existente; no se generará otro automáticamente.",
    );
  validateDraw(participants, state.assignments);
} catch (error) {
  if (error.code !== "ENOENT") {
    await cleanup();
    throw error;
  }
  if (mode === "real")
    await fs.copyFile(
      original,
      path.join(privateDir, "Intercambio Vargas - respaldo original.xlsx"),
      1,
    );
  if (mode === "real") {
    const selected = JSON.parse(
      await fs.readFile(
        path.join(privateDir, "sorteo-para-publicar.json"),
        "utf8",
      ),
    );
    if (selected.fingerprint !== fingerprint(participants))
      throw new Error(
        "La lista cambió después de elegir el sorteo para publicar.",
      );
    validateDraw(participants, selected.assignments);
    state = { ...selected, mode, participants, visits: {} };
  } else {
    state = {
      version: 1,
      mode,
      created: new Date().toISOString(),
      fingerprint: fingerprint(participants),
      participants,
      assignments: draw(participants),
      visits: {},
    };
  }
  await saveState();
}
async function saveState() {
  const temp = `${statePath}.tmp`;
  await fs.writeFile(temp, JSON.stringify(state, null, 2), { mode: 0o600 });
  await fs.rename(temp, statePath);
}
await syncExcel(excel, state);
let queue = Promise.resolve();
const publicFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/api.js", ["api.js", "text/javascript; charset=utf-8"]],
  ["/config.js", ["config.js", "text/javascript; charset=utf-8"]],
  ["/style.css", ["style.css", "text/css; charset=utf-8"]],
]);
function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}
async function requestBody(req) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) throw new Error("Solicitud demasiado grande.");
  }
  return JSON.parse(text);
}
const server = http.createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
  );
  const url = new URL(req.url, "http://localhost");
  try {
    if (req.method === "GET" && url.pathname === "/api/info") {
      return json(res, 200, { mode });
    }
    if (req.method === "POST" && url.pathname === "/api/consultar") {
      if (
        req.headers.origin &&
        req.headers.origin !== `http://${req.headers.host}`
      )
        return json(res, 403, { error: "Origen no permitido." });
      if (!req.headers["content-type"]?.startsWith("application/json"))
        return json(res, 415, { error: "Formato no permitido." });
      const body = await requestBody(req);
      const match = resolvePerson(participants, body.name, body.family);
      if (match.status === "missing")
        return json(res, 404, {
          error:
            "Revisa cómo aparece tu nombre en el mensaje de tu familia e intenta de nuevo.",
        });
      if (match.status === "family") return json(res, 200, match);
      const task = queue.then(async () => {
        const person = match.person;
        const now = new Date().toISOString();
        const old = state.visits[person.id];
        state.visits[person.id] = {
          first: old?.first ?? now,
          last: now,
          count: (old?.count ?? 0) + 1,
        };
        await saveState();
        await syncExcel(excel, state);
        const target = participants.find(
          (p) => p.id === state.assignments[person.id],
        );
        return {
          status: "result",
          person: { name: person.name, family: person.family },
          recipient: { name: target.name, family: target.family },
          repeated: Boolean(old),
        };
      });
      queue = task.catch(() => {});
      try {
        return json(res, 200, await task);
      } catch (error) {
        console.error("No se pudo registrar la consulta:", error.message);
        return json(res, 503, {
          error:
            "Tu resultado está guardado. No pudimos actualizar el Excel; cierra el archivo si está abierto y vuelve a consultar.",
        });
      }
    }
    if (req.method === "GET" && publicFiles.has(url.pathname)) {
      const [file, type] = publicFiles.get(url.pathname);
      res.writeHead(200, { "Content-Type": type });
      return res.end(await fs.readFile(path.join(ROOT, "public", file)));
    }
    json(res, 404, { error: "No encontrado." });
  } catch {
    json(res, 400, {
      error: "No pudimos procesar la solicitud. Intenta de nuevo.",
    });
  }
});
const port = Number(process.env.PORT || 3000);
server.on("error", async (error) => {
  console.error(error.message);
  await cleanup();
  process.exit(1);
});
server.listen(port, "127.0.0.1", () =>
  console.log(
    `Intercambio Vargas (${mode}) listo en http://127.0.0.1:${port}\nExcel: ${excel}\nCtrl+C para detener.`,
  ),
);
