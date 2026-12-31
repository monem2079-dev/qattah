---
name: groom-task
description: Grooms stale implementation tasks in this repository. Use when the user asks to groom a task, refresh a stale TXXX task, re-check a planned task against the current code, PRDs, TDRs, or prerequisites, or rewrite an outdated task. Analyses current logic and codebase impact, flags every drift, asks questions, then rewrites the task in What/Why/How form.
---

# Groom task

A groom-task skill for stale tasks: analyse the current logic and impact on the codebase, flag every drift from the code, PRDs, TDRs and prerequisites, ask questions, then rewrite the task.

## When a task is stale

Treat a task as stale when the user asks to groom it, or when its logic, scope, sources, or prerequisites no longer match the current code, PRDs, TDRs, architecture, database design, or earlier tasks.

If the user does not name the TXXX task, ask which task to groom and stop.

## Sources to read first

Before analysing, read:

1. The named `tasks/TXXX.md`
2. `tasks/README.md` if it exists
3. Every prerequisite task named by the stale task, and every earlier task the work depends on
4. `engineering/architecture.md`
5. `engineering/database.md`
6. Every file in `PRDs/`
7. Every file in `TDRs/`
8. The current application code that the task would touch or that already implements related behavior

If there is no application code yet, say so and continue the drift check against the design documents and prerequisite tasks.

## Analyse

Analyse the current logic in the task: what it asks for, why, how, and which files or layers it would change.

Then analyse impact on the codebase: controllers, services, repositories, Prisma schema, migrations, tests, and any later TXXX tasks that depend on this one.

## Flag drift

Flag every drift. Do not skip a mismatch because it looks small.

Check the task against:

- The code
- The PRDs
- The TDRs
- The prerequisites

Also flag drift from `engineering/architecture.md` and `engineering/database.md` when the task's logic or impact no longer matches those documents.

A drift is any place where the task, the code, a PRD, a TDR, or a prerequisite disagree on behavior, data, layering, versions, endpoints, or order of work.

Present the drift list to the user before rewriting. Name the task statement and the source it drifted from.

## Questions

Ask questions about every drift and every unclear rewrite choice.

Do not rewrite the task until the user answers. Do not fill gaps with assumptions.

If a TDR or PRD decision must change, follow the plan-tasks rule: apply the needed updates so no TDR or PRD becomes stale. If the replacement decision is not stated, ask.

## Rewrite

After the questions are answered, rewrite the same `tasks/TXXX.md`. Keep the same TXXX index.

Rewrite in What, Why, How sequence. Never put assumptions in the rewritten task.

Use this structure, in this order:

```markdown
# TXXX — Short title

## Status

Todo

Keep `In Progress` or `Done` if the task file already has that status.

## Depends on

- TYYY

Keep the current dependencies unless grooming shows they changed. Use `None` when the task has no dependencies.

## What

What this task delivers after grooming.

## Why

Why this task still exists, taken from the answered questions and current requirements.

## How

How to do the work, consistent with the current code, `engineering/architecture.md`, `engineering/database.md`, `PRDs/`, `TDRs/`, and prerequisites.

## Open Questions

Include this section only when questions remain. Ask the user those questions.
```

Keep the task focused on one problem. If grooming shows it now covers more than one problem, ask before splitting.

If the title or one-line description changed, update `tasks/README.md`. If `tasks/README.md` does not exist, create it with one line per task in TXXX order.
