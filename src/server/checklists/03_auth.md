# Authentication and access control

Find what can be reached without logging in.

- Call the API endpoints found in recon without credentials and note which return data instead of 401 or 403.
- Where an endpoint takes an id, check whether neighbouring ids return other records (IDOR), reading only.
- Check whether login or password reset endpoints reveal which accounts exist.
- Do not attempt to guess passwords and do not send more than a handful of login attempts.
