# Persistent workforce and discovery blueprint v1

## Mission

NITERUN Services is a wholesale production and commercial distribution network. An operator sets a measurable objective, selects authorized capabilities, specifies budget and scope, and observes evidence of execution. The workforce must pursue an objective without requiring repeated prompts, but never inherit authority from model output or external data.

## State and authority

```
Objective + approved capability + bounded schedule
  -> durable mission registry
  -> due-task scheduler
  -> recheck identity, scope, pause, expiry, budget and capability version
  -> execute allowlisted capability
  -> atomic result receipt + mission state
  -> observation / hypothesis / expected outcome / learning review
  -> owner-reviewed intervention (no automatic permission expansion)
```

Local fixture implementation: SQLite BEGIN IMMEDIATE serializes schedule execution and result persistence. Due dates survive restart; missed cycles are not replayed in a burst. The process polls every five seconds, max five executions per tick; each mission is bounded to 25 completed runs, 3 consecutive failures, a minimum 60-second interval and a maximum 30-day lifetime. Synchronous bounded work commits with its receipt or rolls back on process failure. A production external executor needs leases, fencing tokens, heartbeat renewal, provider-side idempotency and outbox/inbox reconciliation; never treat this local transaction model as exactly-once external execution.

## Capability routing

| Capability | Implemented authority | Output |
| --- | --- | --- |
| production.catalog | local fixture | normalized rows, exceptions and QA |
| production.report | local fixture | contribution report |
| distribution.coverage | local fixture | offer and rights coverage gaps |
| intelligence.scan | local fixture | scenario-ranked offers and changes since previous successful scan |
| intelligence.learning | local fixture | observed simulated margin error, sample uncertainty, review proposal |
| intelligence.discovery | local fixture | new owned-offer bundle hypotheses, economics, counterevidence and experiment design |
| operator.progress | local fixture | target progress and next action proposal |
| exchange.audit | local fixture | reserved/spent budget consistency |
| acquisition.discover_v1 | existing signed-in NRS research service | public business records and website checks, drafts for manual review |

The NRS dashboard bridge reads only fixed, workspace-scoped tables through the existing authenticated client. It rechecks membership, session continuity and global/workspace controls. It classifies research evidence as observations, not verified buyer intent or revenue. Existing objective and approval pages remain the authorization/action boundary. No customer credentials are copied to the local pilot, no new service-role access is introduced, and no background dispatch of live NRS research has been enabled.

## Commercial discovery and learning

1. Observe current authorized offers and past fixture outcomes.
2. Generate bounded offer combinations only from owned approved offers; never assume external partner rights allow bundling.
3. Rank under explicit low/base/high probability, cost, downside and discount assumptions.
4. Record counterevidence and a testable intervention. Require an experiment budget, sample size, allocation, primary metric and stop rule before any real buyer experiment.
5. Observe independently reconciled paid orders and quality outcomes in the future production system. Compare forecast and observed contribution, report uncertainty and retain counterevidence.
6. Propose changes for human review. Do not self-promote unvalidated assumptions, simulated success, new permissions, pricing or model policies.

The local discovery and learning receipts are synthetic. A proposed bundle is not a commercially available offer or scientific breakthrough. Authenticated research records do not establish demand; external commercial results require buyer intent, agreed rights, delivery and settlement evidence.

## Production integration gates

- Audit existing NIKO/Jarvis and Capability Engine manifests, model qualification and usage entitlements. Use an explicit capability contract and version; no arbitrary shell/tool dispatch.
- Implement server-side delegation records bound to a verified workspace manager and objective, with exact capability, scope, expiration, run count, budget, revocation and audit. Recheck membership/authority before every claim and execution, without retaining browser bearer or refresh tokens.
- Use separate staging database migrations and test tenant isolation, simultaneous claims, idempotency, scheduler recovery and hard-stop behavior before deployment. Verify grants/RLS for every exposed table; do not expose privileged service credentials.
- Audit the existing research worker before recurring external dispatch: network egress and redirect/DNS/IP controls, lease fencing and cancellation, research-mode draft behavior, source rate limits, idempotent evidence and data handling. The current bridge is intentionally read-only; the existing explicit user-controlled workflow remains unchanged.
- Wire vetted inference and production capabilities only when the model and entitlement gates are verified. Enforce spend caps, output schemas, QA and explicit approval for external effects.
- Add actual transaction receipts and refund/cost reconciliation before updating real-world profitability or calibration. Never use fixture metrics to claim commercial readiness.

## Test and operating procedure

Run `npm run check` under Node 24. The local pilot starts a bounded scheduler when `npm run commercial:pilot` is launched using private environment configuration. Set up a fixture objective, open Workforce, schedule one capability and refresh to view its receipt. Schedule discovery with explicit assumptions. Stop the local server to stop work; restart with the same private SQLite path to recover active schedules. The server is local only; do not expose it to the public internet or store private customer records. See README for startup.

No production deployment, real customer dispatch, external commercial action or model billing is authorized by this blueprint.
