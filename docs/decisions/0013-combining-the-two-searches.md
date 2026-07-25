# ADR 013 - Combining the two searches

Decision: Both searches run at the same time and each brings back its best 30 chunks. The two lists are merged by position with reciprocal rank fusion. The top 20 go to the model with the meeting, timestamps and speakers attached. A search can be limited to one meeting. Weak results still come back with their scores, and the answer step decides when to say it doesn't know.

Reason: The two searches score in different units, so you can't just add the scores together. Merging by position avoids that, and a chunk both searches found beats one that only turned up in a single list. The constant is 60 because that's what the paper that introduced it used and what Elasticsearch ships as its default. The exact number barely matters so I didn't tune it. Anthropic tested giving Claude 5, 10 and 20 chunks and 20 answered best, so I used 20. Each search returns 30 so there's more to choose from than the 20 that get through. Contextual retrieval would roughly halve retrieval misses but needs an AI call per chunk at upload, so it's on the with more time list.

Update: contextual retrieval came off the with more time list. A real miss showed up, a chunk that answers a vendor question without ever naming the vendor, and ADR 021 covers what was built to fix it.
