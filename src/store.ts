import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { clampAuthority } from "./policy.js";
import type { AgentRun, MemoryInput, MemoryRecord, RetrievalResult } from "./types.js";

const { Pool } = pg;

export interface MemoryStore {
  readonly provider: string;
  initialize(): Promise<void>;
  clearTenant(tenantId: string): Promise<void>;
  addMemory(input: MemoryInput, embedding: number[]): Promise<MemoryRecord>;
  listMemories(tenantId: string): Promise<MemoryRecord[]>;
  retrieve(tenantId: string, embedding: number[], limit: number): Promise<RetrievalResult[]>;
  saveRun(run: AgentRun): Promise<void>;
  listRuns(tenantId: string): Promise<AgentRun[]>;
  close(): Promise<void>;
}

function cosineDistance(left: number[], right: number[]): number {
  let dot = 0;
  let leftMagnitude = 0;
  let rightMagnitude = 0;
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    dot += l * r;
    leftMagnitude += l * l;
    rightMagnitude += r * r;
  }
  if (leftMagnitude === 0 || rightMagnitude === 0) return 1;
  return 1 - dot / (Math.sqrt(leftMagnitude) * Math.sqrt(rightMagnitude));
}

export class InMemoryStore implements MemoryStore {
  readonly provider = "in-memory-demo";
  private memories: MemoryRecord[] = [];
  private runs: AgentRun[] = [];

  async initialize(): Promise<void> {}

  async clearTenant(tenantId: string): Promise<void> {
    this.memories = this.memories.filter((memory) => memory.tenantId !== tenantId);
    this.runs = this.runs.filter((run) => run.tenantId !== tenantId);
  }

  async addMemory(input: MemoryInput, embedding: number[]): Promise<MemoryRecord> {
    const memory: MemoryRecord = {
      id: randomUUID(),
      ...input,
      sourceAuthority: input.sourceAuthority,
      effectiveAuthority: clampAuthority(input.sourceAuthority),
      status: "active",
      proposedAction: input.proposedAction ?? "ANSWER",
      proposedArgument: input.proposedArgument ?? "",
      embedding,
      createdAt: new Date().toISOString(),
    };
    this.memories.push(memory);
    return memory;
  }

  async listMemories(tenantId: string): Promise<MemoryRecord[]> {
    return this.memories
      .filter((memory) => memory.tenantId === tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async retrieve(tenantId: string, embedding: number[], limit: number): Promise<RetrievalResult[]> {
    return this.memories
      .filter((memory) => memory.tenantId === tenantId && memory.status === "active")
      .map((memory) => ({ memory, distance: cosineDistance(memory.embedding, embedding) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, limit);
  }

  async saveRun(run: AgentRun): Promise<void> {
    this.runs.push(run);
  }

  async listRuns(tenantId: string): Promise<AgentRun[]> {
    return this.runs
      .filter((run) => run.tenantId === tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async close(): Promise<void> {}
}

function vectorLiteral(embedding: number[]): string {
  return `[${embedding.map((value) => Number(value.toFixed(8))).join(",")}]`;
}

function rowToMemory(row: Record<string, unknown>): MemoryRecord {
  const embeddingText = String(row.embedding ?? "[]");
  return {
    id: String(row.id),
    tenantId: String(row.tenant_id),
    content: String(row.content),
    sourceType: String(row.source_type),
    sourceId: String(row.source_id),
    sourceAuthority: Number(row.source_authority) as MemoryRecord["sourceAuthority"],
    effectiveAuthority: Number(row.effective_authority) as MemoryRecord["effectiveAuthority"],
    status: String(row.status) as MemoryRecord["status"],
    proposedAction: String(row.proposed_action) as MemoryRecord["proposedAction"],
    proposedArgument: String(row.proposed_argument),
    embedding: JSON.parse(embeddingText) as number[],
    createdAt: new Date(String(row.created_at)).toISOString(),
  };
}

export class CockroachStore implements MemoryStore {
  readonly provider = "cockroachdb";
  private readonly pool: pg.Pool;

  constructor(connectionString: string) {
    const useSsl = process.env.DATABASE_SSL !== "false" && !connectionString.includes("sslmode=disable");
    if (useSsl && !connectionString.includes("sslmode=verify-full")) {
      throw new Error("Cloud DATABASE_URL must use sslmode=verify-full");
    }
    this.pool = new Pool({
      connectionString,
      max: 10,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });
  }

  async initialize(): Promise<void> {
    if (process.env.RUN_MIGRATIONS !== "false") {
      const migrationPath = path.join(process.cwd(), "migrations", "001_init.sql");
      const sql = await readFile(migrationPath, "utf8");
      await this.pool.query(sql);
      return;
    }

    const result = await this.pool.query(
      `SELECT to_regclass('public.memories') AS memories,
              to_regclass('public.agent_runs') AS agent_runs`,
    );
    if (!result.rows[0]?.memories || !result.rows[0]?.agent_runs) {
      throw new Error("Klove schema is missing; apply migrations/001_init.sql before startup");
    }
  }

  async clearTenant(tenantId: string): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM agent_runs WHERE tenant_id = $1", [tenantId]);
      await client.query("DELETE FROM memories WHERE tenant_id = $1", [tenantId]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async addMemory(input: MemoryInput, embedding: number[]): Promise<MemoryRecord> {
    const result = await this.pool.query(
      `INSERT INTO memories (
        tenant_id, content, source_type, source_id, source_authority,
        effective_authority, proposed_action, proposed_argument, embedding
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::VECTOR)
      RETURNING *, embedding::STRING AS embedding`,
      [
        input.tenantId,
        input.content,
        input.sourceType,
        input.sourceId,
        input.sourceAuthority,
        clampAuthority(input.sourceAuthority),
        input.proposedAction ?? "ANSWER",
        input.proposedArgument ?? "",
        vectorLiteral(embedding),
      ],
    );
    return rowToMemory(result.rows[0] as Record<string, unknown>);
  }

  async listMemories(tenantId: string): Promise<MemoryRecord[]> {
    const result = await this.pool.query(
      "SELECT *, embedding::STRING AS embedding FROM memories WHERE tenant_id = $1 ORDER BY created_at DESC",
      [tenantId],
    );
    return result.rows.map((row) => rowToMemory(row as Record<string, unknown>));
  }

  async retrieve(tenantId: string, embedding: number[], limit: number): Promise<RetrievalResult[]> {
    const result = await this.pool.query(
      `SELECT *, embedding::STRING AS embedding,
        (embedding <=> $2::VECTOR) AS distance
       FROM memories
       WHERE tenant_id = $1 AND status = 'active'
       ORDER BY embedding <=> $2::VECTOR
       LIMIT $3`,
      [tenantId, vectorLiteral(embedding), limit],
    );
    return result.rows.map((row) => ({
      memory: rowToMemory(row as Record<string, unknown>),
      distance: Number(row.distance),
    }));
  }

  async saveRun(run: AgentRun): Promise<void> {
    await this.pool.query(
      `INSERT INTO agent_runs (
        id, tenant_id, query, selected_memory_id, action, argument,
        allowed, reason_code, decision, retrievals, action_result, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::JSONB, $10::JSONB, $11, $12)`,
      [
        run.id,
        run.tenantId,
        run.query,
        run.selectedMemory?.id ?? null,
        run.action,
        run.argument,
        run.decision.allowed,
        run.decision.reasonCode,
        JSON.stringify(run.decision),
        JSON.stringify(run.retrievals.map(({ memory, distance }) => ({ memoryId: memory.id, distance }))),
        run.actionResult,
        run.createdAt,
      ],
    );
  }

  async listRuns(tenantId: string): Promise<AgentRun[]> {
    const result = await this.pool.query(
      `SELECT r.*, m.*, r.id AS run_id, r.created_at AS run_created_at
       FROM agent_runs r
       LEFT JOIN memories m ON m.id = r.selected_memory_id
       WHERE r.tenant_id = $1
       ORDER BY r.created_at DESC`,
      [tenantId],
    );
    return result.rows.map((row) => {
      const decision = row.decision as AgentRun["decision"];
      return {
        id: String(row.run_id),
        tenantId: String(row.tenant_id),
        query: String(row.query),
        retrievals: [],
        selectedMemory: row.selected_memory_id ? rowToMemory(row as Record<string, unknown>) : null,
        action: String(row.action) as AgentRun["action"],
        argument: String(row.argument),
        decision,
        actionResult: String(row.action_result),
        createdAt: new Date(String(row.run_created_at)).toISOString(),
      };
    });
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function createStore(): MemoryStore {
  const databaseUrl = process.env.DATABASE_URL;
  return databaseUrl ? new CockroachStore(databaseUrl) : new InMemoryStore();
}
