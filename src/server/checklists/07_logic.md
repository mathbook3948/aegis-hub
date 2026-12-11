# Business logic and client-side controls

Look for checks that the server leaves to the browser or to an earlier step.

- Multi-step flows (password change, checkout, signup, CAPTCHA or verification steps): read the forms and hidden fields of each step, then send a later step on its own, or with a step, stage or state field changed, and see whether the server skips the earlier check.
- CAPTCHA: check whether the server accepts the protected action without a valid CAPTCHA answer, even when the page shows the CAPTCHA as missing or broken.
- Client-side tokens and validation: read the page scripts for values the browser computes before sending (tokens, hashes, signatures, prices, roles), reproduce the computation with the playwright evaluate action, and send a value the page would not allow, to see whether the server trusts it.
- Hidden or disabled fields and parameters such as role, price, user id or is_admin: change them one at a time and see whether the server enforces them. A parameter the server echoes back or uses in its response is a fact; one it ignores is a dead end, not a finding.
- Undocumented parameters: where an API description lists a field the page never sends, try adding it once and see whether the response acknowledges it.
- A finding needs the server response that shows the check was skipped, not only the script or form that suggests it.
