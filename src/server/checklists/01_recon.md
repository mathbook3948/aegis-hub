# Recon

Map what the host exposes over HTTP before testing anything.

- Fetch the root page and note the server, framework and version headers.
- Fetch /robots.txt, /sitemap.xml and /.well-known/security.txt.
- Probe a short list of common paths: /admin, /login, /api, /api/docs, /swagger.json, /openapi.json, /graphql, /health, /metrics, /status.
- Walk every link and form on each page you fetched and record each new in-scope path; a page often names endpoints no probe list would.
- Read the page scripts for endpoints, parameter names and API routes, and record them as facts for later checks; try the .map URL next to each script for a source map.
- Look for API descriptions (OpenAPI, GraphQL introspection) and record the endpoints they list.
- Run dig and whois on the host to note where it resolves, who hosts it and when its domain expires.
- Record each exposed area as a fact so later checks can use it.
