# Configuration

Check how the host is configured, without changing anything.

- Check security headers on the main pages: Strict-Transport-Security, Content-Security-Policy, X-Content-Type-Options, X-Frame-Options or frame-ancestors, Referrer-Policy.
- Check CORS: send an Origin header from an unrelated site and see whether it is reflected with credentials allowed.
- Look for exposed files: /.git/HEAD, /.env, /config.json, /backup.zip, /.DS_Store, server status pages.
- Trigger an error with a malformed path or parameter and see whether stack traces or versions leak.
- Check cookie attributes (Secure, HttpOnly, SameSite) on any Set-Cookie header.
