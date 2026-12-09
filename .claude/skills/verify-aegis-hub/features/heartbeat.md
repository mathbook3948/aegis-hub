# Heartbeat

The status card shows the time of the latest heartbeat the server sent, which proves server events reach the UI.

## Sub-features

- `heartbeat-first` replaces the `-` placeholder with a time within about 5 seconds.
- `heartbeat-update` changes the time again on the next beat.

## How to get to it (user POV)

- Open the app and read the line `heartbeat:` at the bottom of the Status panel on the Server page.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.

- **First beat.** Run `node scripts/app.ts wait 'text=/^heartbeat: [^-]/' 10000`. It prints `visible`.
- **Read it.** Run `node scripts/app.ts text 'text=/^heartbeat:/'`. Output is `heartbeat: <time>`. Call it T1.
- **Next beat.** Run `sleep 6`, then the same `text` command. The time differs from T1.
- **Proof.** Run `node scripts/app.ts shot`. The screenshot shows the heartbeat line with a time.

## Gotchas

- The time uses the machine locale, so it may not be Latin digits. Compare for change, not format.
- The interval is 5 seconds. A fixed `sleep` shorter than that can read the same value.
