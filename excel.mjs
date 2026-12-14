import fs from "node:fs/promises";
import { FileBlob, SpreadsheetFile } from "@oai/artifact-tool";
import { readParticipants, fingerprint } from "./core.mjs";

export async function loadExcel(file) {
  const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(file));
  const sheet = workbook.worksheets.getItemAt(0);
  return {
    workbook,
    sheet,
    ...readParticipants(sheet.getRange("A1:Z1000").values),
  };
}
export async function renderExcel(file, output, range) {
  const { workbook, sheet } = await loadExcel(file);
  const png = await workbook.render({
    sheetName: sheet.name,
    range,
    scale: 1.5,
    format: "png",
  });
  await fs.writeFile(output, new Uint8Array(await png.arrayBuffer()));
}
function excelDate(iso) {
  if (!iso) return null;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Mexico_City",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  );
  return (
    Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) /
      86400000 +
    25569
  );
}
export async function syncExcel(file, state) {
  const { workbook, sheet, participants, headerRow } = await loadExcel(file);
  if (fingerprint(participants) !== state.fingerprint)
    throw new Error(
      "La lista de participantes cambió; se conserva el sorteo existente.",
    );
  const index = new Map(state.participants.map((p) => [p.id, p]));
  const header = sheet.getRange(`D${headerRow}:J${headerRow}`);
  header.values = [
    [
      "Le tocó",
      "Familia de destinatario",
      "Ya salió sorteado",
      "Consultó resultado",
      "Primera consulta (CDMX)",
      "Última consulta (CDMX)",
      "Consultas",
    ],
  ];
  header.format = {
    fill: "#173E35",
    font: { name: "Calibri", size: 11, bold: true, color: "#FFFFFF" },
    wrapText: true,
    verticalAlignment: "center",
    horizontalAlignment: "center",
    rowHeight: 34,
  };
  for (const person of participants) {
    const target = index.get(state.assignments[person.id]);
    if (!target)
      throw new Error(
        "El Excel cambió. No se sobrescribirá el sorteo guardado.",
      );
    const visit = state.visits[person.id];
    const row = sheet.getRange(`D${person.row}:J${person.row}`);
    row.values = [
      [
        target.name,
        target.family,
        "Sí",
        visit ? "Sí" : "No",
        excelDate(visit?.first),
        excelDate(visit?.last),
        visit?.count ?? 0,
      ],
    ];
    row.format.font = { name: "Calibri", size: 11 };
    row.format.verticalAlignment = "center";
    row.format.rowHeight = 22;
    sheet
      .getRange(`H${person.row}:I${person.row}`)
      .setNumberFormat("dd/mm/yyyy hh:mm:ss");
  }
  sheet.getRange(
    `D${headerRow}:E${participants.at(-1).row}`,
  ).format.columnWidth = 25;
  sheet.getRange(
    `F${headerRow}:G${participants.at(-1).row}`,
  ).format.columnWidth = 22;
  sheet.getRange(
    `H${headerRow}:I${participants.at(-1).row}`,
  ).format.columnWidth = 28;
  sheet.getRange(
    `J${headerRow}:J${participants.at(-1).row}`,
  ).format.columnWidth = 12;
  workbook.recalculate();
  const temp = `${file}.pending.xlsx`;
  await (await SpreadsheetFile.exportXlsx(workbook)).save(temp);
  await fs.rename(temp, file);
}
