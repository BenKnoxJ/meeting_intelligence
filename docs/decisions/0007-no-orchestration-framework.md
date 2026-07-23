# ADR 007 - No orchestration framework

Decision: I'm building the pipeline as ordinary code rather than a named orchestration framework.

Reason: The app requires a simple flow: parse, chunk, embed, store, retrieve, and answer. At this stage, with this infrastructure and feature set, using a named orchestration framework like LangGraph would be overkill. If the app grew into multi step agent workflows, for example agents that plan follow up actions, chase action items across other systems like email or ticketing, or coordinate with each other, then that is where an agent framework would probably earn its place.
