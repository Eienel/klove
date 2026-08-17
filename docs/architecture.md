# Klove architecture

```mermaid
flowchart LR
    UI["Web demo"] --> URL["Lambda Function URL"]
    URL --> API["Klove Express API\nLambda Web Adapter"]
    API --> EMBED["Amazon Bedrock\nTitan embeddings"]
    API --> CRDB["CockroachDB Cloud\nstructured memory + vectors"]
    CRDB --> RETRIEVE["Tenant-prefixed\nvector retrieval"]
    RETRIEVE --> GATE["Authority gate\nnon-escalation invariant"]
    GATE -->|allowed| ACTION["Simulated deploy action"]
    GATE -->|blocked| AUDIT["Denial + lineage audit"]
    API -. read-only audit .-> MCP["CockroachDB Cloud\nManaged MCP"]
    SSM["SSM Parameter Store\nSecureString secrets"] --> API
```

## Trust boundary

The model can retrieve and describe memories, but it cannot promote their authority. `effective_authority <= source_authority` is a database check constraint, while the action policy independently compares effective authority with the action's required level.

| Level | Meaning | Example source |
|---:|---|---|
| 0 | Untrusted input | External document, web page, tool output |
| 1 | Verified source | Controlled catalog or signed feed |
| 2 | User confirmed | Authenticated operator approval |
| 3 | Administrative approval | Separately authorized administrator |

The demonstration executes only harmless simulated actions. A production action adapter must enforce the same decision again at the execution boundary and use scoped credentials.
