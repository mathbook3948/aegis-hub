# Network services and TLS

Find which services the host exposes besides the web app, and how its TLS is set up.

- Run nmap with the default port list, then a short list of extra ports that the facts so far suggest.
- For each open port, note the service and version from its banner as a fact.
- Flag services that should not face the internet, such as databases, caches, Docker or Kubernetes APIs and admin consoles, and check with curl whether an HTTP one answers without login.
- Run sslscan on 443 and on every other open port that speaks TLS.
- Record a finding for an expired, self-signed or wrong-host certificate, for TLS 1.0 or 1.1 still being accepted, and for a weak negotiated cipher.
- Do not try to log in to any service and do not send anything but the probes the tools make.
