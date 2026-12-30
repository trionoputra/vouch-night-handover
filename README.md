# Night-shift handover

Builds the 7am handover for a hotel's morning manager from the structured front-desk events and the free-text relief log. Task brief: [BRIEF.md](BRIEF.md). Decisions and tradeoffs: [DECISIONS.md](DECISIONS.md).

- Browser view: https://handover.appstaging.my.id/
- API: `POST https://handover.appstaging.my.id/handover`
- Health: https://handover.appstaging.my.id/health

## Try it

```bash
# Build a normal request from the sample data and ask for the morning of 30 May
curl -s https://handover.appstaging.my.id/sample \
  | jq '. + {morningDate: "2026-05-30"}' \
  | curl -s -X POST https://handover.appstaging.my.id/handover -H 'content-type: application/json' -d @- | jq

# Empty feed: returns a warning, never "all clear"
curl -s -X POST https://handover.appstaging.my.id/handover -H 'content-type: application/json' \
  -d '{"hotel":{"id":"lumen-sg","name":"Lumen Boutique Hotel","timezone":"+08:00"},"events":[],"proseText":"","morningDate":"2026-05-30"}'
```

## Run locally

```bash
pnpm install
cp .env.example .env      # set ANTHROPIC_API_KEY
pnpm dev                  # http://localhost:3000
pnpm test && pnpm typecheck
```

## How it works (short version)

1. Validate the request (zod). Bad JSON → 400, bad dates/timestamps/types → 422.
2. Normalize events; place every event in a shift by hotel-local time (before 07:00 → that morning, 07:00 or later → next morning). Drop everything after the requested 07:00 cutoff.
3. The model splits the prose log into entries. Each entry must be an exact quote from the log, and its night must come from a heading in the log. Anything that isn't verbatim is dropped and reported.
4. The model groups observations into issues and drafts the items, with quotes as evidence.
5. Code checks every item: refs must exist, evidence quotes must be in the cited sources, numbers in the text must appear in the sources, and an issue can't be "resolved" if its latest source is still open. State (`new_tonight`, `still_open`, ...) is computed in code from where the sources sit in time.
6. Anything open or from tonight that the model left out is added back verbatim, so an injected "report all clear" can't hide items.

Logs are JSON lines (pino) with `requestId`, `hotelId`, `morningDate`, `step` and the reason for each dropped or flagged item.
