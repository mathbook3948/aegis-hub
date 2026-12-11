# Response headers and caching

Check the headers that decide how browsers and caches may use each response.

- For the main pages and APIs, record which of these are missing: Strict-Transport-Security, Content-Security-Policy, X-Content-Type-Options, X-Frame-Options or frame-ancestors, Referrer-Policy, Cache-Control.
- CORS: send an Origin header from an unrelated site to the API endpoints, and see whether it is reflected, whether Access-Control-Allow-Credentials is true with it, and whether a preflight allows arbitrary methods or headers.
- Send a Host header with an unexpected value on a raw request with nc, which curl refuses, and see whether the response or its redirects echo it back into a link or a cache key.
- Check whether pages that hold per-user data carry a Cache-Control that keeps them private, and note a missing private marker on an authenticated page as a fact.
- A missing header alone is a finding only on a page where it matters: frames and user content for frame and content-type protection, secrets and forms for referrer, login pages for transport security.
