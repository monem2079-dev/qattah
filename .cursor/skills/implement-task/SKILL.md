---
name: implement-task
description: Implements a planned TXXX task in this repository. Use when the user asks to implement a task, build a TXXX task, start coding a planned task, or mark a task In Progress or Done. Starts only when Open Questions is 0 and dependencies are Done, builds bottom-up, runs lint, typecheck, and tests, then marks the task Done.
---

# Implement task

An implement-task skill: only start when Open Questions = 0 and dependencies are Done; mark In Progress; build bottom-up; run lint, typecheck and tests; mark Done.

## Start gates

If the user does not name the TXXX task, ask which task to implement and stop.

Read `tasks/TXXX.md` before any code change.

Do not start unless all of these are true:

1. The task is in What / Why / How form.
2. Open Questions = 0.
3. Every dependency is Done.

If the task still uses Goal / Scope / Acceptance, stop. Ask the user to groom it first. Do not implement T001–T021 until they are groomed into What / Why / How with Open Questions = 0.

Open Questions = 0 when the task has no `## Open Questions` section, or that section is empty. If any open question remains, ask the user and stop.

Dependencies are the TXXX ids under `## Depends on`. If that section is missing, ask which tasks must be Done first and stop. A dependency is Done only when that task file's `## Status` is `Done`. If any dependency is not Done, stop and name the unfinished tasks.

## Sources to read first

After the gates pass, read:

1. The named `tasks/TXXX.md`
2. Every dependency task
3. `engineering/architecture.md`
4. `engineering/database.md`
5. Every file in `PRDs/`
6. Every file in `TDRs/`
7. The current code the task will change

Implement only what the task's What, Why, and How state. Do not add unstated behavior.

## Mark In Progress

When the gates pass, set the task file status before writing code:

```markdown
## Status

In Progress
```

Keep Status on the task file only. Do not put status on `tasks/README.md`.

## Build bottom-up

Build from the lowest layer the task needs, then move up:

1. Prisma schema and migrations
2. Repositories
3. Services
4. Controllers
5. Tests for the layers this task adds or changes

Follow `engineering/architecture.md`:

- Only repositories talk to Prisma
- Services call repositories and do not call other services
- Controllers call one service and do not call a repository

Do not start at the controller. Do not skip a lower layer the task needs.

If implementation uncovers a new question, add it under `## Open Questions`, ask the user, and stop. Leave Status as `In Progress`. Do not guess.

## Lint, typecheck, and tests

When the code for the task is written, run lint, typecheck, and tests.

Use the project's scripts for those three checks. If a script is missing, add it only when the task itself is the project scaffold. Otherwise stop and report the missing script.

If lint, typecheck, or tests fail, fix the failure and run all three again. Do not mark Done while any of the three fails.

## Mark Done

Mark Done only after lint, typecheck, and tests pass.

Set the task file status to:

```markdown
## Status

Done
```

Do not mark Done if Open Questions is no longer 0, a dependency is no longer Done, or any required check failed.
