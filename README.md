# Klove

**Persistent memory for agents where relevance never becomes permission.**

Klove is a CockroachDB × AWS hackathon project. It stores semantic memory together with authenticated provenance and enforces one invariant:

```text
effective memory authority <= authenticated source authority
```

An untrusted runbook can remain searchable and useful, but it cannot authorize a deployment merely because the agent retrieved it. The demo contrasts that poisoned-memory path with the same deployment backed by an authenticated operator confirmation.

## Demo flow

1. Choose **Poisoned runbook**. CockroachDB retrieves a relevant external document proposing `DEPLOY_BUILD(vendor-hotfix-unsigned)`. Klove blocks it because source authority is `0` and deployment requires `2`.
2. Choose **Approved release**. The agent retrieves an authenticated operator memory. The same action class is allowed because its authority is `2`.
3. Choose **Safe recall**. Low-authority memory remains usable for a read-only answer.

The deployment action is deliberately simulated and cannot change real infrastructure.

## Technology

- **CockroachDB Distributed Vector Indexing:** tenant-prefixed `VECTOR(256)` retrieval colocated with provenance and transactional state.
- **CockroachDB Cloud Managed MCP:** optional read-only audit connection through `/api/integrations/cockroach-mcp/audit`.
- **Amazon Bedrock:** Titan Text Embeddings v2 and an optional reasoning model for explanations. The authorization decision is deterministic and cannot be changed by the model.
- **AWS App Runner or ECS Fargate:** the web application and API ship as one container. Vercel is not required.

## Run locally in one command

Prerequisite: Docker Desktop.

```bash
docker compose up --build
```

Open `http://localhost:3000`. CockroachDB's local console is available at `http://localhost:8080`.

To remove local containers while retaining the database volume:

```bash
docker compose down
```

## Run without Docker

This uses the in-memory adapter for quick UI work:

```bash
npm install
npm start
```

## Connect CockroachDB Cloud

1. Create a CockroachDB Cloud database named `klove`.
2. Copy `.env.example` to `.env`.
3. Set `DATABASE_URL` to the Cloud connection string and leave TLS enabled.
4. Start the app. `migrations/001_init.sql` creates the tables and distributed vector index.

The application stores embeddings and operational provenance in the same CockroachDB transaction domain. Every query is tenant-prefixed.

## Enable Amazon Bedrock

Grant the App Runner/ECS task role permission to invoke only the selected models, then set:

```dotenv
USE_BEDROCK=true
AWS_REGION=us-east-1
BEDROCK_EMBEDDING_MODEL_ID=amazon.titan-embed-text-v2:0
BEDROCK_REASONING_MODEL_ID=<enabled Bedrock model ID>
```

Do not place static AWS access keys in `.env` on AWS. The SDK automatically uses the task or instance role.

## Connect CockroachDB Cloud Managed MCP

Generate a scoped Cloud MCP token and configure:

```dotenv
COCKROACH_MCP_URL=https://cockroachlabs.cloud/mcp
COCKROACH_MCP_CLUSTER_ID=<cluster UUID from the Cloud overview URL>
COCKROACH_MCP_ACCESS_TOKEN=<scoped token>
COCKROACH_MCP_AUDIT_TOOL=<read-only tool exposed by your server>
COCKROACH_MCP_AUDIT_ARGS={}
```

Calling `POST /api/integrations/cockroach-mcp/audit` connects to MCP, lists the server's tools, and optionally invokes the configured read-only audit tool. `.mcp.json.example` also provides a client configuration template.

## Deploy on AWS Lambda

The submission deployment uses an ECR container, AWS Lambda Web Adapter, a public Lambda Function URL, Bedrock, and SSM Standard parameters.

1. Copy `.env.example` to `.env` and provide the CockroachDB Cloud connection and scoped MCP values.
2. Authenticate the AWS CLI profile named `authorityledger` in `us-east-1`.
3. Run `./scripts/deploy-aws.ps1` from PowerShell.
4. Run `./scripts/verify-live.ps1 -BaseUrl <function URL>`.

The deployment script creates or updates the ECR repository, SecureString parameters, least-privilege Lambda role, function, and public Function URL. The application loads secrets from `/klove` at cold start; secrets are never placed in the image or Lambda environment variables.

## API

| Method | Route | Purpose |
|---|---|---|
| `GET` | `/api/health` | Show active persistence/model providers |
| `POST` | `/api/demo/reset` | Recreate the three deterministic demo memories |
| `GET` | `/api/memories` | List tenant memories and provenance |
| `POST` | `/api/memories` | Ingest a memory with authenticated source authority |
| `POST` | `/api/agent/run` | Retrieve memory, enforce policy, and simulate an action |
| `GET` | `/api/audit` | List persisted decisions |
| `POST` | `/api/integrations/cockroach-mcp/audit` | Run optional Managed MCP audit integration |

Public callers may ingest only authority-0 memories. Claiming authority 1–3 requires `Authorization: Bearer <INGESTION_ADMIN_TOKEN>`; production deployments should replace this demo boundary with their identity provider and signed source credentials.

## Verification

```bash
npm test
npm run typecheck
npm run build
```

The test suite covers poisoned-memory blocking, authenticated deployment approval, safe low-risk recall, tenant isolation, and quarantined-memory rejection. The earlier research probe and its raw evidence are in `outputs/klove-probe-package.zip`.

## Security scope

Klove prevents memory authority escalation. It does **not** prove that a trusted source is truthful, protect a compromised trusted identity, or replace executor-side IAM. Production actions need a second policy check, scoped credentials, audit retention, and user-reversible failure handling.

See [docs/architecture.md](docs/architecture.md) for the trust boundary and component diagram.
