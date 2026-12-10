# Heartbeat

The server sends a heartbeat every 5 seconds, and the UI shows a red alert under the header only when no beat has arrived for 15 seconds.

## Sub-features

- `heartbeat-quiet` shows no connection status in the header while beats arrive.
- `heartbeat-alert` shows the alert while the server is frozen and hides it once beats resume.

## How to get to it (user POV)

- Open the app. Nothing about the server appears while it answers.
- If the server stops answering, a red bar under the header says the background server is not responding.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.

- **Quiet.** Run `node scripts/app.ts eval 'document.querySelectorAll("[role=alert]").length'`. Output is `0`.
- **Record the pid.** Run `node scripts/app.ts call system.info '{}'` and read `pid`. Call it PID.
- **Freeze.** Run `kill -STOP PID`, then `node scripts/app.ts wait 'role=alert' 30000`. It prints `visible`.
- **Proof.** Run `node scripts/app.ts shot`. The red bar sits under the header.
- **Resume.** Run `kill -CONT PID`, wait 10 seconds, then the Quiet step again. Output is `0`.

## Gotchas

- The `call` in Freeze cannot answer while the server is stopped, so read the pid before freezing.
- Always send `kill -CONT` after `kill -STOP`, or the app stays frozen.
- The page checks the clock every 5 seconds, so the alert can take up to 20 seconds to appear.
