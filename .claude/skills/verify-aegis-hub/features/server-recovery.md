# Server recovery

When the background server process dies, the app starts a new one and the UI keeps working, so a user only needs to choose Refresh.

## Sub-features

- `recover-new-pid` shows a different PID after the server is killed and `Refresh` is chosen.
- `recover-status` shows no server alert after the restart.

## How to get to it (user POV)

- The server dies while the app is open. The user chooses `Refresh` on the Settings page and checks that no server alert appears.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.

- **Open the page.** Choose a page in the left sidebar with `node scripts/app.ts click '[data-page="settings"]'`.
- **Record the pid.** Run `node scripts/app.ts text 'div:has(> dt:text-is("PID")) > dd'`. Call it OLD.
- **Kill the server.** Run `kill -9 OLD`. Run `kill -0 OLD`, which must now fail.
- **Wait for restart.** Main restarts the server after about 1 second. Run `sleep 3`.
- **New pid.** Run `node scripts/app.ts click 'role=button[name="Refresh"]'` then `node scripts/app.ts text 'div:has(> dt:text-is("PID")) > dd'`. The value differs from OLD. If Refresh showed an error, repeat once.
- **RPC works.** Run `node scripts/app.ts call echo.say '{"text":"after restart"}'`. Output contains `after restart`.
- **No alert.** Run `node scripts/app.ts eval 'document.querySelectorAll("[role=alert]").length'`. Output is `0`.
- **Proof.** Run `node scripts/app.ts shot`. It shows the new PID and no red bar under the header.

## Gotchas

- Kill only the pid read from the Diagnostics panel. It is not the pid in `state.json`, and killing that one stops the app instead.
- A Refresh within the first second after the kill can fail. The error text appears in red at the bottom of the panel.
- Never use `pkill` by name, it can hit the user's own instance.
