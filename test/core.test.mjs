import test from "node:test";
import assert from "node:assert/strict";
import {
  readParticipants,
  draw,
  validateDraw,
  resolvePerson,
  fingerprint,
} from "../core.mjs";
const values = [
  [null, null, null],
  [null, null, null],
  [null, "Nombre", "Familia"],
  [null, "Nicolás", "Norte"],
  [null, "Nicolás", "Sur"],
  [null, "Lucía", "Norte"],
  [null, "Lucía", "Sur"],
  [null, "Elena", "López"],
];
const { participants: people } = readParticipants(values);
test("conserva filas del Excel y distingue nombre + familia", () => {
  assert.equal(people[0].row, 4);
  assert.equal(new Set(people.map((p) => p.id)).size, 5);
  assert.equal(resolvePerson(people, "nicolas").status, "family");
  assert.equal(resolvePerson(people, "NICOLAS", "sur").person.id, people[1].id);
  assert.equal(resolvePerson(people, "Lucía").status, "family");
  assert.equal(resolvePerson(people, "Elena").status, "found");
  assert.equal(
    resolvePerson(people, "Nicolás", "inexistente").status,
    "missing",
  );
});
test("500 sorteos completos sin repeticiones, autofamilia o personas sin regalo", () => {
  for (let i = 0; i < 500; i++) {
    const a = draw(people);
    validateDraw(people, a);
    assert.equal(new Set(Object.values(a)).size, people.length);
    for (const p of people) assert.notEqual(a[a[p.id]], p.id);
  }
});

test("rechaza reciprocidad aunque todos reciban una vez y sean de otra familia", () => {
  const p = readParticipants([
    ["Nombre", "Familia"],
    ["Ana", "A"],
    ["Beto", "B"],
    ["Ceci", "A"],
    ["Diego", "B"],
  ]).participants;
  const a = {
    [p[0].id]: p[1].id,
    [p[1].id]: p[0].id,
    [p[2].id]: p[3].id,
    [p[3].id]: p[2].id,
  };
  assert.throws(() => validateDraw(p, a), /mutuamente/);
  for (let i = 0; i < 100; i++) {
    const valid = draw(p);
    validateDraw(p, valid);
    for (const person of p) assert.notEqual(valid[valid[person.id]], person.id);
  }
});

test("dos participantes no permiten evitar reciprocidad; tres familias sí", () => {
  const two = readParticipants([
    ["Nombre", "Familia"],
    ["Ana", "A"],
    ["Beto", "B"],
  ]).participants;
  assert.throws(() => draw(two), /al menos tres/);
  const three = readParticipants([
    ["Nombre", "Familia"],
    ["Ana", "A"],
    ["Beto", "B"],
    ["Ceci", "C"],
  ]).participants;
  validateDraw(three, draw(three));
});
test("rechaza casos imposibles, vacíos y duplicados de la misma familia", () => {
  assert.throws(() => readParticipants([["Nombre", "Familia"]]));
  assert.throws(() =>
    readParticipants([
      ["Nombre", "Familia"],
      ["Ana", "A"],
      ["Ana", "A"],
    ]),
  );
  assert.throws(() =>
    readParticipants([
      ["Nombre", "Familia"],
      ["Ana", null],
    ]),
  );
  const p = readParticipants([
    ["Nombre", "Familia"],
    ["Ana", "A"],
    ["Beto", "A"],
    ["Ceci", "B"],
  ]).participants;
  assert.throws(() => draw(p));
});
test("rechaza resultados corruptos y conserva identificación al reordenar", () => {
  const result = draw(people);
  const bad = { ...result, [people[0].id]: people[0].id };
  assert.throws(() => validateDraw(people, bad));
  assert.equal(fingerprint(people), fingerprint([...people].reverse()));
});

test("busca nombre más familia ignorando espacios, mayúsculas y acentos", () => {
  const p = readParticipants([
    ["Nombre", "Familia"],
    ["Nicolás", "Sierra Norte"],
    ["Nicolás", "Vega Sur"],
    ["Lucía", "Ríos Este"],
  ]).participants;
  for (const query of [
    "Nicolás Sierra Norte",
    "  nicolas   sierra norte  ",
    "NÍCÓLÁS SÍÉRRÁ NÓRTÉ",
    "Nicolas\tSierra\nNorte",
  ]) {
    const result = resolvePerson(p, query);
    assert.equal(result.status, "found");
    assert.equal(result.person.id, p[0].id);
  }
  assert.equal(resolvePerson(p, "Nicolas Vega Sur").person.id, p[1].id);
  assert.equal(resolvePerson(p, "Lúcía   Ríós Ésté").person.id, p[2].id);
  assert.equal(resolvePerson(p, "Nicolas Ríos Este").status, "missing");
  assert.equal(resolvePerson(p, "Nicolás").status, "family");
});
