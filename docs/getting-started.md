# Getting started

A walkthrough from a clean machine to asking questions about your own meetings. Nothing here assumes you have anything installed beyond a terminal and a browser.

## What you need, and why

- **Git**, to get the code. [git-scm.com/downloads](https://git-scm.com/downloads)
- **Docker Desktop**, which runs the app and its database in containers so there is nothing else to install or configure. [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/)
- **Two API keys**, only needed when you start asking questions or uploading. Claude writes the answers, Voyage turns text into searchable vectors. Both consoles issue keys in under a minute and the free tiers are enough to try this out.

That is all. Node.js is only needed for the optional extras at the end.

## Step 1. Get the code

```
git clone https://github.com/BenKnoxJ/meeting_intelligence.git
cd meeting_intelligence
```

## Step 2. Start it

```
./start.sh
```

On Windows, run this from Git Bash, which installed with Git.

The first run builds everything and takes a couple of minutes. The script does the setup for you: it creates `.env` from the example, starts the app and the database in Docker, and if a port is already in use on your machine it moves to the next free one on its own. When it finishes it prints the address, like this:

```
Meeting Intelligence is running: http://localhost:3000
```

Open the address it prints. Yours may show a different port; that just means 3000 was busy on your machine, and the script has already handled it.

**If it says Docker is not running:** start Docker Desktop, wait for it to finish loading, and run `./start.sh` again.

If you would rather not run a script, `cp .env.example .env` then `docker compose up -d --build` starts the same app on port 3000, provided ports 3000 and 5432 are free on your machine. If they are not, edit `APP_PORT` and `DB_PORT` in `.env` to any free ports, or just use the script, which handles this for you.

## Step 3. Look around

You should see the app with **nine meetings already loaded**: a fictional health-tech programme with people and decisions that run across meetings, plus two sample fixtures. The demo data ships inside the repo as a database dump and is restored automatically on first boot, so none of this used your API keys.

Click any meeting. You should see its brief: a summary, the decisions, and the action items with owners, all extracted when the data was built.

## Step 4. Add your keys and ask something

Asking questions calls both APIs, so now you need the keys. If this came to you as a submission, the two demo keys are in the email that delivered it, spend capped and live until 2 August 2026, paste them in and skip the sign ups. Otherwise create your own:

- Anthropic: [console.anthropic.com](https://console.anthropic.com), API keys, create one
- Voyage: [dashboard.voyageai.com](https://dashboard.voyageai.com), API keys, create one

Paste them into `.env` as `ANTHROPIC_API_KEY` and `VOYAGE_API_KEY`, then restart the app container:

```
docker compose up -d
```

Now ask. Good first questions against the demo data:

- *How did the go-live date change over time?* It pulls the story together from more than one meeting.
- *What did Maya commit to across all the meetings?* A person's thread across the whole programme.
- *Was choosing Corvane the right call in hindsight?* A judgement question. It weighs the evidence rather than just quoting it.
- *Did we hire a designer?* No hiring decision was ever made. The app says it could not find one rather than inventing one, and at most points you at the related people it did find. That refusal to guess is deliberate and tested.

**Click the citation chips under any answer.** Each one opens the exact transcript excerpt the claim came from, with the meeting, timestamp and speakers. That is the point of the whole app: every claim shows its receipts.

The answer streams in as it is written, and the citations attach when it finishes.

You can also scope a question to one meeting by selecting the meeting first, and the suggested prompts change to match.

## Step 5. Try it on one of your own meetings

The best test is your own data.

**From Microsoft Teams:** open a meeting that was recorded with transcription, go to the Recap tab, open the Transcript, and download it as a `.vtt` file. In the app, click **Add a meeting**, choose Upload, and pick the file. Teams transcripts carry no date, so there is an optional date field.

**Or paste anything.** Add a meeting, Paste, and drop in plain lines like:

```
Sarah Chen: I think we should ship the dashboard first.
Devraj Nair: Agreed, the export tool can wait until next sprint.
```

Give it a title and it ingests. Timestamps are estimated from speaking pace when there are none, so citations still point at the right moment.

There are also three spare transcripts in `demo-data/upload-me/` kept out of the seed exactly for this. They are in this app's own JSON format rather than VTT; upload them as files the same way.

Upload takes a few seconds per meeting: the transcript is chunked, each chunk gets a line of search context, everything is embedded, and a brief is extracted, all before it lands.

## Step 6. Managing meetings

Every meeting row has a delete control with an inline confirm. Deleting removes the meeting and all its data. Nothing else to it; upload again whenever you like.

## Optional extras

These need Node 20 or newer and your `.env` keys.

**Run the evals.** Eighteen questions with known right answers, including three where the right answer is refusing:

```
npm install
npm run eval
```

**Rebuild the demo data from scratch.** Wipes nothing by itself; it re-ingests the demo transcripts through the full pipeline, which paces itself under the free embedding tier, so allow about twenty minutes:

```
npm run seed
```

If the context step gets interrupted partway, `npm run backfill:contexts demo-data/*.json` repairs the gaps without starting again.
