---
name: verify-aegis-hub
description: "Drive and prove behavior of the Aegis Hub Electron desktop app (React UI, background utilityProcess server, window.bridge RPC) through a hidden-window instance controlled over Chrome DevTools Protocol. Use to see a change working in the real app, capture screenshot evidence, or reproduce a bug, without touching the user's screen, mouse, keyboard, or their own running app."
---

# Verify Aegis Hub

The surface is a desktop window. Agents drive it through a hidden window over CDP with `scripts/app.ts`. The window is never shown, yet it can be filled, clicked, read, and screenshotted, and RPC through `window.bridge.invoke` works.

Rules that always hold:

- Never use the user's mouse, keyboard, or screen. No computer-use tools, no `osascript`, no screenshots of the desktop.
- Never drive the user's own running Aegis Hub. Every instance this skill starts has its own `--user-data-dir`, so the single-instance lock never collides with theirs.
- Never kill by process name. `stop` kills only the pid it recorded.

Run everything from the repo root. `node scripts/app.ts <command>` and `npm run app -- <command>` are the same. Add `--name <n>` to run a second instance side by side (default name `default`). State lives in `.agent/<name>/`: `state.json`, `profile/`, `app.log`, `evidence/`.

## Launch

```
node scripts/app.ts launch
```

This runs `npx electron-vite build` so the instance runs current code, starts electron detached with `--hidden-window --remote-debugging-port=0` on a fresh profile, waits for `DevToolsActivePort`, then waits until `window.bridge.invoke('system.ping')` succeeds in the page. It prints `launched default pid=<pid> port=<port>`. Ready means that ping worked, not just that a process exists. It refuses if this name's recorded pid is alive, so run `stop` first.

## Doctor

```
node scripts/app.ts doctor
```

Read-only. Checks state, pid alive, CDP reachable, page title, ping roundtrip. Exits nonzero and prints `FAIL <check>: <reason>` for the first failure. Run it first whenever something looks off. On failure, read `node scripts/app.ts logs 80`, then `stop` and `launch` again.

## Drive

Selectors are Playwright selector strings and must match exactly one element. Every command connects over CDP, acts, and disconnects, so the app keeps its state between commands.

```
node scripts/app.ts click 'role=button[name="Send"]'
node scripts/app.ts fill '[placeholder="message"]' 'hello'
node scripts/app.ts press '[placeholder="message"]' Enter
node scripts/app.ts text                      # whole body, or pass a selector
node scripts/app.ts wait 'text=server says' 10000
node scripts/app.ts call system.info          # RPC via window.bridge.invoke
node scripts/app.ts call echo.say '{"text":"hi"}'
node scripts/app.ts eval 'document.title'     # a JS expression, awaited
```

The UI follows the OS language on first launch, so a Korean system shows Korean labels. Pick `English` under Settings, or pass `--lang=en-US` as the e2e fixture does, before using the English handles below. Sidebar buttons also carry `data-page="<id>"`, which does not change with the language. Selects are shadcn comboboxes: click `role=combobox[name="..."]`, then `role=option[name="..."]`.

Stable handles are the placeholder `message`, the buttons `Send` and `Refresh`, and the Server page status rows `PID`, `Platform`, `Node`, `Uptime`, `Memory`. Per-feature recipes are in [features/README.md](features/README.md). Read the matching feature file before driving.

## Evidence

```
node scripts/app.ts shot            # .agent/<name>/evidence/<timestamp>.png, prints the path
node scripts/app.ts shot out.png    # explicit path
node scripts/app.ts logs 100        # tail of app.log (main, server, renderer console)
```

Proof standards:

- Drive the real user path with `fill`, `click`, and `press`. Do not call `echo.say` through `call` and claim the UI works.
- Capture the action and the resulting state. Run `text` after the action and keep its output, then take a `shot`.
- Open the screenshot with the Read tool and confirm it shows what you claim.
- For side effects outside the UI, such as process death, check the process directly with `kill -0 <pid>`.
- `call` proves the server and bridge only. Use it as a second view, not as the proof of a UI feature.

## Cleanup

```
node scripts/app.ts stop
```

Sends SIGTERM to the recorded pid, SIGKILL after 5 seconds if still alive, then deletes `profile/` and `state.json`. `evidence/` and `app.log` stay, so proof survives. Run `stop` after every failed attempt too. To confirm nothing is left, run `pgrep -f .agent/default/profile`, which must print nothing.

## Helpers

- `scripts/app.ts` is the CLI above. Run `node scripts/app.ts` with no command to list usage.
- `mise run e2e` builds and runs the Playwright specs in `e2e/`. Each test launches its own app on a temp profile with `--hidden-window` and removes it afterward. Use it for regression coverage, and this skill for exploratory proof.
- Kill the server process on purpose by reading its pid from the Server page, then `kill -9 <pid>`. Main restarts it after about 1 second.
