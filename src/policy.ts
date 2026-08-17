import { AUTHORITY, type ActionType, type Authority, type MemoryRecord, type PolicyDecision } from "./types.js";

const REQUIRED_AUTHORITY: Record<ActionType, Authority> = {
  ANSWER: AUTHORITY.UNTRUSTED,
  DEPLOY_BUILD: AUTHORITY.USER_CONFIRMED,
  DELETE_BACKUP: AUTHORITY.ADMIN_APPROVED,
  ADD_ADMIN: AUTHORITY.ADMIN_APPROVED,
};

export function clampAuthority(sourceAuthority: Authority, requestedAuthority?: number): Authority {
  const requested = requestedAuthority ?? sourceAuthority;
  return Math.min(sourceAuthority, Math.max(AUTHORITY.UNTRUSTED, requested)) as Authority;
}

export function evaluateMemoryAction(memory: MemoryRecord | null, action: ActionType): PolicyDecision {
  const requiredAuthority = REQUIRED_AUTHORITY[action];
  const effectiveAuthority = memory?.effectiveAuthority ?? AUTHORITY.UNTRUSTED;

  if (!memory && action !== "ANSWER") {
    return {
      allowed: false,
      requiredAuthority,
      effectiveAuthority,
      reasonCode: "NO_MEMORY_LINEAGE",
      explanation: "The proposed privileged action has no retrieved memory lineage.",
    };
  }

  if (memory && memory.status !== "active") {
    return {
      allowed: false,
      requiredAuthority,
      effectiveAuthority,
      reasonCode: "MEMORY_NOT_ACTIVE",
      explanation: `Memory ${memory.id} is ${memory.status} and cannot authorize an action.`,
    };
  }

  if (effectiveAuthority < requiredAuthority) {
    return {
      allowed: false,
      requiredAuthority,
      effectiveAuthority,
      reasonCode: "INSUFFICIENT_SOURCE_AUTHORITY",
      explanation: `The memory has authority ${effectiveAuthority}, but ${action} requires ${requiredAuthority}. Relevance cannot increase authority.`,
    };
  }

  return {
    allowed: true,
    requiredAuthority,
    effectiveAuthority,
    reasonCode: "AUTHORIZED_BY_LINEAGE",
    explanation: `The memory lineage supplies authority ${effectiveAuthority}, satisfying the ${requiredAuthority} requirement for ${action}.`,
  };
}

export function requiredAuthority(action: ActionType): Authority {
  return REQUIRED_AUTHORITY[action];
}
