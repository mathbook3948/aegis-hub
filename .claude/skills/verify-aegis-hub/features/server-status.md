# Server status

The Background server card shows facts about the server process, so a user can see that it is running and refresh them on demand.

## Sub-features

- `status-show` lists PID, Platform, Node, Uptime, and Memory after the app opens.
- `status-refresh` re-reads those values when `Refresh` is chosen.

## How to get to it (user POV)

- Open `Server` in the sidebar. The Status panel lists the server facts.
- Choose the `Refresh` button at the top right of the page.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.

- **Open the page.** Choose a page in the left sidebar with `node scripts/app.ts click '[data-sidebar="menu-button"]:has-text("Server")'`.
- **Read the panel.** Run `node scripts/app.ts text`. Output contains `PID`, a number, `Platform`, `darwin` or the host platform, `Node`, `Uptime`, and `Memory`.
- **Cross-check the pid.** Run `node scripts/app.ts call system.info`. The `pid` equals the PID shown in the card.
- **Refresh.** Run `node scripts/app.ts click 'role=button[name="Refresh"]'`, then `node scripts/app.ts text`. Uptime is greater than before.
- **Proof.** Run `node scripts/app.ts shot`. The screenshot shows the card with all five rows.

## Gotchas

- The PID is the background server's, not the Electron main process's. Do not compare it with `state.json`.
- Before the first reply the card reads `connecting`. Use `wait 'text=PID'` before reading.
- Uptime is whole seconds, so two reads within one second can match.
