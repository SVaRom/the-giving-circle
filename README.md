# The Giving Circle

A small family gift exchange with a mobile-friendly Spanish interface, a fixed draw, and consultation tracking in a private Google Sheet.

Participants type the name and family supplied in their family message. The app shows their recipient's name and family, and the same result remains available on every visit. Case, accents, repeated whitespace, and leading or trailing whitespace do not affect identity matching.

```mermaid
flowchart LR
    Guest[Participant on mobile] --> Pages[GitHub Pages interface]
    Pages --> Script[Google Apps Script web app]
    Script --> Sheet[Private Google Sheet]
```

## Exchange rules

- Every participant gives exactly one gift and receives exactly one gift.
- Nobody is assigned to someone in their own family.
- Two people cannot be assigned to each other.
- Repeated first names are distinguished by family.
- Deployments, restarts, and consultations never regenerate the selected draw.

Reciprocal exchanges between families are allowed. The restriction applies to two individual people gifting each other. The random search finds a valid assignment; it does not promise a uniform distribution across all valid draws. Repeating a draw does not make it statistically fairer.

## Repository layout

| Path                      | Purpose                                                     |
| ------------------------- | ----------------------------------------------------------- |
| `public/`                 | Static interface, API client, and development configuration |
| `apps-script/`            | Google Sheets API service and Apps Script manifest          |
| `scripts/build-pages.mjs` | Builds a public-only Pages artifact                         |
| `core.mjs`                | Identity normalization, draw generation, and validation     |
| `server.mjs`, `excel.mjs` | Local Excel-based preview                                   |
| `test/`                   | Draw, API transport, and Apps Script behavior tests         |
| `AGENTS.md`               | Repository coding and data-handling conventions             |

Participant data, family messages, spreadsheet files, local consultation records, credentials, and generated deployment output are excluded from Git.

## Google Sheets schema

Use the `Intercambio` tab. Row 1 contains these headers in this exact order:

| Column | Value                               |
| ------ | ----------------------------------- |
| A      | Participant ID                      |
| B      | Nombre                              |
| C      | Familia                             |
| D      | Recipient ID                        |
| E      | Le tocó                             |
| F      | Familia del destinatario            |
| G      | Ya salió sorteado — Boolean         |
| H      | Consultó resultado — Boolean        |
| I      | Primera consulta (CDMX) — Date/time |
| J      | Última consulta (CDMX) — Date/time  |
| K      | Consultas — Number                  |
| L      | Última solicitud — Retry identifier |

Columns A, D, and L can be hidden for convenience. Hiding a column is not access control. Keep the entire spreadsheet private and share the website link with participants.

The initial selected assignment is imported once. The public web API contains no draw, reset, administration, or participant-list endpoint. Before writing a consultation, it validates the entire draw and checks its signature against the currently authorized assignment. Edits outside the administration panel cause the service to refuse the request instead of silently revealing a new recipient.

Consultation writes use a script lock. Repeated requests with the same last request identifier do not increment the counter twice. A new consultation preserves the first timestamp and updates the last timestamp and count. Dates use `America/Mexico_City`.

## Deploy the Apps Script service

1. Open the prepared spreadsheet and choose **Extensions → Apps Script**.
2. Replace `Code.gs` with `apps-script/Code.gs` from this repository.
3. Add an HTML file named `Admin` with the contents of `apps-script/Admin.html`. In **Project Settings**, enable the `appsscript.json` manifest and use `apps-script/appsscript.json`.
4. Run `configureProject` once from the script editor and authorize access to the spreadsheet. The function records the bound spreadsheet ID and the selected draw signature in Script Properties. It refuses to overwrite a different configured draw.
5. Choose **Deploy → New deployment → Web app**.
6. Set **Execute as: Me** and **Who has access: Anyone**. Only the web app is publicly callable; keep the Google Sheet private.
7. Copy the deployment URL ending in `/exec`. The `/dev` URL is for editors and must not be used on the public website.

The owner must authorize the script. The project uses spreadsheet access, the owner's email identity, and the bound Sheets sidebar. It does not expose OAuth tokens to the browser. An account or organization policy may restrict anonymous web app deployments.

To update the service, edit its code and create a new version of the same deployment. Keep Script Properties and the selected Sheet data intact. Do not rerun a draw as part of a deployment.

## Private administration panel

After configuration, reload the spreadsheet and choose **Intercambio → Administrar intercambio**. The sidebar contains two buttons:

- **Agregar participante:** adds a name and family to the `Participantes` roster. The new entry remains pending and the active draw continues working as before.
- **Resortear:** deliberately generates a new assignment using the whole roster, validates the rules, creates a `Respaldo …` copy of the active sheet, and replaces the active draw. Consultation timestamps and counts start over for the new draw.

Only the spreadsheet owner's verified signed-in email can use these actions. Anonymous website visitors cannot add participants or reshuffle through the public API. Duplicate people are rejected after case/accent/whitespace normalization. An impossible roster leaves the active draw unchanged.

The owner confirms a reshuffle in the sidebar before it runs. Repeating the same reshuffle request identifier does not generate a second draw. A deliberate new shuffle changes what existing participants will see on their next visit, so do it before announcing the exchange or let the family know that results changed. Neither action sends messages automatically.

## Publish on GitHub Pages

Requirements: Node.js 22 or later, a GitHub repository, and the deployed Apps Script `/exec` URL.

1. Create the `the-giving-circle` repository and push the source files.
2. In **Settings → Pages**, choose **GitHub Actions** as the publishing source.
3. In **Settings → Secrets and variables → Actions → Variables**, create `APPS_SCRIPT_URL` with the web app `/exec` URL. The endpoint is public configuration, not a secret token.
4. Run **Publish The Giving Circle** from Actions. Later changes to the public interface on `main` trigger the same workflow.
5. Wait for the deployment to finish, then open the Pages URL from a phone and verify a consultation against Sheets.

The build copies only explicitly listed public files into `dist/`, adds the deployment configuration, and creates `.nojekyll`. It refuses to build without a valid Apps Script deployment URL. No participant data, spreadsheet exports, server code, or Apps Script source is included in the Pages artifact.

Build locally with:

```sh
APPS_SCRIPT_URL='https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec' npm run build:pages
```

Production CSS and JavaScript include content-based versions, including module dependencies, so returning visitors receive updated assets after a deployment.

Static asset links are relative, so the interface works under a Pages project path such as `/the-giving-circle/`. Cross-origin Apps Script calls use a plain-text POST body to avoid a JSON preflight request; the response follows Google's Content Service redirect.

## Local Excel preview

The original local setup uses Node.js and the spreadsheet runtime bundled with Codex. The `node_modules` link and Excel files are intentionally not committed.

```sh
npm start
```

Open `http://127.0.0.1:3000`. Development configuration has an empty Apps Script URL, so consultations use the local API and the `Intercambio Vargas - PRUEBAS.xlsx` copy. Keep the preview process running while testing.

The local JSON state in `privado/` preserves assignments across restarts. Never delete it to fix an application error. A changed participant list is refused instead of causing an automatic reshuffle.

The chosen third mix is kept locally in `privado/sorteo-para-publicar.json` and copied to the live Google Sheet. The local `--real` mode imports this selected draw; it does not generate a replacement.

## Validation

```sh
npm test
```

Tests cover identity normalization, homonyms, valid and impossible draws, one recipient per participant, family restrictions, reciprocal-pair rejection, stable reconsultation, timestamp preservation, retry handling, lock contention, changed-draw refusal, local/remote API transport, owner-only administration, pending additions, backups, and idempotent reshuffles.

The Apps Script tests use a bounded mock of Google services. Passing them does not prove that a Google authorization, anonymous deployment, cross-origin response, or GitHub Pages deployment works. Verify those against the actual deployed services before sharing the website.

## Access model

The participant list and complete draw are never sent to the browser. Typing a known name and family is a convenience lookup, not authentication: someone who knows another participant's identity can request that person's result. Personal codes would be needed to prevent that.

## Coding conventions

Use English technical identifiers, small focused functions, and descriptive names. Comments, when needed, must be English docblocks only. Keep interface copy and family messages in Spanish. See [AGENTS.md](AGENTS.md).
