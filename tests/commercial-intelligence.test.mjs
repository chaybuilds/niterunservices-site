import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateOpportunity,cohortEstimate,rankOpportunities} from '../commercial-network/intelligence.mjs';
const sample={"priceCents":75000,"costCents":25000,"acquisitionCents":1000,"downsideCents":2000,"probabilityLow":0.1,"probabilityBase":0.5,"probabilityHigh":0.8};
test('scenario estimates are explicit, uncertain, and ranked',()=>{const r=evaluateOpportunity(sample);assert.equal(r.scenarioCents.base,23000);assert.equal(r.scenarioCents.low,2200);assert.equal(r.recommendation,'candidate_for_review');assert.equal(r.classification,'assumption_based_forecast');assert.ok(r.breakEvenProbability>0);assert.equal(rankOpportunities([{id:'a',...sample},{id:'b',...sample,probabilityLow:0,probabilityBase:.1,probabilityHigh:.2}])[0].id,'a');});
test('uncertainty is not zero with zero observations of success',()=>{const c=cohortEstimate({successes:0,trials:10});assert.ok(c.interval95.high>.2);assert.equal(c.classification,'sample_estimate_not_causal');assert.throws(()=>cohortEstimate({successes:11,trials:10}));});
test('invalid financial and probability assumptions fail closed',()=>{assert.throws(()=>evaluateOpportunity({...sample,costCents:-1}));assert.throws(()=>evaluateOpportunity({...sample,probabilityLow:.9}));assert.equal(evaluateOpportunity({...sample,costCents:100000}).recommendation,'reject');});
