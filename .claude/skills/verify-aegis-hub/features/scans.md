# Scans

Scans lets a user pick the LLM provider and model, start a scan of a registered target, watch the goal, intent, fact, and finding nodes it records, and cancel it.

## Sub-features

- `llm-settings` saves the provider and model.
- `llm-key` saves an API key encrypted with safeStorage, says where the key comes from, and removes it.
- `scan-start` starts a scan of the target picked in `Scan target`.
- `scan-cancel` stops a running scan.
- `scan-tree` shows the nodes of the selected scan.

## How to get to it (user POV)

- In the model card, pick `Provider` and `Model`, then choose `Save`.
- Type a key into `API key` and choose `Save key`; choose `Remove key` to delete it.
- Add a target in the Targets card, pick it in `Scan target`, and choose `Start scan`.
- Choose `Cancel scan` while the scan is running.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.
- For a real scan, a key is saved in the model card or the provider's environment variable is set before `launch`, and the target is a host you own.

- **Settings.** There is no select command, so run `node scripts/app.ts call llm.set '{"provider":"openai","model":"gpt-4o"}'`, then `node scripts/app.ts call llm.get` shows the saved choice and whether the key is set.
- **Missing key.** With a provider whose key is not set, add a target and choose `Start scan`. Output of `text` contains `no API key for`.
- **Proof.** Run `node scripts/app.ts shot` and open the file with the Read tool.

## Gotchas

- A saved key wins over the environment variable, and the key itself is never sent to the renderer.
- Without an OS keyring on Linux the card warns that the key is only obfuscated.
- `Save` and `Save key` are different buttons, so match `Save` exactly.
- A second scan of the same target is refused while one is running.
- A scan left running when the app quit is shown as failed on the next launch.
