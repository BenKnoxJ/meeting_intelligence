# Demo guide

A tour of the app, feature by feature, with a photo per step. To get it running first, see [getting-started.md](./getting-started.md).

## 1. The home screen

![Photo 1, the home screen](images/photo-01-meetings.png)

Meetings sit on the left, loaded from the demo data that ships with the app, adding your own comes later in this guide. The layout is simple by design: pick a meeting, type a question, read a cited answer.

## 2. The meeting debrief

![Photo 2, a meeting selected with its debrief open](images/photo-02-debrief.png)

Click a meeting and its debrief opens: a summary, the decisions made, and the action items with owners, all extracted when the meeting was ingested. Selecting a meeting also gates the chat to it, so you can discuss one meeting on its own, and the suggested prompts change to match. Click "Ask all meetings" to search across everything instead.

## 3. Asking questions

![Photo 3, a specific question answered](images/photo-03-answer.png)

To see the RAG system work, ask something really specific, then something more vague. The app can tell you what happened and it can apply its own read of the meeting too, try "What was the general vibe of this meeting?". Answers are factual, informative and kept short on purpose.

## 4. Sources

![Photo 4, a source opened under an answer](images/photo-04-sources.png)

Every claim carries a numbered source. Click one to see the exact place in the meeting the answer came from. I thought it was worth letting users see their own sources.

## 5. Follow ups and chat memory

![Photo 5, a follow up question in the same chat](images/photo-05-follow-up.png)

Ask a follow up. Chat memory stays in the browser to keep the context, so ask which action item looks most time sensitive, then ask it to pick one and dive deeper. When you're finished, tap "New chat" to drop the context and start again.

## 6. Refusing to guess

![Photo 6, the app declining a question with no answer in the data](images/photo-06-refusal.png)

Ask about something that was never discussed and it says it could not find it instead of making something up. That refusal is deliberate, and the eval tests for it.

## 7. Your own meeting

![Photo 7, uploading a meeting and asking about it](images/photo-07-upload.png)

To see the production parsing, chunking, embedding and retrieval in real time, add a meeting of your own. If you're the organiser in Microsoft Teams, find a meeting with transcription turned on, download the .vtt file, and watch the ingestion and meeting intelligence happen live. Not on Teams? Paste plain transcript lines instead. Either way, you're now querying your own data.
