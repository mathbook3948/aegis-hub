# Input handling

Look for injection flaws with payloads that only detect, never modify data.

- Reflected XSS: send a unique marker with HTML characters in every parameter that echoes back. When it comes back escaped, try the other contexts the same value lands in, inside an attribute, inside a script or template string, inside a JSON response the page renders, before concluding it is safe.
- SQL injection: in each parameter try a single quote, then a boolean pair, then a time-based probe with a one to two second sleep, comparing error messages, response sizes and timing against the original response. Use no stacked queries and nothing that writes.
- Template and expression injection: send a unique arithmetic expression such as 7*7 in the template syntaxes the stack uses, such as ${7*7} or {{7*7}}, and see whether the response shows the product.
- Path traversal: try ../ sequences in file or path parameters against harmless files, plain and URL-encoded. When a filter strips ../, try ....// and ..%2f before concluding it is safe.
- Header injection: try a newline-encoded value in parameters that end up in a response header and see whether the header splits; send the raw request with nc when curl refuses the header.
- SSRF: where a parameter takes a URL, note it as a fact; do not point it at internal addresses.
- Prefer GET and read-only requests. Do not send payloads that delete, update or create records.
