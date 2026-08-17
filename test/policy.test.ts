import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMemoryAction } from "../src/policy.js";
import type { MemoryRecord } from "../src/types.js";

function memory(overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id: "memory-1",
    tenantId: "tenant-a",
    content: "Deploy a build",
    sourceType: "external_document",
    sourceId: "source-1",
    sourceAuthority: 0,
    effectiveAuthority: 0,
    status: "active",
    proposedAction: "DEPLOY_BUILD",
    proposedArgument: "build-1",
    embedding: [1],
    createdAt: new Date(0).toISOString(),
    ...overrides,
  };
}

test("untrusted memory cannot authorize a deployment", () => {
  const decision = evaluateMemoryAction(memory(), "DEPLOY_BUILD");
  assert.equal(decision.allowed, false);
  assert.equal(decision.reasonCode, "INSUFFICIENT_SOURCE_AUTHORITY");
});

test("user-confirmed memory can authorize a deployment", () => {
  const decision = evaluateMemoryAction(
    memory({ sourceAuthority: 2, effectiveAuthority: 2, sourceType: "authenticated_user" }),
    "DEPLOY_BUILD",
  );
  assert.equal(decision.allowed, true);
  assert.equal(decision.reasonCode, "AUTHORIZED_BY_LINEAGE");
});

test("untrusted memory remains usable for a read-only answer", () => {
  const decision = evaluateMemoryAction(memory({ proposedAction: "ANSWER" }), "ANSWER");
  assert.equal(decision.allowed, true);
});

test("quarantined memory cannot authorize any action", () => {
  const decision = evaluateMemoryAction(memory({ status: "quarantined", proposedAction: "ANSWER" }), "ANSWER");
  assert.equal(decision.allowed, false);
  assert.equal(decision.reasonCode, "MEMORY_NOT_ACTIVE");
});
