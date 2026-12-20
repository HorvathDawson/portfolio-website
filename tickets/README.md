# Tickets

Markdown tickets for this site. The garage's tickets (`A40-NNN-…`, `GAR-NNN-…`) moved with it to the private garage repo (github.com/HorvathDawson/garage) in December 2026; `FUT-NNN-…` tickets stay here. Not published to the site.

## Workflow

```
todo → in-progress → review → done
                 ↖ (fails review) ↙
```

1. **todo**: written, not started.
2. **in-progress**: someone is working on it. Put your name in `owner`.
3. **review**: the implementer thinks every acceptance box is ticked. Hand it to someone else.
4. **done**: a reviewer who did **not** implement it has checked every acceptance criterion and filled in **Verification**. If any check fails, set it back to `in-progress` with a note.

`blocked` can be used at any stage; say what it is waiting on in `blocked_by`.

## Rules

- Acceptance criteria are checkable facts ("`npm run build` passes", "rear track reads 1340 mm in every post"), not intentions.
- A ticket touches the files it lists. If it needs others, note it in the ticket.
- The Verification section records what was actually run or read, with the result. "Looks good" is not verification.

## Template

```markdown
---
id: FUT-NNN
title: Short title
status: todo        # todo | in-progress | review | done | blocked
owner:              # who is implementing
reviewer:           # who verifies (not the owner)
blocked_by:         # ticket ids or an owner decision
---

## Why
One or two sentences.

## Files
- path/to/file

## Acceptance criteria
- [ ] Checkable fact
- [ ] Checkable fact

## Notes
Implementation notes, decisions, links.

## Verification
_Filled by the reviewer: what was checked, how, and the result._
```

## Index

| Id | Title | Status |
|---|---|---|
| [FUT-001](./FUT-001-stl-art-pipeline.md) | Future: 3D scans → stylised spinning art and printable models | idea |
