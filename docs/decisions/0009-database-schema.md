# ADR 009 - Database schema design

Decision: Decided on only 2 tables for this. Meetings will hold metadata like meeting title, date/time, participant data, duration and the source file. Chunks will hold the transcript chunks with timestamps and text, keyword index and embeddings.

Reason: I based it on a similar setup where it would mimic a real meeting system, such as a Teams or a Fireflies transcript, and then hold what we actually generate from it. Participants and duration/meeting metadata is typically pulled at ingest in production. I chose to leave out things like user accounts/details, chat history, and notes that a typical production system would have, due to the project scale and timelines. In production the first additions would be tenant_ids and versioning.

Update: ADR 016 added three columns to meetings for the extracted record, summary, decisions and action items.
