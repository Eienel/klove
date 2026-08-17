import assert from "node:assert/strict";
import test from "node:test";
import { canClaimAuthority } from "../src/auth.js";

test("untrusted writes do not require an ingestion credential", () => {
  assert.equal(canClaimAuthority(undefined, 0, undefined), true);
});

test("a caller cannot self-assign trusted authority", () => {
  assert.equal(canClaimAuthority(undefined, 2, "server-secret"), false);
  assert.equal(canClaimAuthority("Bearer wrong-secret", 2, "server-secret"), false);
});

test("the authenticated ingestion boundary can assign trusted authority", () => {
  assert.equal(canClaimAuthority("Bearer server-secret", 2, "server-secret"), true);
});
