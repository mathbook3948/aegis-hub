# Heartbeat

The header status shows whether heartbeats from the server reach the UI, and its tooltip gives the time of the latest one.

## Sub-features

- `heartbeat-first` turns the status from `Connecting` to `Connected` within about 5 seconds.
- `heartbeat-update` changes the tooltip time again on the next beat.

## How to get to it (user POV)

- Open the app and read the server status at the right end of the header. It reads `Connected` once a heartbeat arrives, and its tooltip gives the time of the last one.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.

- **First beat.** Run `node scripts/app.ts wait '[data-server-state="online"]' 10000`. It prints `visible`.
- **Read it.** Run `node scripts/app.ts eval 'document.querySelector("[data-server-state]").title'`. Output is `Last heartbeat <time>`. Call it T1.
- **Next beat.** Run `sleep 6`, then the same `eval` command. The time differs from T1.
- **Proof.** Run `node scripts/app.ts shot`. The screenshot shows `Connected` at the right end of the header.

## Gotchas

- The time uses the machine locale, so it may not be Latin digits. Compare for change, not format.
- The status turns `Disconnected` when no beat arrives for 15 seconds.
- The interval is 5 seconds. A fixed `sleep` shorter than that can read the same value.
