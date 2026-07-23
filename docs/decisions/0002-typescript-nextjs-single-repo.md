# ADR 002 - TypeScript and Next.js in a single repo

Decision: I've chosen to build the whole application in TypeScript on Next.js in a single repo, rather than something like a Python and FastAPI backend with a separate front end.

Reason: It's the stack that I have shipped 2 products in production with in the past. Both are named in the job description as well. If this was a much larger application, Python would likely get a deeper consideration, but as this is a showcase, the tech decisions here make sense for this use case.
