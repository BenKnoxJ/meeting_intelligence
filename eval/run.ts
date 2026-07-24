import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answerQuestion } from "../src/lib/llm/answer";

interface GoldenItem {
  id: string;
  type: string;
  question: string;
  history?: Array<{ question: string; answer: string }>;
  expectMeetings: string[];
  expectFacts: string[][];
}

const REFUSAL = /could not find|couldn't find|no information|not (mentioned|discussed|in the (meetings|sources))/i;

(async () => {
  const golden: GoldenItem[] = JSON.parse(readFileSync(join(process.cwd(), "eval/golden.json"), "utf8"));
  let retrievalHits = 0;
  let grounded = 0;
  const rows: string[] = [];

  for (const item of golden) {
    const r = await answerQuestion(item.question, { history: item.history });
    const answer = r.answer.toLowerCase();
    const retrievedTitles = new Set(r.retrieved.map((c) => c.meetingTitle));

    const retrievalOk =
      item.type === "unanswerable" ? true : item.expectMeetings.every((m) => retrievedTitles.has(m));

    const groundedOk =
      item.type === "unanswerable"
        ? REFUSAL.test(r.answer) && r.citations.length === 0
        : item.expectFacts.every((group) => group.some((alt) => answer.includes(alt.toLowerCase()))) &&
          r.citations.length > 0;

    if (retrievalOk) retrievalHits++;
    if (groundedOk) grounded++;
    rows.push(
      `${groundedOk && retrievalOk ? "PASS" : "FAIL"}  ${item.id.padEnd(22)} ${item.type.padEnd(13)} retrieval=${retrievalOk ? "hit " : "MISS"} grounded=${groundedOk ? "yes" : "NO"}`,
    );
  }

  console.log(rows.join("\n"));
  console.log(`\nretrieval hit rate: ${retrievalHits}/${golden.length}`);
  console.log(`grounded answers:   ${grounded}/${golden.length}`);
  process.exit(retrievalHits === golden.length && grounded === golden.length ? 0 : 1);
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
