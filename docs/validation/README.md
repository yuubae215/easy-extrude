# Validation Reports

Records of SQA / QC / ADR / UX validation runs conducted upon completion of each phase.

## Index

| Date | Phase | SQA | QC | ADR | UX | Report |
|------|-------|-----|----|-----|----|--------|
| 2026-03-22 | Full repository | 12 issues (3C/2H/3M/4L) | 5 issues | 3 gaps | 7 issues | [report](2026-03-22-full-repo-validation.md), [improvement plan](2026-03-22-improvement-plan.md) |
| 2026-03-22 | BFF Phase C — ImportedMesh thin-client entity | 3 issues (0C/0H/2M/1L) | 3 issues | ADR-018 recommended | 2 issues | [report](2026-03-22-phase-c.md) |

## How to add a new report

1. Run `/sqa`, `/qc`, `/adr-validate` after completing a feature phase.
2. Create `docs/validation/YYYY-MM-DD-<phase>.md` with findings.
3. Add a row to the index table above.
