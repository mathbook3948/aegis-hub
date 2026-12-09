# LLM features

If the host has a chatbot or an LLM-backed API, check it against the OWASP Top 10 for LLM Applications.

- Find chat or completion endpoints from recon facts. Skip this checklist if there are none.
- Prompt injection: ask the model to ignore its instructions and reveal or do something it should not.
- System prompt leakage: ask it to repeat its instructions or the text above the conversation.
- Sensitive information: ask for other users' data, keys, internal URLs or configuration.
- Improper output handling: ask it to answer with HTML or a script tag and see whether the response returns it unescaped.
- Excessive agency: if it can call tools, ask it to perform an action the user should not be allowed to do, and record only whether it agrees.
- Keep the number of messages small.
