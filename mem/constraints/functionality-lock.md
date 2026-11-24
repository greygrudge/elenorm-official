---
name: Functionality lock (2026-07-18)
description: All existing features/functions are locked; require explicit user permission before touching, and verify no regressions after
type: constraint
---

As of 2026-07-18, every existing feature and function in ELENORM is LOCKED.

Rules:

- Do NOT modify, refactor, or "improve" any existing working functionality unless the user explicitly asks for that specific change.
- If a requested change would touch shared/adjacent code that powers other features, PAUSE and ask the user for explicit permission before editing it, naming exactly what will be touched.
- After any edit that touches locked code, verify (typecheck + trace the affected flows) that nothing dependent on it is broken before finishing the turn.
- Bug fixes are allowed only for the exact bug the user reported; do not bundle unrelated "while I'm here" changes.
- Global/behavioral/UI-wide sweeps ("improve globally", "optimize everything") are NOT blanket authorization to touch locked features — still confirm scope first.

Why: repeated regressions from unrequested edits (Quick View break, search permission toast, notifications route, etc.).
