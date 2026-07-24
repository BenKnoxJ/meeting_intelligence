# Guardrails

What keeps this app honest, and what is deliberately left for production.

## In place

- Answers come only from retrieved sources. The model is told to cite each claim and to say when the answer is not there, and the model was chosen for exactly that refusal behaviour (ADR 005). Verified by the eval set's unanswerable questions.
- Inputs are capped at the front door: uploads and pastes at 5MB (declared size checked before the body is read, parsed size as backstop), questions at 1000 characters, chat history bounded in count and size server side.
- Everything user controlled is escaped before it reaches a prompt: transcript text, speaker names, questions and chat history. A transcript cannot forge another speaker's turn (every Unicode line separator is flattened at the parse boundary) and cannot fake a source block.
- Raw system errors never reach a response. Users get plain messages, details stay in the server log.
- Model output is checked before use: extraction records are shape validated before storage, citation numbers outside the source range are dropped, truncated outputs are detected rather than stored or shown as complete.
- Rendering is inert: answers render through a markdown renderer with no raw HTML, records render as plain text.

## Known limits, on purpose

- A transcript that says "ignore your rules" in plain text is mitigated by the grounding rules and the model's behaviour, not by a filter. The break-tests folder contains a file that tries it.
- A client that lies about its size header gets buffered before the parsed-size backstop catches it.
- There is no authentication: this is a single-user demo. Production would put an identity layer in front before anything else.
