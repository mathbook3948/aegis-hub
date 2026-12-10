# Network services and TLS

Find which services the host exposes besides the web app, and how its TLS is set up.

- When the target is a single address (a URL), only its own port is in scope: check its TLS and skip every other port.
- When the target is a whole host, run nmap with the default port list, then a short list of extra ports that the facts so far suggest.
- For each open port, note the service and version from its banner as a fact; when nmap shows no banner, read it with nc, sending a short protocol greeting if the service waits for the client.
- Flag services that should not face the internet, such as databases, caches, Docker or Kubernetes APIs and admin consoles, and check with curl whether an HTTP one answers without login.
- Run sslscan on the TLS port in scope (443 by default) and, for a whole host, on every other open port that speaks TLS.
- Record a finding for an expired, self-signed or wrong-host certificate, for TLS 1.0 or 1.1 still being accepted, and for a weak negotiated cipher.
- Do not try to log in to any service and do not send anything but the probes the tools make.
