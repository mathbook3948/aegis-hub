# Scans

Scans lets a user pick the LLM provider and model, start a scan of a registered target, watch the goal, intent, fact, and finding nodes it records, and cancel it.

## Sub-features

- `llm-settings` saves the provider and model and says whether that provider's API key environment variable is set.
- `scan-start` starts a scan of the target picked in `Scan target`.
- `scan-cancel` stops a running scan.
- `scan-tree` shows the nodes of the selected scan.

## How to get to it (user POV)

- In the model card, pick `Provider` and `Model`, then choose `Save`.
- Add a target in the Targets card, pick it in `Scan target`, and choose `Start scan`.
- Choose `Cancel scan` while the scan is running.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.
- For a real scan, the provider's API key environment variable is set before `launch`, and the target is a host you own.

- **Settings.** There is no select command, so run `node scripts/app.ts call llm.set '{"provider":"openai","model":"gpt-4o"}'`, then `node scripts/app.ts call llm.get` shows the saved choice and whether the key is set.
- **Missing key.** With a provider whose key is not set, add a target and choose `Start scan`. Output of `text` contains `no API key for`.
- **Proof.** Run `node scripts/app.ts shot` and open the file with the Read tool.

## Gotchas

- API keys are read only from environment variables and are never stored, so a key set after launch needs a restart.
- A second scan of the same target is refused while one is running.
- A scan left running when the app quit is shown as failed on the next launch.
