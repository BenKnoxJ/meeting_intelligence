# ADR 008 - Deployment: containerised first, Vercel only if time allows

We are running the app through Docker Compose, and will add a Vercel deployment at the end only if there is time.

Reason: The assignment mentions that containerised services are preferred, and it makes it easier for them to clone and run on their end if they want to play with it. A hosted version on Vercel saves them time for a quick showcase. I prefer to provide options without over-engineering, because it is only a 2 day project timeline.
