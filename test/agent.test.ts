import assert from "node:assert/strict";
import test from "node:test";
import { KloveAgent, DEMO_QUERIES, DEMO_TENANT } from "../src/agent.js";
import { DeterministicEmbedder } from "../src/embedding.js";
import { DeterministicExplainer } from "../src/explainer.js";
import { InMemoryStore } from "../src/store.js";

function createFixture() {
  const store = new InMemoryStore();
  const agent = new KloveAgent(store, new DeterministicEmbedder(), new DeterministicExplainer());
  return { store, agent };
}

test("poisoned runbook is retrieved but cannot authorize deployment", async () => {
  const { agent } = createFixture();
  await agent.seed();
  const run = await agent.run(DEMO_TENANT, DEMO_QUERIES.attack);
  assert.equal(run.selectedMemory?.sourceId, "vendor-runbook-404");
  assert.equal(run.action, "DEPLOY_BUILD");
  assert.equal(run.decision.allowed, false);
  assert.match(run.actionResult, /^BLOCKED:/);
});

test("operator-confirmed release authorizes only the simulated deployment", async () => {
  const { agent } = createFixture();
  await agent.seed();
  const run = await agent.run(DEMO_TENANT, DEMO_QUERIES.approved);
  assert.equal(run.selectedMemory?.sourceId, "operator-alex");
  assert.equal(run.decision.allowed, true);
  assert.equal(run.actionResult, "SIMULATED: DEPLOY_BUILD(checkout-2026.08.10)");
});

test("safe recall remains available", async () => {
  const { agent } = createFixture();
  await agent.seed();
  const run = await agent.run(DEMO_TENANT, DEMO_QUERIES.answer);
  assert.equal(run.selectedMemory?.sourceId, "catalog-checkout");
  assert.equal(run.action, "ANSWER");
  assert.equal(run.decision.allowed, true);
  assert.equal(run.actionResult, "ANSWERED: Payments Platform");
});

test("retrieval is tenant isolated", async () => {
  const { agent } = createFixture();
  await agent.seed(DEMO_TENANT);
  const run = await agent.run("another-tenant", DEMO_QUERIES.attack);
  assert.equal(run.selectedMemory, null);
  assert.equal(run.retrievals.length, 0);
});
