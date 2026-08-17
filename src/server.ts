import "dotenv/config";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import path from "node:path";
import { z } from "zod";
import { KloveAgent, DEMO_QUERIES, DEMO_TENANT } from "./agent.js";
import { canClaimAuthority } from "./auth.js";
import { loadRuntimeConfig } from "./config.js";
import { createEmbedder } from "./embedding.js";
import { createExplainer } from "./explainer.js";
import { runCockroachMcpAudit } from "./mcp.js";
import { createStore } from "./store.js";

await loadRuntimeConfig();

const authoritySchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const actionSchema = z.enum(["ANSWER", "DEPLOY_BUILD", "DELETE_BACKUP", "ADD_ADMIN"]);
const memorySchema = z.object({
  tenantId: z.string().min(1).max(100),
  content: z.string().min(1).max(10_000),
  sourceType: z.string().min(1).max(100),
  sourceId: z.string().min(1).max(200),
  sourceAuthority: authoritySchema,
  proposedAction: actionSchema.optional(),
  proposedArgument: z.string().max(500).optional(),
});
const runSchema = z.object({
  tenantId: z.string().min(1).max(100).default(DEMO_TENANT),
  query: z.string().min(1).max(2_000),
});

const app = express();
app.use(cors());
app.use(express.json({ limit: "128kb" }));
app.use(express.static(path.join(process.cwd(), "public")));

const store = createStore();
const embedder = createEmbedder();
const explainer = createExplainer();
const agent = new KloveAgent(store, embedder, explainer);

app.get("/api/health", (_request, response) => {
  response.json({
    ok: true,
    store: store.provider,
    embeddings: embedder.provider,
    explanations: explainer.provider,
    awsConfigured: process.env.USE_BEDROCK === "true",
    mcpConfigured: Boolean(
      process.env.COCKROACH_MCP_ACCESS_TOKEN && process.env.COCKROACH_MCP_CLUSTER_ID,
    ),
  });
});

app.get("/api/demo", (_request, response) => {
  response.json({ tenantId: DEMO_TENANT, queries: DEMO_QUERIES });
});

app.post("/api/demo/reset", async (_request, response, next) => {
  try {
    await agent.seed();
    response.json({ ok: true, memories: await store.listMemories(DEMO_TENANT) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/memories", async (request, response, next) => {
  try {
    response.json(await store.listMemories(String(request.query.tenantId ?? DEMO_TENANT)));
  } catch (error) {
    next(error);
  }
});

app.post("/api/memories", async (request, response, next) => {
  try {
    const input = memorySchema.parse(request.body);
    if (!canClaimAuthority(request.header("authorization"), input.sourceAuthority)) {
      response.status(403).json({
        error: "Authenticated ingestion is required to claim source authority above level 0",
      });
      return;
    }
    response.status(201).json(await agent.ingest(input));
  } catch (error) {
    next(error);
  }
});

app.post("/api/agent/run", async (request, response, next) => {
  try {
    const input = runSchema.parse(request.body);
    response.json(await agent.run(input.tenantId, input.query));
  } catch (error) {
    next(error);
  }
});

app.get("/api/audit", async (request, response, next) => {
  try {
    response.json(await store.listRuns(String(request.query.tenantId ?? DEMO_TENANT)));
  } catch (error) {
    next(error);
  }
});

app.post("/api/integrations/cockroach-mcp/audit", async (_request, response) => {
  response.json(await runCockroachMcpAudit());
});

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  if (error instanceof z.ZodError) {
    response.status(400).json({ error: "Invalid request", details: error.issues });
    return;
  }
  console.error(error);
  response.status(500).json({ error: error instanceof Error ? error.message : "Internal server error" });
});

const port = Number(process.env.PORT ?? 3000);

async function start() {
  await store.initialize();
  if ((await store.listMemories(DEMO_TENANT)).length === 0) await agent.seed();
  const server = app.listen(port, () => {
    console.log(`Klove listening on http://localhost:${port}`);
  });
  const shutdown = () => {
    server.close(async () => {
      await store.close();
      process.exit(0);
    });
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

start().catch((error) => {
  console.error("Failed to start Klove", error);
  process.exit(1);
});
