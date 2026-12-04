# NITERUN Commercial Network — development pilot

This is an **isolated, local-only synthetic commercial network pilot** for the five-system model: production, distribution, intelligence, operator and exchange. It is not the live niterunservices.com application, a production database, or an autonomous workforce. No external orders, messages, listings, payments or commercial commitments occur.

## Run the pilot

Requires Node.js 22.13+ (Node 24 recommended). No npm dependencies, external API calls or paid services are required.

Set a private SQLite database path outside the Git repository and two different, randomly generated local tokens of at least 32 characters. Do not commit tokens or use customer credentials. On PowerShell:

```powershell
$env:NRS_PILOT_DB = Join-Path $env:TEMP ('nrs-pilot-' + [guid]::NewGuid().ToString('N') + '.sqlite')
$env:NRS_PILOT_ADMIN_TOKEN = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
$env:NRS_PILOT_OPERATOR_TOKEN = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
npm run commercial:pilot
```

Open http://127.0.0.1:8787 on that same machine. In another shell, obtain the tokens from your own private configuration; do not send them through chat. Sign in with the administrator token and initialize the fixture catalog. Disconnect and connect with the operator token. Run a sample production job, create an objective, evaluate economic scenarios, propose a buyer hypothesis and an order. Administrator-controlled synthetic evidence is required for later order transitions. The advanced command form accepts fixture commands from the authenticated role only. An optional distinct NRS_PILOT_OPERATOR_B_TOKEN exposes a second fixture tenant.

The server binds to loopback only; do not expose it via a reverse proxy or deploy it to the public website. The token identities are deliberately fixed test actors, not actual member authentication. All source input must be synthetic or non-sensitive for this pilot. Tokens are kept in browser memory only. Local SQLite data is not encrypted and should not contain real customer records. Existing NRS/Supabase accounts and deployments remain unchanged.

## Implemented capabilities

- `kernel.mjs`: explicit operator, partner, offer, opportunity, order and evidence transitions; budget limits; idempotent commands; append-only replay; emergency stop. Evidence is synthetic and cannot represent verified commercial revenue.
- `intelligence.mjs`: assumption-based scenario estimates, expected contribution, break-even probability, Wilson intervals and ranking. Estimates are not calibrated predictions.
- `production.mjs`: bounded product catalog normalization/deduplication and contribution reporting, with validation and QA exceptions. Inputs are customer-supplied/unverified. No model inference or third-party fulfillment is invoked.
- `pilot-store.mjs`: private SQLite event and deliverable persistence; serialized write transactions, atomic command batches, idempotency, bounded history, tenant-specific deliverable retrieval and recovery by replay. Intended for a small local lab, not production throughput.
- `pilot-seed.mjs`: synthetic catalog, two operator fixtures and partner-rights/QA evidence.
- `pilot-server.mjs`: loopback HTTP server, bearer token role binding, same-origin enforcement, bounded JSON input and strict content security policy.
- `pilot-ui.*`: functional five-system operator interface with actual local state, production jobs, economic calculations, objectives and exchange proposals.

## Verification

Run `npm run check` for repository tests and site build. The existing platform and site suites both rebuild the same output folder, so the npm test script serializes test files. The pilot persistence and HTTP tests require Node 22.13+ and are skipped on earlier versions; the pure-domain and production tests are independent of SQLite. Run `node --test --test-concurrency=1 tests/commercial-*.test.mjs` for only the commercial network.

## Production integration still required

1. Adapt the domain transitions to the existing authenticated NRS workspaces, deriving identity and membership from server-verified sessions, never client-supplied actor objects.
2. Implement durable shared database transactions, actual verified evidence adapters and production-grade financial settlement, including corrections/refunds and reconciliation.
3. Add durable job scheduling, vetted capability dispatch, cancellation and bounded retries, provider spend limits, actual deliverable acceptance and human review.
4. Contract and verify partner rights; prove real buyer demand and lawful commercial delivery before making offers available.
5. Integrate real account authorization and approved API adapters. Keep external sending, paid activation and money movement disabled until tested and explicitly authorized.

Do not merge or publish this local fixture as a commercially ready system. No synthetic order, delivery, payment or financial result may be treated as actual revenue.

## Persistent workforce (build 3)

The local server now starts a bounded scheduler loop automatically. Missions persist in SQLite, run at most five per tick, honor the existing pause/global-stop controls, expire, retry at most three consecutive failures, and write append-only receipts. Open the Workforce view to select a fixture objective, schedule one of eight allowlisted capabilities, and inspect its result. A mission is bounded to 25 successful executions and 30 days; local server downtime does not cause a backlog burst. Production/learning/discovery outputs are fixture or supplied-input analyses, not verified commercial revenue. The authenticated website dashboard has a read-only bridge to its existing session-scoped research and approval data; it is not a background dispatch system. See [WORKFORCE_BLUEPRINT.md](WORKFORCE_BLUEPRINT.md) for the exact authority model, learning process, and production gates.
