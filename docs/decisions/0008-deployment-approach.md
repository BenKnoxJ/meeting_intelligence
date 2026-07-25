# ADR 008 - Deployment: containerised first, Vercel only if time allows

Decision: We are running the app through Docker Compose, and will add a Vercel deployment at the end only if there is time.

Reason: The assignment mentions that containerised services are preferred. Docker Compose also means anyone can clone the repo and run it without setting anything up first. A hosted version on Vercel would be quicker again for a look around. I prefer to provide options without over-engineering, because it is only a 2 day project timeline.
