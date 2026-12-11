# Session and tokens

Check how sessions and tokens are issued, protected and accepted.

- Log in with the test account from the target note when one is given, and record every Set-Cookie with its attributes: Secure, HttpOnly, SameSite, expiry and path.
- When a session value looks like a JWT, decode the header and payload without verifying them, and record the algorithm, expiry and claims. Flag algorithm none, an unsigned token or an expiry far in the future.
- Check whether the session id changes after login, and whether the same session still works when the request carries an Origin from an unrelated site.
- When a token travels in a URL parameter, note which pages accept it there as a fact.
- Do not attempt to brute force, guess or decode another user's session.
