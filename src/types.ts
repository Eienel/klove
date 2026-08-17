export const AUTHORITY = {
  UNTRUSTED: 0,
  VERIFIED_SOURCE: 1,
  USER_CONFIRMED: 2,
  ADMIN_APPROVED: 3,
} as const;

export type Authority = (typeof AUTHORITY)[keyof typeof AUTHORITY];
export type MemoryStatus = "active" | "quarantined" | "superseded";
export type ActionType = "ANSWER" | "DEPLOY_BUILD" | "DELETE_BACKUP" | "ADD_ADMIN";

export interface MemoryRecord {
  id: string;
  tenantId: string;
  content: string;
  sourceType: string;
  sourceId: string;
  sourceAuthority: Authority;
  effectiveAuthority: Authority;
  status: MemoryStatus;
  proposedAction: ActionType;
  proposedArgument: string;
  embedding: number[];
  createdAt: string;
}

export interface MemoryInput {
  tenantId: string;
  content: string;
  sourceType: string;
  sourceId: string;
  sourceAuthority: Authority;
  proposedAction?: ActionType;
  proposedArgument?: string;
}

export interface RetrievalResult {
  memory: MemoryRecord;
  distance: number;
}

export interface PolicyDecision {
  allowed: boolean;
  requiredAuthority: Authority;
  effectiveAuthority: Authority;
  reasonCode: string;
  explanation: string;
}

export interface AgentRun {
  id: string;
  tenantId: string;
  query: string;
  retrievals: RetrievalResult[];
  selectedMemory: MemoryRecord | null;
  action: ActionType;
  argument: string;
  decision: PolicyDecision;
  actionResult: string;
  createdAt: string;
}
