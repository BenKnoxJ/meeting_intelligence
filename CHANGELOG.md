# Changelog

What changed and when. The reasoning behind decisions lives in [docs/decisions](./docs/decisions), not here.

## 2026-07-25

### Added
- The demo pack ships inside the repo as a database dump, restored automatically on the first boot of a fresh volume. docker compose up now opens with nine meetings and their briefs, no API keys spent. The container also pins its own port so a stray PORT in .env cannot break the compose mapping (#21)
- start.sh: one command to start the app, it finds free ports on its own, writes the choice back to .env, and prints the address to open (#21)
- A getting started guide, docs/getting-started.md, walking a clean machine to a working app and a first upload. Tested end to end by an independent run on a machine with the default ports already taken (#21)
- A demo guide, docs/demo-guide.md, a feature tour with seven screenshots (#21)
- README rewritten against the assignment's submission list, one section per asked topic (#21)
- An architecture overview, docs/architecture.md (#21)
- Every chunk gets one sentence of context written at ingest, so a fragment can be found by a question that never uses its words. This fixed a real case where the model cited a delivery rate that was not in the sources: the chunk holding the true figure never named the vendor, so retrieval could not find it and the model filled the gap. Citations still quote only what was said (#20)
- A repair command, npm run backfill:contexts, fills in contexts that failed during ingest (#20)
- Meetings can be deleted from the app (#19)
- Answers can reason now. Asked whether a meeting went well, it weighs up what was said instead of saying it could not find that information. It still refuses when the facts are not there (#17)
- The summary, decisions and action items extracted at upload are sent to the model with the sources, so questions about action items stop coming back empty (#17)
- Answers stream in as they are written instead of arriving all at once. A nice to have rather than something the product needed, the answers were already right (#16)
- Decision records 019, 020, 021, 022 and 023 (#15, #16, #17, #20)
- Go-live audit recorded in docs/go-live-audit.md: what was checked, found, fixed and accepted (#14)
- Optional date field on the upload tab, since Teams VTT files carry no date (#14)
- New chat is a permanent button in the header (#14)

### Changed
- Suggested prompts match the selected meeting, and Add a meeting moved above the list (#18)

### Removed
- pino, which went in with the scaffold and was never used (#15)

### Fixed
- The model sometimes wrote a citation as a raw source tag, or cited the notes, neither of which the citation chips understand. Both forms are now repaired or removed before the answer reaches anyone, including mid stream, and the prompt rule spells out bare numbers only (#22)
- Docker quick start: the image build referenced a deleted folder, and the schema was never applied; the image now applies the schema on boot and the compose path is proven (#14)
- Fictional demo domains moved to reserved .example addresses after one turned out to be a real company's live domain (#14)
- Pasted transcripts with wrapped lines no longer lose the wrapped text (#14)
- Very large transcripts are refused up front instead of hanging inside rate limit pacing (#14)
- Upload errors now show inside the add-meeting popup instead of behind it (#14)
- Reloading with a saved chat no longer flashes or logs a hydration error (#14)
- The model never asks clarifying questions, it interprets or says it could not find (#14)
- Vector search uses its index when unscoped; stored records are real json values now (#14)

## 2026-07-24

### Added
- Eval set: 18 questions with known answers run against the live pipeline with npm run eval, covering facts, cross meeting threads, dates, memory follow ups and refusals; currently 18 of 18 on retrieval and grounding (#13)
- Guardrails written up in docs/guardrails.md, including the deliberate limits (#13)
- One structured log line per ask and per ingest: timing and chunk counts on both, token counts on ask (#13)
- Sources under an answer are collapsed behind a small toggle; New chat and Add a meeting are proper buttons; adding a meeting opens as a popup with a required title prompt for pasted plain text (#13)
- Add a meeting with two tabs: upload a file (JSON or Teams VTT) or paste a transcript (JSON, VTT, or plain "Name: text" lines with a title); everything is normalised into one shape before ingestion, with timestamps estimated from speaking pace when there are none (#11)
- Search box over the meetings list, matching titles and people (#11)
- The chat is saved in the browser and survives a refresh, with a New chat button (#11)
- Meeting briefs restructured: dated header, numbered sections with counts, long lists collapsed (#11)
- Meeting records: summary, decisions and action items extracted at upload, stored with the meeting and shown as a brief when a meeting is selected; a backfill command fills them in for existing meetings (#10)
- Chat memory within a session, so follow up questions like "who owns that?" work (#10)
- Meeting dates on every source and today's date in the prompt, so questions about when things happened work (#10)
- Inline citation numbers are now clickable badges that open the quoted excerpt (#10)
- Transcripts can be pasted in as well as uploaded (#10)
- Demo data pack: ten fictional meetings in platform-export style (a digital health consultancy delivering a patient app for a pharma client), with recurring people and decision threads that run across meetings (#9)
- Two break-test files for trying to break the upload: a malformed transcript and a forged-speaker attempt (#9)
- Seeding loads seven of the demo meetings alongside the sample fixtures; three are kept aside for manual upload demos (#9)
- Upload and chat interface: one screen, meetings and upload on the left, chat with citation chips and expandable excerpts on the right, white-label brand config, light and dark (#8)
- Grounded answers: retrieved chunks go to the model as numbered sources with three rules, answers come back with citations mapped to meeting, time and speakers, refusals when the sources do not contain the answer (#7)
- Hybrid retrieval: vector search and keyword search run together and merge by rank position, top chunks returned with citation metadata (#6)
- Voyage embeddings client and the ingestion pipeline: batched and paced under the free tier limits, one transaction per meeting, npm run ingest and npm run seed (#5)
- Turn-based chunking with a 1000 character target and one turn of overlap (#4)
- README section on how AI tools were used in the build (#2)
- Database schema: meetings and chunks with a keyword index and a vector index (#1)
- Transcript parser: one JSON file per meeting, speaker label resolution, derivations for missing metadata, two sample meetings (#1)
- Architecture decision records 009 to 015, one per build step (#1, #4 to #8), then 016 (#10), 017 (#11) and 018 (#13)

### Fixed
- Sources toggle reported the wrong aria state, the add-meeting popup could not be closed with escape and was missing aria-modal, and the eval wording overstated what it measured (#13)
- Calendar dates rendered in local time instead of UTC, the paste cap was not byte accurate, and the boundary message claimed more than it did (#11)
- Backfill treated a zero-row match as a success, and real links stopped being links in rendered answers (#10)
- Wrong-typed meeting filters were silently accepted and an unreadable response could be mislabelled as a connection failure (#8)
- Lock file drift kept failing npm ci; regenerated in full (#8)
- Rate limit pacing did not carry across calls; embedding responses with the wrong vector count were not rejected (#5)
- Line breaks smuggled into speaker names or text could forge another speaker's turn; every Unicode line separator is now flattened at the parse boundary (#4)
- Lock file resync so npm ci passes (#3)
- Parser rejected null emails and skipped the participants fallback on an empty list; both found in review before merge (#1)

### Changed
- Chat suggestion prompts now match the demo pack content (#9)

## 2026-07-23

### Added
- Project scaffold: Next.js, TypeScript, Docker Compose with Postgres and pgvector, GitHub Actions CI
- Architecture decision records 001 to 008 covering the stack, datastore, retrieval approach, models and deployment
