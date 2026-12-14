import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { createHash } from "node:crypto";

const source = await fs.readFile(
  new URL("../apps-script/Code.gs", import.meta.url),
  "utf8",
);

function createFixture() {
  const rows = [
    [
      "ID",
      "Name",
      "Family",
      "Recipient ID",
      "Recipient",
      "Recipient family",
      "Assigned",
      "Consulted",
      "First",
      "Last",
      "Count",
      "Request",
    ],
    ["a", "Ana", "A", "b", "Beto", "B", true, false, "", "", 0, ""],
    ["b", "Beto", "B", "c", "Ceci", "A", true, false, "", "", 0, ""],
    ["c", "Ceci", "A", "d", "Diego", "B", true, false, "", "", 0, ""],
    ["d", "Diego", "B", "a", "Ana", "A", true, false, "", "", 0, ""],
  ];
  const properties = new Map();
  let lockHeld = false;
  let lockAvailable = true;
  let writes = 0;
  const sheet = {
    getLastRow: () => rows.length,
    getRange(row, column, height, width) {
      return {
        getValues: () =>
          rows
            .slice(row - 1, row - 1 + height)
            .map((values) => values.slice(column - 1, column - 1 + width)),
        setValues(values) {
          assert.equal(lockHeld, true);
          writes++;
          values.forEach((cells, index) =>
            cells.forEach((value, offset) => {
              rows[row - 1 + index][column - 1 + offset] = value;
            }),
          );
        },
      };
    },
  };
  const spreadsheet = {
    getId: () => "sheet-id",
    getOwner: () => ({ getEmail: () => "owner@example.com" }),
    getSheetByName: (name) => (name === "Intercambio" ? sheet : null),
    setSpreadsheetTimeZone() {},
  };
  const context = vm.createContext({
    console: { error() {} },
    Session: { getActiveUser: () => ({ getEmail: () => "owner@example.com" }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      openById: () => spreadsheet,
      flush() {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => properties.get(name),
        setProperties: (values) =>
          Object.entries(values).forEach(([name, value]) =>
            properties.set(name, value),
          ),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => {
          lockHeld = lockAvailable;
          return lockAvailable;
        },
        releaseLock: () => {
          lockHeld = false;
        },
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      computeDigest: (_, value) => [
        ...createHash("sha256").update(value).digest(),
      ],
      base64Encode: (bytes) => Buffer.from(bytes).toString("base64"),
      getUuid: () => "generated-request",
    },
    ContentService: {
      MimeType: { JSON: "application/json" },
      createTextOutput: (value) => ({
        value,
        setMimeType() {
          return this;
        },
      }),
    },
  });
  vm.runInContext(source, context);
  context.configureProject();
  return {
    context,
    rows,
    get writes() {
      return writes;
    },
    get lockHeld() {
      return lockHeld;
    },
    blockLock() {
      lockAvailable = false;
    },
    request(payload) {
      return JSON.parse(
        context.doPost({ postData: { contents: JSON.stringify(payload) } })
          .value,
      );
    },
  };
}

test("consultation is stable, timestamped and idempotent for a repeated request", () => {
  const fixture = createFixture();
  const first = fixture.request({
    action: "consultar",
    name: "  ÁNÁ   A ",
    requestId: "request-1",
  });
  assert.equal(first.status, "result");
  assert.equal(first.recipient.name, "Beto");
  assert.equal(first.repeated, false);
  const firstTimestamp = fixture.rows[1][8];
  const retry = fixture.request({
    action: "consultar",
    name: "ana a",
    requestId: "request-1",
  });
  assert.deepEqual(retry.recipient, first.recipient);
  assert.equal(fixture.rows[1][10], 1);
  const second = fixture.request({
    action: "consultar",
    name: "Ana A",
    requestId: "request-2",
  });
  assert.deepEqual(second.recipient, first.recipient);
  assert.equal(second.repeated, true);
  assert.equal(fixture.rows[1][8], firstTimestamp);
  assert.equal(fixture.rows[1][10], 2);
  assert.equal(fixture.lockHeld, false);
});

test("the API exposes no list, rejects unknown identities and never reshuffles", () => {
  const fixture = createFixture();
  assert.deepEqual(fixture.request({ action: "info" }), { mode: "real" });
  for (const action of [
    "participantes",
    "sorteo",
    "reset",
    "import",
    "addParticipant",
    "reshuffleExchange",
    "admin",
  ])
    assert.ok(fixture.request({ action }).error);
  assert.ok(
    fixture.request({ action: "consultar", name: "Unknown Person" }).error,
  );
  assert.equal(fixture.writes, 0);
});

test("a changed draw is refused even if its new assignments are otherwise valid", () => {
  const fixture = createFixture();
  const original = fixture.rows.map((row) => [...row]);
  fixture.rows[1].splice(3, 3, "d", "Diego", "B");
  fixture.rows[2].splice(3, 3, "a", "Ana", "A");
  fixture.rows[3].splice(3, 3, "b", "Beto", "B");
  fixture.rows[4].splice(3, 3, "c", "Ceci", "A");
  assert.ok(fixture.request({ action: "consultar", name: "Ana A" }).error);
  assert.equal(fixture.writes, 0);
  assert.equal(fixture.lockHeld, false);
  assert.throws(() => fixture.context.configureProject(), /diferente/);
  assert.notDeepEqual(fixture.rows, original);
});

test("reciprocal pairs and incomplete rows are refused without writing", () => {
  const fixture = createFixture();
  fixture.rows[2].splice(3, 3, "a", "Ana", "A");
  fixture.rows[4].splice(3, 3, "c", "Ceci", "A");
  assert.ok(fixture.request({ action: "consultar", name: "Ana A" }).error);
  assert.equal(fixture.writes, 0);
});

test("lock contention returns a retry message without partial updates", () => {
  const fixture = createFixture();
  fixture.blockLock();
  assert.match(
    fixture.request({ action: "consultar", name: "Ana A" }).error,
    /varias consultas/,
  );
  assert.equal(fixture.writes, 0);
});
