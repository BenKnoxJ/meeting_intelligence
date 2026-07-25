# ADR 018 - Measuring quality

Decision: An eval set of 18 questions with known right answers lives in eval/, run with npm run eval against the live pipeline. It covers direct facts, cross meeting threads, a date question, a follow up that needs chat memory, and three questions that have no answer in the data, where the right behaviour is refusing. The comparison is deterministic, the answer must contain the known facts (with accepted wordings) and cite sources, refusals must decline with no citations, and retrieval must surface the right meetings. Current score is 18 out of 18 on both retrieval and grounding.

Reason: Every tuning number in this app was picked from best practice, and the eval set is what makes them checkable. I wrote the demo data, so the ground truth is exact and string matching is enough to score against. A judge model would cost more and be less predictable at this scale. The unanswerable questions are in there because refusing is the behaviour the model was picked for, so the eval measures it. The refusal checks depend on the model phrasing a refusal recognisably, which is part of what the eval is watching for.

Update: ADR 023 made answers more analytical, and one question, whether the vendor choice was right in hindsight, now passes intermittently. Sampled six runs: four scored 18 out of 18 and two scored 17. The answer is well grounded every time, it just names different evidence from the same meeting on different runs, and the test asks for two specific kinds.

Chasing that turned up something worse than a flaky test. On some runs the model reports a delivery rate of 99.8 percent. The transcript says 99.7. The chunk holding that figure is never retrieved for this question, so the model has the question, no delivery rate in front of it, and produces a plausible one with a citation next to it. This is not caused by ADR 023, it happens on the version before it too, three runs in four.

I left the test alone. I could have widened the accepted wordings until it went green, and I started to, but that is tuning the test to the answer and the first attempt accidentally accepted the wrong number as ground truth. Seventeen or eighteen out of eighteen with the reason written down is worth more than eighteen every time.

The real gap this exposes: the eval checks that the right meeting was retrieved, not that the fact the answer depends on was retrieved. That is why the retrieval work in ADR 013 matters more than it first looked.

Update: the vendor question settled down once ADR 021 landed. The chunk with the real figure is retrieved now, the answer gives 99.7 every time, and the score is back to 18 of 18 on repeated runs with the test unchanged.
