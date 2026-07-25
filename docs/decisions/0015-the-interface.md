# ADR 015 - The interface

Decision: One screen. Meetings and upload on the left, chat on the right. Answers show citation chips with the meeting, time and speakers, and clicking one opens the excerpt. Questions can be scoped to a single meeting. Brand name and accent colour come from config. Uploads capped at 5MB, questions at 1000 characters, errors come back as plain messages.

Reason: The brief asks for a well designed application and screenshots, so the UI needed proper attention. The main thing I wanted visible is the citations, the whole point of the app is that answers show where they came from. Brand in config because these products usually get deployed under a customer's brand, not the vendor's. The upload and question caps came out of the earlier security reviews, limits sit at the front door. I reused my portfolio's styling so it's consistent with my other work. Kept it to one screen, a simple working version beats a complex broken one.

Update: adding a meeting moved into a popup with two tabs in ADR 017, and the meetings list got a search box. The layout is otherwise the same.
