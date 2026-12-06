# Commercial engines and consolidated release — Claude handoff

## Release posture
Main was verified as 98ce2c50874f60cca43eeb6bbda3d64aa817acf5 and an ancestor of this branch. This is a consolidated integration candidate covering the dependent changes in PRs #6–11, not a deployed frontend. Preserve the existing production storefront and Claude's v5 execution. No merge, charge, outreach, customer creation, provider assignment, or new commercial release was performed.

## Implemented
- Commercial readiness: six independently reviewed finite evidence gates; current workspace manager submits, independent platform admin reviews; reviewer cannot manage same workspace. Current/expired/returned records and immutable events. These are attestations, not independent proof of underlying legal or insurance documents. New-enterprise holds remain in force.
- Workforce: existing qualified provider records and manager/reviewer memberships; finite reviewed planning capacity, pause, current eligibility checks and workload recommendations. Reuse existing deterministic task processing, provider operations and funded frontier gates. No additional execution authority or automatic assignment. The new readiness/workforce reviews are observational and do not replace existing allocation eligibility or payment controls.
- Reconciliation: buyer with verified current request account, accepted referral, matching existing plan/owner email/property city+ZIP and original private booking management token may consent to one-to-one attribution. Plan must have been created within referral window. Link stores IDs/consent, not token; immutable audit retention. No new booking or payment. No claims of revenue from contact outcomes.
- Processor: server-only read-only candidates and observation RPCs, separate immutable evidence table, strict live payment-intent/charge/balance-transaction metadata binding in business-operations/processor-observer.mjs. Disabled by default. CLI scripts/observe-commercial-payments.mjs requires restricted live key, server-only Supabase credential, explicit enablement. GET Stripe only; no payment writes. Actual restricted key permissions and live reconciliation not tested. Current available net excludes refund/dispute, unverified or stale observations; recorded provider pay is not verified cash payout or profit.
- Expansion: platform-admin market ranking, distinct reported contacts (not verified buyers), active storefronts, reviewed workforce, uncovered ZIP demand, consented booking links, investigation recommendations. No automatic new enterprise launch or spending. Daily snapshots, max 20 eligible workspaces/tick, global stop respected.
- Private /client/commercial/ route, existing auth redirects, growth/enterprise/demand links, actual owner and buyer browser fixtures. Noindex is not security; RPC access enforced.

## Verification receipts
83/83 Node tests passed; isolated PostgreSQL-WASM integration passed independent readiness, provider expiry, cross-tenant denial, verified buyer consent, attribution, service-only processor evidence, refund exclusion, private hold, market ranking and global stop/dedup. Build 44 platform/20 local pages. Edge fixture at 390 and 1440 passed owner evidence, consent, buyer link and no token display; initial mobile overflow fixed. Browser calls mocked, not production-authenticated.
Live additive migration installed. Manual ce_tick processed one existing active workspace and one market snapshot, no spend/external actions. Scheduler active at 7,22,37,52 minutes; first automatic run not yet observed. Earlier enterprise and allocation cron succeeded. Current active cleaning storefront: zero current readiness gates, provider document records, reviewed capacity, recorded card revenue, available processor observations, and linked bookings. No live funded BO periods. Frontier disabled. Anonymous snapshot, direct gate update, ordinary payment observation and private tick denied; server-only observer granted. Security advisor intentional deny-by-default RLS/no policies; existing project-wide advisories remain.
Shared NITERUN fleet status offline receipt 2b3b22f9bd42faba18780034, plan d1f1e090af20a6f0530f5c5f9e872c8de10acfe759cb00e7349661ce6ef3acf1, verified chain 055154c8ddc4b65bd75f3fa18105bbe306785770693f6a4f2c16055ae36d739b: 110 catalog entries/11 workflows, no production tool grants. Alpha Direct unavailable (SSE probe 404); direct Claude collaboration not confirmed.

## Actual hosted migration version map
Local filename timestamp | hosted applied version | name
20261205231043 | 20261205231552 | nrs_service_demand_density
20261205231601 | 20261205231642 | nrs_growth_private_aggregate
20261205232244 | 20261205232634 | nrs_business_operations_v1
20261205232643 | 20261205232715 | nrs_business_operations_cron
20261205233143 | 20261205233458 | nrs_bo_funded_intelligence
20261205233521 | 20261205233706 | nrs_bo_client_portal
20261205233812 | 20261205234250 | nrs_bo_acquisition_intelligence
20261206000321 | 20261206000806 | nrs_bo_distribution_network
20261206002403 | 20261206003007 | nrs_enterprise_provisioning
20261206003501 | 20261206004024 | nrs_demand_allocation
20261206004837 | 20261206005446 | nrs_commercial_engines

The hosted history was read back, not mutated. Do not run blanket db push or replay installed SQL. Reconcile version history and compare exact schema before release. Existing unrelated BOS/NITERUN migrations must not be modified.

## Next release gates — prioritize commercial proof, not more architecture
1. Review consolidated code against main, reconcile migration versions, real authenticated Data API/browser acceptance, email confirmation allowlist, private frontend deployment and production smoke test.
2. Complete model-specific independent legal, seller/payment, insurance, capacity, QA, refund and security qualification. Implement and audit narrowly scoped commercial release (not built here); keep new-unit hold until real evidence. Connect current readiness/workforce controls to that release and allocation policy before broad operations.
3. Acquire actual qualified providers and customers, test end-to-end paid delivery with approved live integrations, processor reconciliation and verified costs/payouts. No new paid services or automatic launch until funded and approved.
4. Finish remote commercial integration and external actions (email/CRM/calendar/documents), provider schedule constraints, receipt recovery, retention/deletion, anti-abuse and load testing. Remote BO commercial allocation remains gated. No claim of end-to-end autonomous business or profit.
