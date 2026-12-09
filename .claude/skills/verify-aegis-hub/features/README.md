# Aegis Hub verification map

This directory is the maintained source for verifying the user-facing behavior of Aegis Hub. Read this index, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch with `node scripts/app.ts launch` and require `node scripts/app.ts doctor` to pass.
- The instance runs on a fresh profile under `.agent/<name>/profile`, so no stored data exists.
- Never drive an instance this run did not start.

## Driving conventions

- Prefer roles, placeholders, and visible text over CSS selectors or DOM position.
- Quote selectors for the shell, for example `'role=button[name="Send"]'`.
- Run `node scripts/app.ts stop` when finished. Do not delete `.agent/<name>/evidence/`.

## Proof and skip reporting

- Capture the action, a `text` read of the resulting state, and a `shot` screenshot.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with scripts/app.ts`, `Gotchas`.

## Features

- [Server status](./server-status.md) covers the status card with pid, platform, node version, uptime, and memory, and Refresh.
- [Echo](./echo.md) covers sending a message by button and Enter and reading the server reply.
- [Server recovery](./server-recovery.md) covers the background server restarting after it is killed.
- [Heartbeat](./heartbeat.md) covers the periodic server event shown in the status card.
- [Targets](./targets.md) covers adding a target after confirming ownership, testing it through the guard, and removing it.
- [Scans](./scans.md) covers the model settings, starting and cancelling a scan, and the node tree it records.
- [Findings](./findings.md) covers the findings table, dismiss and restore, retest, and the Markdown report.
