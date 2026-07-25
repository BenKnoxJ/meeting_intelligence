# Changelog

What changed and when. The reasoning behind decisions lives in [docs/decisions](./docs/decisions), not here.

## Unreleased

### Added
- Go-live audit recorded in docs/go-live-audit.md: what was checked, found, fixed and accepted
- Optional date field on the upload tab, since Teams VTT files carry no date
- New chat is a permanent button in the header

### Fixed
- Docker quick start: the image build referenced a deleted folder, and the schema was never applied; the image now applies the schema on boot and the compose path is proven
- Fictional demo domains moved to reserved .example addresses after one turned out to be a real company's live domain
- Pasted transcripts with wrapped lines no longer lose the wrapped text
- Very large transcripts are refused up front instead of hanging inside rate limit pacing
- Upload errors now show inside the add-meeting popup instead of behind it
- Reloading with a saved chat no longer flashes or logs a hydration error
- The model never asks clarifying questions, it interprets or says it could not find
- Vector search uses its index when unscoped; stored records are real json values now
- Add a meeting with two tabs: upload a file (JSON or Teams VTT) or paste a transcript (JSON, VTT, or plain "Name: text" lines with a title); everything is normalised into one shape before ingestion, with timestamps estimated from speaking pace when there are none
- Search box over the meetings list, matching titles and people
- The chat is saved in the browser and survives a refresh, with a New chat button
- Meeting briefs restructured: dated header, numbered sections with counts, long lists collapsed
- Eval set: 18 questions with known answers run against the live pipeline with npm run eval, covering facts, cross meeting threads, dates, memory follow ups and refusals; currently 18 of 18 on retrieval and grounding
- Guardrails written up in docs/guardrails.md, including the deliberate limits
- One structured log line per ask and per ingest: timing and chunk counts on both, token counts on ask
- Sources under an answer are collapsed behind a small toggle; New chat and Add a meeting are proper buttons; adding a meeting opens as a popup with a required title prompt for pasted plain text
- Meeting records: summary, decisions and action items extracted at upload, stored with the meeting and shown as a brief when a meeting is selected; a backfill command fills them in for existing meetings
- Chat memory within a session, so follow up questions like "who owns that?" work
- Meeting dates on every source and today's date in the prompt, so questions about when things happened work
- Inline citation numbers are now clickable badges that open the quoted excerpt
- Transcripts can be pasted in as well as uploaded
- Demo data pack: ten fictional meetings in platform-export style (a digital health consultancy delivering a patient app for a pharma client), with recurring people and decision threads that run across meetings
- Two break-test files for trying to break the upload: a malformed transcript and a forged-speaker attempt
- Seeding loads seven of the demo meetings alongside the sample fixtures; three are kept aside for manual upload demos

### Changed
- Chat suggestion prompts now match the demo pack content

## 2026-07-24

### Added
- Database schema: meetings and chunks with a keyword index and a vector index
- Transcript parser: one JSON file per meeting, speaker label resolution, derivations for missing metadata, two sample meetings (#1)
- README section on how AI tools were used in the build (#2)
- Upload and chat interface: one screen, meetings and upload on the left, chat with citation chips and expandable excerpts on the right, white-label brand config, light and dark (#8)
- Grounded answers: retrieved chunks go to the model as numbered sources with three rules, answers come back with citations mapped to meeting, time and speakers, refusals when the sources do not contain the answer (#7)
- Hybrid retrieval: vector search and keyword search run together and merge by rank position, top chunks returned with citation metadata (#6)
- Voyage embeddings client and the ingestion pipeline: batched and paced under the free tier limits, one transaction per meeting, npm run ingest and npm run seed (#5)
- Turn-based chunking with a 1000 character target and one turn of overlap (#4)
- Architecture decision records 009 to 015, one per build step (#1, #4 to #8)

### Fixed
- Parser rejected null emails and skipped the participants fallback on an empty list; both found in review before merge (#1)
- Lock file resync so npm ci passes (#3)
- Wrong-typed meeting filters were silently accepted and an unreadable response could be mislabelled as a connection failure (#8)
- Rate limit pacing did not carry across calls; embedding responses with the wrong vector count were not rejected (#5)
- Line breaks smuggled into speaker names or text could forge another speaker's turn; every Unicode line separator is now flattened at the parse boundary (#4)
- Lock file drift kept failing npm ci; regenerated in full (#8)

## 2026-07-23

### Added
- Project scaffold: Next.js, TypeScript, Docker Compose with Postgres and pgvector, GitHub Actions CI
- Architecture decision records 001 to 008 covering the stack, datastore, retrieval approach, models and deployment
