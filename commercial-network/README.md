# Commercial Network Core v1 — isolated reference implementation

NiteRun Services is evolving toward an AI-native wholesale production and commercial distribution network. Independent operators distribute approved offers; NITERUN or an authorized partner fulfills the offer. Revenue must originate in genuine end-buyer transactions, not recruitment or promised earnings.

## What this branch contains

- `kernel.mjs`: event-replayable **offline fixture** domain logic for operator objectives, partner rights, offer QA, opportunity proposals, budget reservation, work orders, delivery evidence, payment evidence and reconciliation.
- `intelligence.mjs`: scenario-based expected contribution, break-even probability, Wilson binomial intervals and opportunity ranking.
- `../tests/commercial-network.test.mjs` and `../tests/commercial-intelligence.test.mjs`: reproducible Node tests. Run `node --test tests/commercial-network.test.mjs tests/commercial-intelligence.test.mjs`.
- No changes to existing site routes, deployment, authentication, database, billing, or external integrations.

All kernel evidence is explicitly synthetic. The kernel cannot accept an actual verification classification; its real verified revenue stays zero. It is **not** an authenticated server, durable database, external worker, or live marketplace. Replay recovers state from a supplied event history; the caller must persist that history. Actor identity is a trusted input in this offline module, not an authentication mechanism. Never expose apply/read to arbitrary clients.

## Five-system integration contract

| System | Implemented in this branch | Next production integration |
| --- | --- | --- |
| Production | Owned offer scope, unit economics, QA gate, work order, delivery receipt | Standardized fulfillment templates, versioned outputs, acceptance tests, SLA and rework |
| Distribution | Partner proposal, rights evidence, approval, revocation, referral/resale offers | Authorized agreements, territory, pricing, attribution and commission settlement |
| Intelligence | Explicit hypotheses, scenarios, ranking, uncertainty and evidence separation | Approved research adapters, empirical cohort metrics, historical outcomes, calibration and learning reviews |
| Operator | Tenant-scoped fixture objectives, budget caps, pause, authorized orders | Existing authenticated workspaces, roles, scoped persistent jobs and account connections |
| Exchange | Shared approved fixture catalog, order state machine, cost reservation, reconciliation | Durable database transactions, external payment/fulfillment adapters, refund and dispute ledger |

## Proposed first commercial offers (research and validation only)

1. Evidence-backed public-business opportunity report with fixed scope and acceptance criteria.
2. Public website quality/maintenance audit, excluding unauthorized intrusive tests.
3. Structured product catalog cleanup using customer-provided files.
4. Standardized business reporting from authorized exports.
5. Content production package using assets with documented rights and a human QA gate.

Validate willingness to pay, delivery quality, direct cost and support burden before publication. External partner offers remain unavailable until contracts explicitly grant distribution rights, specify compensation, and assign fulfillment, refunds and support. No recruitment-based compensation.

## Next engineering increments

1. Audit existing workspace/auth/role schema and reuse existing NRS services, rather than creating an incompatible identity system.
2. Implement additive server-side catalog and transaction persistence with immutable evidence, transactional budget reservations, versioned offers, membership checks and idempotency. Derive actor and workspace from authenticated server context; never accept claimed role from a client.
3. Run concurrent budget and tenant-isolation tests on an isolated staging database. Use real payment provider and fulfillment receipts only through reviewed adapters. Add explicit returns/refunds/chargebacks, disputes, tax treatment and settlement controls before money movement.
4. Build five real workspace views (production, distribution, intelligence, operator and exchange). Reuse existing activity, evidence and approval surfaces; provide catalog filter, order board, partner rights review, objectives and actual-vs-predicted reporting. Keep research-only/fixture capabilities visibly marked.
5. Implement a persistent job scheduler with leases, bounded retries, deduplication, cancellation and global stop; wire existing approved research worker and validated production capabilities. External inputs are untrusted data. Do not let email or web content grant authority.
6. Add approved partner onboarding, fulfillment execution, delivery evidence and finance reconciliation. Pilot one owned offer with one genuine paying buyer before adding public operator subscriptions. Partner pilots require written rights and independent attribution. No unapproved paid dependencies.

## Release gates

- Existing site build and tests pass without regression.
- New Node tests pass; server-side tenant authorization and concurrent reservation verified.
- Offer QA, actual partner authority, privacy, and evidence provenance demonstrated.
- End-to-end order and payment/refund lifecycle tested with provider test receipts; live settlement remains disabled until reviewed.
- At least one genuine external buyer, authorized order, accepted delivery and independently reconciled contribution before claiming commercial readiness.
- No secrets or customer records in the public repository; no production deploy from this branch without review.

Rollback: leave the branch unmerged or revert its isolated commits. Existing site and database remain untouched.

## Known limitations

This is a narrow executable reference kernel, not the full commercial platform. It has no live persistence, authenticated API, production workforce, email sending, partner agreements, commerce execution, actual orders, or real payment receipts. The state transition model is deliberately single-process; persistent atomic transactions, cancellation/rework, evidence verification, accounting and concurrency need production implementations. Probability ranges are assumptions, not calibrated forecasts. The cohort estimate is descriptive rather than causal.
