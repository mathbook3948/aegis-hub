# Recon

Map what the host exposes over HTTP before testing anything.

- Fetch the root page and note the server, framework and version headers.
- Fetch /robots.txt, /sitemap.xml and /.well-known/security.txt.
- Probe the common paths with the paths tool, and add your own short list when the pages suggest more.
- Walk the site from the root with the crawl tool and record each route and form it finds; a page often names endpoints no probe list would.
- Read the page scripts for endpoints, parameter names and API routes, and record them as facts for later checks; try the .map URL next to each script for a source map.
- Look for API descriptions (OpenAPI, GraphQL introspection) and record the endpoints they list.
- Run dig and whois on the host to note where it resolves, who hosts it and when its domain expires.
- Record each exposed area as a fact so later checks can use it.
