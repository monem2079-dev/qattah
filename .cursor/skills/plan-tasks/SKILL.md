---
name: plan-tasks
description: Plans implementation tasks for this repository. Use when the user asks to plan a task, write a task, create a TXXX task, add work under the tasks folder, or turn requirements into a planned task. Consults architecture and database first, writes What/Why/How tasks with no assumptions, keeps tasks/README.md indexed, and updates any TDR or PRD whose decision the task changes so those documents do not become stale.
---

# Plan tasks

Create a skill that plans tasks. Consult the architecture and database first and check if the database needs changes. Take the planned task input and requirements from me. Tasks always live under the tasks folder. Never put assumptions in a planned task: use What, Why, How in sequence. If you have questions, add an Open Questions section and ask me. Keep each task focused on one problem; split it if it grows. Index tasks TXXX and keep a single README with a one-line description per task. If a similar task was solved before, ask me what's different before planning it. If a task needs a decision in a TDR or PRD to change, the skill must apply the needed updates to them. I don't want any TDR or PRD to become stale.

## Sources to read first

Before planning, read these in full:

1. `engineering/architecture.md`
2. `engineering/database.md`
3. Every file in `PRDs/`
4. Every file in `TDRs/`
5. Every file in `tasks/`, including `tasks/README.md` if it exists

Then check whether the requested work needs database changes: new or changed tables, columns, enums, constraints, indexes, or documented rules in `engineering/database.md`.

If the database needs changes, that is its own problem. Plan a separate TXXX task for the database change. Do not fold schema work into an application task.

Then check whether the requested work needs a decision in a TDR or PRD to change.

## Input

Use only the planned task input and requirements the user gives. Do not invent missing behavior, defaults, or product rules.

If the user has not given the task input and requirements yet, ask for them and stop.

## Similar prior tasks

Compare the request with existing tasks in `tasks/`.

If a similar task was solved before, ask the user what is different. Do not plan until they answer.

## TDR and PRD updates

If a task needs a decision in a TDR or PRD to change, the skill must apply the needed updates to them. I don't want any TDR or PRD to become stale.

Compare the user's task input and requirements with every decision in `PRDs/` and `TDRs/`, including `PRDs/README.md` and `TDRs/README.md`.

A decision needs to change when the planned task would make a current TDR or PRD statement wrong, incomplete, or contradictory.

When a decision must change:

1. Use only the new decision from the user's input and requirements. If the new decision is not stated, add an Open Questions section and ask. Do not invent the replacement decision.
2. Apply the needed updates to every affected TDR and PRD before writing the planned task.
3. Update every file that states the old decision, including README indexes, core decisions, flows, requirements, contracts, stack tables, and version locks.
4. Leave no TDR or PRD stating the old decision.

Do not plan the task against a stale TDR or PRD. Plan against the updated documents.

## Questions

If anything needed to plan the task is unclear, add an Open Questions section and ask the user.

Do not write a planned task that fills those gaps with assumptions. Wait for answers, then plan.

## One problem per task

Keep each task focused on one problem.

If the work grows into more than one problem, split it into separate TXXX tasks. Each split task still uses What, Why, How in sequence.

## Task files

Tasks always live under the `tasks` folder.

Index tasks as `TXXX` with three digits: `T001`, `T002`, and so on. Use the next unused number after the highest existing task file.

Write each task to `tasks/TXXX.md`.

Use this structure, in this order:

```markdown
# TXXX — Short title

## Status

Todo

## Depends on

- TYYY

Use `None` when the task has no dependencies.

## What

What this task delivers. Only what the user asked for.

## Why

Why this task exists, taken from the user's requirements.

## How

How to do the work, consistent with `engineering/architecture.md`, `engineering/database.md`, and the current `PRDs/` and `TDRs/`.

## Open Questions

Include this section only when questions remain. Ask the user those questions.
```

Never put assumptions in a planned task. If a detail is not in the user's input, the architecture, the database design, the current PRDs and TDRs, or an answered question, leave it out and ask.

## README

Keep a single `tasks/README.md` with a one-line description per task.

If `tasks/README.md` does not exist, create it.

When adding a task, add one line for that task. When splitting, add one line per new task.

Format:

```markdown
# Tasks

- TXXX — One-line description
```

List every task in `tasks/`, in TXXX order. Do not create a second index file.
