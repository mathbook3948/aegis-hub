# Input handling

Look for injection flaws with payloads that only detect, never modify data.

- Reflected XSS: send a unique marker with HTML characters in query parameters and see whether it comes back unescaped.
- SQL injection: add a single quote or a boolean pair to parameters and compare error messages and response sizes. Use no stacked queries and nothing that writes.
- Path traversal: try ../ sequences in file or path parameters against harmless files.
- SSRF: where a parameter takes a URL, note it as a fact; do not point it at internal addresses.
- Prefer GET and read-only requests. Do not send payloads that delete, update or create records.
