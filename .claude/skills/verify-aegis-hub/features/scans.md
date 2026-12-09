# Scans

Scans lets a user pick the LLM provider and model, start a scan of a registered target, watch the goal, intent, fact, and finding nodes it records, and cancel it.

## Sub-features

- `llm-settings` saves the provider and model, or a base URL and model name for the OpenAI-compatible provider, and tests the connection.
- `llm-key` saves an API key encrypted with safeStorage, shows only its last four characters, says where the key comes from, and deletes it.
- `scan-start` starts a scan of the target picked in `Scan target`.
- `scan-cancel` stops a running scan.
- `scan-tree` shows the nodes of the selected scan.

## How to get to it (user POV)

- Open `Model` in the sidebar. The page is one form: `Provider`, then `Model` (or `Base URL` and `Model name` for `OpenAI-compatible`), then `API key`, with `Test connection` and `Save` at the bottom.
- Type a key into `API key` and choose `Save`, which saves the key with the rest of the form. Choose `Delete key` next to the field to delete it.
- Choose `Scan` on a row of the Targets page, or open `Scans`, pick a target in `Scan target`, and choose `Start scan`. Both open the scan page with its node table.
- Choose `Cancel scan` on the scan page, or `Cancel` on its row in the Scans table, while it runs.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.
- For a real scan, a key is saved on the Model page or the provider's environment variable is set before `launch`, and the target is a host you own.

- **Settings.** There is no select command, so run `node scripts/app.ts call llm.set '{"provider":"openai","model":"gpt-5.5"}'`, then `node scripts/app.ts call llm.get` shows the saved choice and whether the key is set.
- **Connection test.** Run `node scripts/app.ts call llm.check '{"provider":"openai-compatible","model":"m","baseUrl":"http://127.0.0.1:18080/v1"}'` against a local OpenAI-compatible stub. It returns `ok` and the latency, or the error.
- **Missing key.** With a provider whose key is not set, add a target and choose its `Scan` button. Output of `text` contains `no API key for`.
- **Proof.** Run `node scripts/app.ts shot` and open the file with the Read tool.

## Gotchas

- A saved key wins over the environment variable, and the key itself is never sent to the renderer.
- Without an OS keyring on Linux the form warns that the key is only obfuscated.
- The OpenAI-compatible provider sends the placeholder key `not-needed` when no key is saved, for servers that ignore it.
- A second scan of the same target is refused while one is running.
- A scan left running when the app quit is shown as failed on the next launch.
