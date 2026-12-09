# Targets

Targets lets a user register a URL or host they own, test that the app can reach it through the guard, and remove it again.

## Sub-features

- `target-add` adds a target once the ownership box is checked.
- `target-test` sends one GET through the guard and shows the HTTP status.
- `target-remove` deletes the target from the list.

## How to get to it (user POV)

- In the Targets card, pick URL or Host, type the value into the `Target` input, check `I own this host or am authorized to test it`, and choose `Add`.
- Choose `Test` or `Remove` on a row.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.
- A local HTTP server you started is listening, for example `node -e "require('http').createServer((q,s)=>s.end('ok')).listen(8765,'127.0.0.1')" &`.

- **Add.** Run `node scripts/app.ts fill 'role=textbox[name="Target"]' 'http://127.0.0.1:8765/'`, `node scripts/app.ts click 'role=checkbox'`, then `node scripts/app.ts click 'role=button[name="Add"]'`. Output of `text` contains `http://127.0.0.1:8765/`.
- **Test.** Run `node scripts/app.ts click 'role=button[name="Test http://127.0.0.1:8765/"]'` and `node scripts/app.ts wait 'text=HTTP 200 in'`.
- **Remove.** Run `node scripts/app.ts click 'role=button[name="Remove http://127.0.0.1:8765/"]'`. Output of `text` no longer contains the URL.
- **Proof.** Run `node scripts/app.ts shot` and open the file with the Read tool.

## Gotchas

- `Add` stays disabled until the ownership box is checked and the input is not empty.
- A Host target is tested over https first and falls back to http.
- A redirect to another host is not followed; the row says which redirect was blocked.
