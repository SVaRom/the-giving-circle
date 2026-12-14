import { randomInt, createHash } from "node:crypto";

export const normalize = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
export function readParticipants(values) {
  const header = values.findIndex(
    (row) =>
      row.some((v) => normalize(v) === "nombre") &&
      row.some((v) => normalize(v) === "familia"),
  );
  if (header < 0)
    throw new Error("El Excel necesita columnas Nombre y Familia.");
  const nameCol = values[header].findIndex((v) => normalize(v) === "nombre");
  const familyCol = values[header].findIndex((v) => normalize(v) === "familia");
  const participants = [];
  const seen = new Set();
  values.slice(header + 1).forEach((row, offset) => {
    const name = String(row[nameCol] ?? "").trim();
    const family = String(row[familyCol] ?? "").trim();
    if (!name && !family) return;
    if (!name || !family)
      throw new Error(
        `Falta nombre o familia en la fila ${header + offset + 2}.`,
      );
    const id = createHash("sha256")
      .update(`${normalize(name)}|${normalize(family)}`)
      .digest("hex")
      .slice(0, 20);
    if (seen.has(id))
      throw new Error(
        `Hay dos registros iguales de ${name}, familia ${family}. Agrega un apellido para distinguirlos.`,
      );
    seen.add(id);
    participants.push({ id, name, family, row: header + offset + 2 });
  });
  if (participants.length < 2)
    throw new Error("Se necesitan al menos dos participantes.");
  return { participants, headerRow: header + 1 };
}
export const fingerprint = (people) =>
  createHash("sha256")
    .update(JSON.stringify(people.map((p) => [p.id, p.name, p.family]).sort()))
    .digest("hex");
const shuffle = (list) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
export function draw(people) {
  if (people.length < 3)
    throw new Error(
      "Se necesitan al menos tres participantes para evitar que dos personas se regalen mutuamente.",
    );
  const counts = new Map();
  for (const p of people)
    counts.set(normalize(p.family), (counts.get(normalize(p.family)) ?? 0) + 1);
  if (Math.max(...counts.values()) > people.length / 2)
    throw new Error(
      "No hay un sorteo válido: una familia tiene más de la mitad de participantes.",
    );
  const assignments = {};
  const usedReceivers = new Set();
  const candidates = (giver) =>
    people.filter(
      (receiver) =>
        normalize(receiver.family) !== normalize(giver.family) &&
        !usedReceivers.has(receiver.id) &&
        assignments[receiver.id] !== giver.id,
    );
  function match() {
    if (usedReceivers.size === people.length) return true;
    const remaining = shuffle(
      people.filter((p) => !Object.hasOwn(assignments, p.id)),
    )
      .map((giver) => ({ giver, options: candidates(giver) }))
      .sort((a, b) => a.options.length - b.options.length);
    const { giver, options } = remaining[0];
    for (const receiver of shuffle(options)) {
      assignments[giver.id] = receiver.id;
      usedReceivers.add(receiver.id);
      if (match()) return true;
      delete assignments[giver.id];
      usedReceivers.delete(receiver.id);
    }
    return false;
  }
  if (!match())
    throw new Error(
      "No existe un sorteo que respete las familias y evite parejas recíprocas.",
    );
  validateDraw(people, assignments);
  return assignments;
}
export function validateDraw(people, assignments) {
  const index = new Map(people.map((p) => [p.id, p]));
  if (
    Object.keys(assignments).length !== people.length ||
    new Set(Object.values(assignments)).size !== people.length
  )
    throw new Error("Sorteo incompleto o con destinatarios repetidos.");
  for (const p of people) {
    const receiver = index.get(assignments[p.id]);
    if (
      !receiver ||
      receiver.id === p.id ||
      normalize(receiver.family) === normalize(p.family)
    )
      throw new Error(
        "Sorteo inválido: hay una asignación dentro de la familia.",
      );
    if (assignments[receiver.id] === p.id)
      throw new Error("Sorteo inválido: dos personas se regalan mutuamente.");
  }
}
export function resolvePerson(people, name, family) {
  const fullMatches = people.filter(
    (p) => normalize(`${p.name} ${p.family}`) === normalize(name),
  );
  if (fullMatches.length === 1)
    return { status: "found", person: fullMatches[0] };
  const matches = people.filter((p) => normalize(p.name) === normalize(name));
  if (!matches.length) return { status: "missing" };
  if (matches.length > 1 && !family)
    return { status: "family", families: matches.map((p) => p.family) };
  const person =
    matches.length === 1
      ? matches[0]
      : matches.find((p) => normalize(p.family) === normalize(family));
  return person ? { status: "found", person } : { status: "missing" };
}
