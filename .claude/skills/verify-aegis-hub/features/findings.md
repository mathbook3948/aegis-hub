# Findings

Findings lists every finding of every target by severity, lets the user dismiss or restore one, start a retest of one finding, and export findings as a CSV file.

## Sub-features

- `finding-list` shows severity, title, target, category and status, and expands a row to show detail and evidence.
- `finding-dismiss` hides a finding; `Show dismissed` brings it back into view with `Restore`.
- `finding-retest` starts a scan that only repeats that finding's evidence requests.
- `finding-export` downloads findings as CSV from `Export CSV` on the Findings page, or one target's findings from its Findings tab.

## How to get to it (user POV)

- Open `Findings` in the sidebar. Severity counts sit above a table with search, severity, and status filters.
- Choose `Retest` or `Dismiss` on a row, or click the title or chevron to expand it.
- Choose `Export CSV` at the top of the Findings page, or on a target's Findings tab.

## Driving it with scripts/app.ts

Preconditions:

- `node scripts/app.ts doctor` passes.
- Findings only exist after a real scan, which needs an API key and a host you own.

- **Open the page.** Choose a page in the left sidebar with `node scripts/app.ts click '[data-sidebar="menu-button"]:has-text("Findings")'`.
- **Empty state.** Output of `text` contains `No findings yet.` on a fresh profile.
- **List.** Run `node scripts/app.ts call finding.page '{"status":"all"}'` to read the first page of findings the table shows, and pass the returned `next` as `cursor` for the next page.
- **Export.** Run `node scripts/app.ts call finding.export '{}'` (or `'{"targetId":1}'`) and read `content`, which is CSV.
- **Proof.** Run `node scripts/app.ts shot` and open the file with the Read tool.

## Gotchas

- A retest is refused while another scan of the same target runs.
- Findings found by a retest scan do not get their own row; they decide the original row's status.
