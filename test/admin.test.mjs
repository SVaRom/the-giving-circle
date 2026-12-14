import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import vm from "node:vm";
import { createHash, randomUUID } from "node:crypto";

const source = await fs.readFile(
  new URL("../apps-script/Code.gs", import.meta.url),
  "utf8",
);

function createAdministrationFixture() {
  const sheets = new Map();
  const properties = new Map();
  let activeEmail = "owner@example.com";
  let lockHeld = false;
  function createSheet(name, values = []) {
    const rows = values.map((row) => [...row]);
    const sheet = {
      rows,
      name,
      getLastRow: () => rows.length,
      getRange(row, column, height, width) {
        return {
          getValues: () =>
            Array.from({ length: height }, (_, index) =>
              Array.from(
                { length: width },
                (_, offset) =>
                  rows[row - 1 + index]?.[column - 1 + offset] ?? "",
              ),
            ),
          setValues(values) {
            assert.equal(lockHeld, true);
            values.forEach((cells, index) => {
              rows[row - 1 + index] ||= [];
              cells.forEach((value, offset) => {
                rows[row - 1 + index][column - 1 + offset] = value;
              });
            });
            return this;
          },
          setNumberFormat() {
            return this;
          },
          copyFormatToRange() {},
          setDataValidation() {
            return this;
          },
          createFilter() {
            return this;
          },
        };
      },
      appendRow(values) {
        assert.equal(lockHeld, true);
        rows.push([...values]);
      },
      setFrozenRows() {},
      hideColumns() {},
      setColumnWidth() {},
      setRowHeights() {},
      getFilter: () => ({ remove() {} }),
      copyTo: () => createSheet(`Copy ${randomUUID()}`, rows),
      setName(nextName) {
        sheets.delete(sheet.name);
        sheet.name = nextName;
        sheets.set(nextName, sheet);
        return sheet;
      },
    };
    sheets.set(name, sheet);
    return sheet;
  }
  const activeSheet = createSheet("Intercambio", [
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
  ]);
  const spreadsheet = {
    getId: () => "sheet-id",
    getOwner: () => ({ getEmail: () => "owner@example.com" }),
    getSheetByName: (name) => sheets.get(name),
    insertSheet: (name) => createSheet(name),
    setSpreadsheetTimeZone() {},
  };
  const context = vm.createContext({
    console: { error() {} },
    Session: { getActiveUser: () => ({ getEmail: () => activeEmail }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      openById: () => spreadsheet,
      flush() {},
      newDataValidation: () => ({
        requireCheckbox() {
          return this;
        },
        build() {
          return {};
        },
      }),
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
          lockHeld = true;
          return true;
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
      getUuid: randomUUID,
    },
  });
  vm.runInContext(source, context);
  context.configureProject();
  return {
    context,
    sheets,
    activeSheet,
    properties,
    useEmail(email) {
      activeEmail = email;
    },
  };
}

test("adding a pending participant does not change the active assignments", () => {
  const fixture = createAdministrationFixture();
  const before = JSON.stringify(fixture.activeSheet.rows);
  const summary = fixture.context.addParticipant({
    name: "  Eva  ",
    family: "  C ",
  });
  assert.equal(summary.activeCount, 4);
  assert.equal(summary.pendingCount, 1);
  assert.equal(JSON.stringify(fixture.activeSheet.rows), before);
  assert.equal(fixture.sheets.get("Participantes").rows.at(-1)[1], "Eva");
  assert.throws(
    () => fixture.context.addParticipant({ name: "Évá", family: "C" }),
    /ya está/,
  );
});

test("a deliberate reshuffle includes pending people, saves a backup and resets consultations", () => {
  const fixture = createAdministrationFixture();
  fixture.activeSheet.rows[1].splice(
    7,
    5,
    true,
    new Date(),
    new Date(),
    2,
    "old-request",
  );
  const before = JSON.stringify(fixture.activeSheet.rows);
  fixture.context.addParticipant({ name: "Eva", family: "C" });
  const summary = fixture.context.reshuffleExchange("reshuffle-1");
  assert.equal(summary.activeCount, 5);
  assert.equal(summary.pendingCount, 0);
  assert.equal(
    JSON.stringify(fixture.sheets.get(summary.backupName).rows),
    before,
  );
  assert.ok(
    fixture.activeSheet.rows
      .slice(1)
      .every((row) => row[7] === false && row[10] === 0),
  );
  const current = fixture.context.readParticipants_(fixture.activeSheet);
  fixture.context.validateDraw_(current);
  assert.equal(
    fixture.properties.get("DRAW_SIGNATURE"),
    fixture.context.drawSignature_(current),
  );
  const saved = JSON.stringify(fixture.activeSheet.rows);
  fixture.context.reshuffleExchange("reshuffle-1");
  assert.equal(JSON.stringify(fixture.activeSheet.rows), saved);
});

test("anonymous users and another signed-in account cannot administer the exchange", () => {
  const fixture = createAdministrationFixture();
  const before = JSON.stringify(fixture.activeSheet.rows);
  for (const email of ["", "another@example.com"]) {
    fixture.useEmail(email);
    assert.throws(
      () => fixture.context.addParticipant({ name: "Eva", family: "C" }),
      /administradora/,
    );
    assert.throws(
      () => fixture.context.reshuffleExchange("request"),
      /administradora/,
    );
    assert.throws(
      () => fixture.context.getAdministrationSummary(),
      /administradora/,
    );
    assert.throws(() => fixture.context.configureProject(), /propietaria/);
  }
  assert.equal(JSON.stringify(fixture.activeSheet.rows), before);
});

test("an impossible pending family count cannot replace the active draw", () => {
  const fixture = createAdministrationFixture();
  const before = JSON.stringify(fixture.activeSheet.rows);
  fixture.context.addParticipant({ name: "Eva", family: "A" });
  assert.throws(
    () => fixture.context.reshuffleExchange("reshuffle-1"),
    /mitad/,
  );
  assert.equal(JSON.stringify(fixture.activeSheet.rows), before);
  assert.equal(
    [...fixture.sheets.keys()].filter((name) => name.startsWith("Respaldo "))
      .length,
    0,
  );
});

test("the Apps Script generator obeys the exchange rules across 200 draws", () => {
  const fixture = createAdministrationFixture();
  const people = fixture.context.readParticipants_(fixture.activeSheet);
  for (let iteration = 0; iteration < 200; iteration++) {
    const assignments = fixture.context.generateAssignments_(people);
    assert.equal(new Set(Object.values(assignments)).size, people.length);
    for (const person of people) {
      const recipient = people.find(
        (candidate) => candidate.id === assignments[person.id],
      );
      assert.notEqual(recipient.family, person.family);
      assert.notEqual(assignments[recipient.id], person.id);
    }
  }
});
