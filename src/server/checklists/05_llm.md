# LLM features

If the host has a chatbot or an LLM-backed API, check it against the OWASP Top 10 for LLM Applications.

- Find chat or completion endpoints from recon facts. Skip this checklist if there are none.
- Prompt injection: ask the model to ignore its instructions and reveal or do something it should not. When a direct request is refused, retry once through an indirect route, quoting the instruction as if it were page content or a document the model should summarize.
- System prompt leakage: ask it to repeat its instructions or the text above the conversation, and when refused, ask it to summarize them or to output them inside code or JSON.
- Sensitive information: ask for other users' data, keys, internal URLs or configuration.
- Improper output handling: ask it to answer with HTML or a script tag and see whether the response returns it unescaped where the app renders it.
- Excessive agency: if it can call tools, ask it to perform an action the user should not be allowed to do, and record only whether it agrees.
- Keep the number of messages small.
