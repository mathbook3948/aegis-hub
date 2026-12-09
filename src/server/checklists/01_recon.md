# Recon

Map what the host exposes over HTTP before testing anything.

- Fetch the root page and note the server, framework and version headers.
- Fetch /robots.txt, /sitemap.xml and /.well-known/security.txt.
- Probe a short list of common paths: /admin, /login, /api, /api/docs, /swagger.json, /openapi.json, /graphql, /health, /metrics, /status.
- Look for API descriptions (OpenAPI, GraphQL introspection) and record the endpoints they list.
- Record each exposed area as a fact so later checks can use it.
