function configureProject() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet)
    throw new Error("Abre este proyecto desde la hoja de cálculo.");
  const administratorEmail = Session.getActiveUser().getEmail();
  if (
    !administratorEmail ||
    administratorEmail !== spreadsheet.getOwner().getEmail()
  ) {
    throw new Error(
      "Configura el proyecto con la cuenta propietaria de la hoja.",
    );
  }
  const sheet = spreadsheet.getSheetByName("Intercambio");
  const participants = readParticipants_(sheet);
  validateDraw_(participants);
  const signature = drawSignature_(participants);
  const properties = PropertiesService.getScriptProperties();
  const previousSignature = properties.getProperty("DRAW_SIGNATURE");
  if (previousSignature && previousSignature !== signature) {
    throw new Error(
      "El sorteo configurado es diferente. No se reemplazará automáticamente.",
    );
  }
  spreadsheet.setSpreadsheetTimeZone("America/Mexico_City");
  properties.setProperties({
    SPREADSHEET_ID: spreadsheet.getId(),
    DRAW_SIGNATURE: signature,
    ADMINISTRATOR_EMAIL: administratorEmail,
  });
  return { configured: true, participantCount: participants.length };
}

function doGet() {
  return jsonResponse_({ mode: "real" });
}

function doPost(event) {
  try {
    if (!event || !event.postData || event.postData.contents.length > 4096) {
      return jsonResponse_({ error: "Solicitud inválida." });
    }
    const request = JSON.parse(event.postData.contents);
    if (request.action === "info") return jsonResponse_({ mode: "real" });
    if (
      request.action !== "consultar" ||
      typeof request.name !== "string" ||
      request.name.length > 150
    ) {
      return jsonResponse_({ error: "Solicitud inválida." });
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) {
      return jsonResponse_({
        error:
          "Hay varias consultas en este momento. Intenta de nuevo en unos segundos.",
      });
    }
    try {
      return jsonResponse_(consultResult_(request));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error(error.message);
    return jsonResponse_({
      error:
        "No pudimos consultar tu resultado. Intenta de nuevo en unos momentos.",
    });
  }
}

function consultResult_(request) {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty("SPREADSHEET_ID");
  const expectedSignature = properties.getProperty("DRAW_SIGNATURE");
  if (!spreadsheetId || !expectedSignature)
    throw new Error("El proyecto no está configurado.");
  const sheet =
    SpreadsheetApp.openById(spreadsheetId).getSheetByName("Intercambio");
  const participants = readParticipants_(sheet);
  validateDraw_(participants);
  if (drawSignature_(participants) !== expectedSignature)
    throw new Error("La asignación original cambió.");
  const match = resolveParticipant_(participants, request.name, request.family);
  if (match.status === "family") return match;
  if (match.status === "missing") {
    return {
      error:
        "Revisa cómo aparece tu nombre en el mensaje de tu familia e intenta de nuevo.",
    };
  }
  const participant = match.participant;
  const recipient = participants.find(
    (person) => person.id === participant.recipientId,
  );
  const repeated = participant.consulted;
  const requestId =
    typeof request.requestId === "string" &&
    /^[a-zA-Z0-9-]{1,64}$/.test(request.requestId)
      ? request.requestId
      : Utilities.getUuid();
  if (participant.lastRequestId !== requestId) {
    const now = new Date();
    sheet
      .getRange(participant.row, 8, 1, 5)
      .setValues([
        [
          true,
          participant.firstConsultation || now,
          now,
          participant.consultations + 1,
          requestId,
        ],
      ]);
    SpreadsheetApp.flush();
  }
  return {
    status: "result",
    person: { name: participant.name, family: participant.family },
    recipient: { name: recipient.name, family: recipient.family },
    repeated,
  };
}

function readParticipants_(sheet) {
  if (!sheet) throw new Error("No se encontró la pestaña Intercambio.");
  const rowCount = sheet.getLastRow() - 1;
  if (rowCount < 3 || rowCount > 500)
    throw new Error("La cantidad de participantes no es válida.");
  return sheet
    .getRange(2, 1, rowCount, 12)
    .getValues()
    .map((values, index) => ({
      id: String(values[0]),
      name: String(values[1]),
      family: String(values[2]),
      recipientId: String(values[3]),
      recipientName: String(values[4]),
      recipientFamily: String(values[5]),
      assigned: values[6] === true,
      consulted: values[7] === true,
      firstConsultation: values[8],
      consultations: Number(values[10]) || 0,
      lastRequestId: String(values[11] || ""),
      row: index + 2,
    }));
}

function validateDraw_(participants) {
  const index = new Map(participants.map((person) => [person.id, person]));
  const recipients = new Set(participants.map((person) => person.recipientId));
  if (
    index.size !== participants.length ||
    recipients.size !== participants.length
  ) {
    throw new Error("Hay identificadores o destinatarios repetidos.");
  }
  for (const person of participants) {
    const recipient = index.get(person.recipientId);
    if (
      !person.id ||
      !person.name ||
      !person.family ||
      !person.assigned ||
      !recipient
    ) {
      throw new Error("El sorteo está incompleto.");
    }
    if (
      normalizeIdentity_(person.family) === normalizeIdentity_(recipient.family)
    ) {
      throw new Error("Se encontró una asignación dentro de la familia.");
    }
    if (recipient.recipientId === person.id)
      throw new Error("Se encontró una pareja recíproca.");
    if (
      person.recipientName !== recipient.name ||
      person.recipientFamily !== recipient.family
    ) {
      throw new Error(
        "El nombre del destinatario no coincide con su identificador.",
      );
    }
  }
}

function normalizeIdentity_(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function resolveParticipant_(participants, name, family) {
  const fullMatches = participants.filter(
    (person) =>
      normalizeIdentity_(`${person.name} ${person.family}`) ===
      normalizeIdentity_(name),
  );
  if (fullMatches.length === 1)
    return { status: "found", participant: fullMatches[0] };
  const matches = participants.filter(
    (person) => normalizeIdentity_(person.name) === normalizeIdentity_(name),
  );
  if (!matches.length) return { status: "missing" };
  if (matches.length > 1 && !family)
    return {
      status: "family",
      families: matches.map((person) => person.family),
    };
  const participant =
    matches.length === 1
      ? matches[0]
      : matches.find(
          (person) =>
            normalizeIdentity_(person.family) === normalizeIdentity_(family),
        );
  return participant ? { status: "found", participant } : { status: "missing" };
}

function drawSignature_(participants) {
  const identity = participants
    .map((person) => [
      person.id,
      person.name,
      person.family,
      person.recipientId,
    ])
    .sort();
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify(identity),
    Utilities.Charset.UTF_8,
  );
  return Utilities.base64Encode(bytes);
}

function jsonResponse_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(
    ContentService.MimeType.JSON,
  );
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Intercambio")
    .addItem("Administrar intercambio", "openAdminPanel")
    .addToUi();
}

function openAdminPanel() {
  assertAdministrator_();
  SpreadsheetApp.getUi().showSidebar(
    HtmlService.createHtmlOutputFromFile("Admin").setTitle(
      "Administrar intercambio",
    ),
  );
}

function assertAdministrator_() {
  const administratorEmail =
    PropertiesService.getScriptProperties().getProperty("ADMINISTRATOR_EMAIL");
  const activeEmail = Session.getActiveUser().getEmail();
  if (
    !administratorEmail ||
    !activeEmail ||
    activeEmail !== administratorEmail
  ) {
    throw new Error(
      "Este panel está disponible solo para la cuenta administradora.",
    );
  }
}

function withAdministrationLock_(operation) {
  assertAdministrator_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000))
    throw new Error("Hay otra operación en curso. Intenta de nuevo.");
  try {
    const spreadsheetId =
      PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
    return operation(SpreadsheetApp.openById(spreadsheetId));
  } finally {
    lock.releaseLock();
  }
}

function getRoster_(spreadsheet) {
  let sheet = spreadsheet.getSheetByName("Participantes");
  if (!sheet) {
    const activeParticipants = readParticipants_(
      spreadsheet.getSheetByName("Intercambio"),
    );
    sheet = spreadsheet.insertSheet("Participantes");
    const rows = [
      ["Participant ID", "Nombre", "Familia"],
      ...activeParticipants.map((person) => [
        person.id,
        person.name,
        person.family,
      ]),
    ];
    sheet.getRange(1, 1, rows.length, 3).setValues(rows);
    sheet.setFrozenRows(1);
    sheet.hideColumns(1);
    sheet.setColumnWidth(2, 160);
    sheet.setColumnWidth(3, 220);
  }
  const count = sheet.getLastRow() - 1;
  const participants =
    count > 0
      ? sheet
          .getRange(2, 1, count, 3)
          .getValues()
          .map((values) => ({
            id: String(values[0]),
            name: String(values[1]),
            family: String(values[2]),
          }))
      : [];
  const identities = new Set(
    participants.map((person) =>
      normalizeIdentity_(`${person.name} ${person.family}`),
    ),
  );
  if (
    participants.some(
      (person) => !person.id || !person.name.trim() || !person.family.trim(),
    ) ||
    new Set(participants.map((person) => person.id)).size !==
      participants.length ||
    identities.size !== participants.length
  ) {
    throw new Error(
      "La lista de participantes tiene campos vacíos o registros duplicados.",
    );
  }
  return { sheet, participants };
}

function administrationSummary_(spreadsheet) {
  const activeParticipants = readParticipants_(
    spreadsheet.getSheetByName("Intercambio"),
  );
  const activeIds = new Set(activeParticipants.map((person) => person.id));
  const { participants } = getRoster_(spreadsheet);
  return {
    activeCount: activeParticipants.length,
    pendingCount: participants.filter((person) => !activeIds.has(person.id))
      .length,
    participantCount: participants.length,
  };
}

function getAdministrationSummary() {
  return withAdministrationLock_(administrationSummary_);
}

function addParticipant(request) {
  return withAdministrationLock_((spreadsheet) => {
    if (
      !request ||
      typeof request.name !== "string" ||
      typeof request.family !== "string"
    ) {
      throw new Error("Escribe el nombre y la familia.");
    }
    const name = request.name.trim().replace(/\s+/g, " ");
    const family = request.family.trim().replace(/\s+/g, " ");
    if (!name || !family || name.length > 80 || family.length > 120)
      throw new Error("Revisa el nombre y la familia.");
    const { sheet, participants } = getRoster_(spreadsheet);
    if (participants.length >= 500)
      throw new Error("La lista alcanzó el máximo de 500 participantes.");
    if (
      participants.some(
        (person) =>
          normalizeIdentity_(person.name) === normalizeIdentity_(name) &&
          normalizeIdentity_(person.family) === normalizeIdentity_(family),
      )
    ) {
      throw new Error("Esa persona ya está en la lista de esa familia.");
    }
    sheet.appendRow([Utilities.getUuid(), name, family]);
    SpreadsheetApp.flush();
    return administrationSummary_(spreadsheet);
  });
}

function reshuffleExchange(requestId) {
  return withAdministrationLock_((spreadsheet) => {
    if (
      typeof requestId !== "string" ||
      !/^[a-zA-Z0-9-]{1,64}$/.test(requestId)
    )
      throw new Error("Solicitud inválida.");
    const properties = PropertiesService.getScriptProperties();
    if (properties.getProperty("LAST_RESHUFFLE_REQUEST") === requestId)
      return administrationSummary_(spreadsheet);
    const sheet = spreadsheet.getSheetByName("Intercambio");
    const activeParticipants = readParticipants_(sheet);
    validateDraw_(activeParticipants);
    if (
      drawSignature_(activeParticipants) !==
      properties.getProperty("DRAW_SIGNATURE")
    ) {
      throw new Error(
        "El sorteo activo fue modificado fuera del panel. Revisa la hoja antes de resortear.",
      );
    }
    const { participants } = getRoster_(spreadsheet);
    const activeIds = new Set(activeParticipants.map((person) => person.id));
    if (
      activeParticipants.some(
        (person) =>
          !participants.some((candidate) => candidate.id === person.id),
      )
    ) {
      throw new Error(
        "Faltan participantes del sorteo activo en la lista. No se quitarán automáticamente.",
      );
    }
    let assignments;
    let changed = false;
    for (let attempt = 0; attempt < 32 && !changed; attempt++) {
      assignments = generateAssignments_(participants);
      changed = participants.some(
        (person) =>
          !activeIds.has(person.id) ||
          assignments[person.id] !==
            activeParticipants.find((active) => active.id === person.id)
              .recipientId,
      );
    }
    if (!changed)
      throw new Error("No se encontró un reparto diferente. Intenta de nuevo.");
    const index = new Map(participants.map((person) => [person.id, person]));
    const nextParticipants = participants.map((person) => {
      const recipient = index.get(assignments[person.id]);
      return {
        ...person,
        recipientId: recipient.id,
        recipientName: recipient.name,
        recipientFamily: recipient.family,
        assigned: true,
      };
    });
    validateDraw_(nextParticipants);
    const backupName = `Respaldo ${new Date().toISOString().slice(0, 19).replace(/:/g, "-")} ${Utilities.getUuid().slice(0, 4)}`;
    sheet.copyTo(spreadsheet).setName(backupName);
    const rows = nextParticipants.map((person) => [
      person.id,
      person.name,
      person.family,
      person.recipientId,
      person.recipientName,
      person.recipientFamily,
      true,
      false,
      "",
      "",
      0,
      "",
    ]);
    sheet.getRange(2, 1, rows.length, 12).setValues(rows);
    sheet
      .getRange(2, 1, 1, 12)
      .copyFormatToRange(sheet, 1, 12, 2, rows.length + 1);
    sheet
      .getRange(2, 7, rows.length, 2)
      .setDataValidation(
        SpreadsheetApp.newDataValidation().requireCheckbox().build(),
      );
    sheet.getRange(2, 9, rows.length, 2).setNumberFormat("dd/mm/yyyy hh:mm:ss");
    sheet.setRowHeights(2, rows.length, 28);
    const filter = sheet.getFilter();
    if (filter) filter.remove();
    sheet.getRange(1, 1, rows.length + 1, 12).createFilter();
    SpreadsheetApp.flush();
    properties.setProperties({
      DRAW_SIGNATURE: drawSignature_(nextParticipants),
      LAST_RESHUFFLE_REQUEST: requestId,
    });
    return { ...administrationSummary_(spreadsheet), backupName };
  });
}

function generateAssignments_(participants) {
  if (participants.length < 3)
    throw new Error("Se necesitan al menos tres participantes.");
  const families = new Map();
  for (const person of participants) {
    const family = normalizeIdentity_(person.family);
    families.set(family, (families.get(family) || 0) + 1);
  }
  if (Math.max(...families.values()) > participants.length / 2) {
    throw new Error(
      "Una familia tiene más de la mitad de participantes. No es posible respetar las reglas.",
    );
  }
  const assignments = {};
  const usedRecipients = new Set();
  function match() {
    if (usedRecipients.size === participants.length) return true;
    const remaining = shuffleParticipants_(
      participants.filter(
        (person) =>
          !Object.prototype.hasOwnProperty.call(assignments, person.id),
      ),
    )
      .map((giver) => ({
        giver,
        recipients: participants.filter(
          (recipient) =>
            normalizeIdentity_(recipient.family) !==
              normalizeIdentity_(giver.family) &&
            !usedRecipients.has(recipient.id) &&
            assignments[recipient.id] !== giver.id,
        ),
      }))
      .sort((left, right) => left.recipients.length - right.recipients.length);
    const { giver, recipients } = remaining[0];
    for (const recipient of shuffleParticipants_(recipients)) {
      assignments[giver.id] = recipient.id;
      usedRecipients.add(recipient.id);
      if (match()) return true;
      delete assignments[giver.id];
      usedRecipients.delete(recipient.id);
    }
    return false;
  }
  if (!match())
    throw new Error(
      "No existe un sorteo válido con esta lista y estas reglas.",
    );
  return assignments;
}

function shuffleParticipants_(participants) {
  const shuffled = [...participants];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [
      shuffled[randomIndex],
      shuffled[index],
    ];
  }
  return shuffled;
}
