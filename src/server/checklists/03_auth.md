# Authentication and access control

Find what can be reached without logging in, and how well the login resists guessing.

- Call the API endpoints found in recon without credentials and note which return data instead of 401 or 403.
- Where an endpoint takes an id, check whether neighbouring ids return other records (IDOR), reading only.
- Check whether login, signup or password reset endpoints reveal which accounts exist, and whether the reset token for the test account arrives in a URL parameter.
- Try a short list of default credentials (at most five pairs, such as admin/admin and admin/password) on each login form, and report one that works.
- Brute force protection: send up to ten wrong passwords for one existing account, then the right one if you know it, and check for a lockout, a growing delay, a CAPTCHA or a rate limit response. Report their absence as its own finding, separate from any injection in the same form.
- After a login, read the session cookie and token the server issued: flag a JWT with algorithm none or an unsigned token, a token that never expires, and a session id that does not change after login.
- Do not run wordlists or send more login attempts than the steps above.
