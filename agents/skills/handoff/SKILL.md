---
name: handoff
description: Update HANDOFF.md and docs/BACKLOG.md to cleanly close the current session.
---

Update `docs/BACKLOG.md` by checking off only what has been verified and approved.
Then **overwrite** `HANDOFF.md` with at most 40 lines using this structure:

# Handoff

- **Last completed slice:** <ID and name>
- **Commit:** <short hash and message, or "pending">
- **Current state:** <what works; if anything is incomplete or failing, state it explicitly>
- **Decisions made:** <technical decisions or deviations from SPEC.md the next session needs to know>
- **Exact next step:** <next slice ID and starting point>
- **Relevant files:** <2 to 5 paths to get started without scanning the whole repo>
