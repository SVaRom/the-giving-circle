function configureProject() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) throw new Error('Abre este proyecto desde la hoja de cálculo.');
  const sheet = spreadsheet.getSheetByName('Intercambio');
  const participants = readParticipants_(sheet);
  validateDraw_(participants);
  const signature = drawSignature_(participants);
  const properties = PropertiesService.getScriptProperties();
  const previousSignature = properties.getProperty('DRAW_SIGNATURE');
  if (previousSignature && previousSignature !== signature) {
    throw new Error('El sorteo configurado es diferente. No se reemplazará automáticamente.');
  }
  spreadsheet.setSpreadsheetTimeZone('America/Mexico_City');
  properties.setProperties({
    SPREADSHEET_ID: spreadsheet.getId(),
    DRAW_SIGNATURE: signature,
  });
  return { configured: true, participantCount: participants.length };
}

function doGet() {
  return jsonResponse_({ mode: 'real' });
}

function doPost(event) {
  try {
    if (!event || !event.postData || event.postData.contents.length > 4096) {
      return jsonResponse_({ error: 'Solicitud inválida.' });
    }
    const request = JSON.parse(event.postData.contents);
    if (request.action === 'info') return jsonResponse_({ mode: 'real' });
    if (request.action !== 'consultar' || typeof request.name !== 'string' || request.name.length > 150) {
      return jsonResponse_({ error: 'Solicitud inválida.' });
    }
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) {
      return jsonResponse_({ error: 'Hay varias consultas en este momento. Intenta de nuevo en unos segundos.' });
    }
    try {
      return jsonResponse_(consultResult_(request));
    } finally {
      lock.releaseLock();
    }
  } catch (error) {
    console.error(error.message);
    return jsonResponse_({ error: 'No pudimos consultar tu resultado. Intenta de nuevo en unos momentos.' });
  }
}

function consultResult_(request) {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('SPREADSHEET_ID');
  const expectedSignature = properties.getProperty('DRAW_SIGNATURE');
  if (!spreadsheetId || !expectedSignature) throw new Error('El proyecto no está configurado.');
  const sheet = SpreadsheetApp.openById(spreadsheetId).getSheetByName('Intercambio');
  const participants = readParticipants_(sheet);
  validateDraw_(participants);
  if (drawSignature_(participants) !== expectedSignature) throw new Error('La asignación original cambió.');
  const match = resolveParticipant_(participants, request.name, request.family);
  if (match.status === 'family') return match;
  if (match.status === 'missing') {
    return { error: 'Revisa cómo aparece tu nombre en el mensaje de tu familia e intenta de nuevo.' };
  }
  const participant = match.participant;
  const recipient = participants.find(person => person.id === participant.recipientId);
  const repeated = participant.consulted;
  const requestId = typeof request.requestId === 'string' && /^[a-zA-Z0-9-]{1,64}$/.test(request.requestId)
    ? request.requestId : Utilities.getUuid();
  if (participant.lastRequestId !== requestId) {
    const now = new Date();
    sheet.getRange(participant.row, 8, 1, 5).setValues([[
      true, participant.firstConsultation || now, now, participant.consultations + 1, requestId,
    ]]);
    SpreadsheetApp.flush();
  }
  return {
    status: 'result',
    person: { name: participant.name, family: participant.family },
    recipient: { name: recipient.name, family: recipient.family },
    repeated,
  };
}

function readParticipants_(sheet) {
  if (!sheet) throw new Error('No se encontró la pestaña Intercambio.');
  const rowCount = sheet.getLastRow() - 1;
  if (rowCount < 3 || rowCount > 500) throw new Error('La cantidad de participantes no es válida.');
  return sheet.getRange(2, 1, rowCount, 12).getValues().map((values, index) => ({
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
    lastRequestId: String(values[11] || ''),
    row: index + 2,
  }));
}

function validateDraw_(participants) {
  const index = new Map(participants.map(person => [person.id, person]));
  const recipients = new Set(participants.map(person => person.recipientId));
  if (index.size !== participants.length || recipients.size !== participants.length) {
    throw new Error('Hay identificadores o destinatarios repetidos.');
  }
  for (const person of participants) {
    const recipient = index.get(person.recipientId);
    if (!person.id || !person.name || !person.family || !person.assigned || !recipient) {
      throw new Error('El sorteo está incompleto.');
    }
    if (normalizeIdentity_(person.family) === normalizeIdentity_(recipient.family)) {
      throw new Error('Se encontró una asignación dentro de la familia.');
    }
    if (recipient.recipientId === person.id) throw new Error('Se encontró una pareja recíproca.');
    if (person.recipientName !== recipient.name || person.recipientFamily !== recipient.family) {
      throw new Error('El nombre del destinatario no coincide con su identificador.');
    }
  }
}

function normalizeIdentity_(value) {
  return String(value || '').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function resolveParticipant_(participants, name, family) {
  const fullMatches = participants.filter(person => normalizeIdentity_(`${person.name} ${person.family}`) === normalizeIdentity_(name));
  if (fullMatches.length === 1) return { status: 'found', participant: fullMatches[0] };
  const matches = participants.filter(person => normalizeIdentity_(person.name) === normalizeIdentity_(name));
  if (!matches.length) return { status: 'missing' };
  if (matches.length > 1 && !family) return { status: 'family', families: matches.map(person => person.family) };
  const participant = matches.length === 1 ? matches[0] : matches.find(person => normalizeIdentity_(person.family) === normalizeIdentity_(family));
  return participant ? { status: 'found', participant } : { status: 'missing' };
}

function drawSignature_(participants) {
  const identity = participants.map(person => [person.id, person.name, person.family, person.recipientId]).sort();
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(identity), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

function jsonResponse_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
