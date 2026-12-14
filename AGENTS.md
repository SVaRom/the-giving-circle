# Repository rules

- Write variables, functions, classes, modules, and other technical identifiers in English.
- Write code comments in English and only as docblocks (`/** ... */`). Do not add inline or single-line comments.
- Prefer code that explains its intent through descriptive names and small, focused functions. Add a docblock only when it explains a non-obvious reason or contract.
- Keep the family-facing interface and messages in Spanish.
- Preserve the selected draw. Viewing results, restarting services, and deploying must never reshuffle assignments.
- A deliberate reshuffle is allowed only through the owner-authenticated Sheets administration panel. Keep pending participants separate from the active draw and back up the active sheet before replacement.
- Validate one giver and one recipient per participant, no assignments within a family, and no reciprocal person-to-person pairs.
- Normalize identity matching consistently: ignore case, diacritics, repeated whitespace, and leading/trailing whitespace.
- Keep participant names, family messages, spreadsheet exports, assignments, logs, and credentials out of Git and the Pages artifact.
- Keep Google Sheets private. The public API may reveal only the requested person's result and must never return the participant list or the full draw.
- Use bounded sheet reads, lock consultation writes, and preserve the first consultation timestamp.
- Run the relevant Node tests and the public-package checks before publishing. Verify external deployments separately from local tests.
- Prefer native platform capabilities and a small dependency surface. Keep build and runtime configuration documented in README.md.
