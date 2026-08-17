[CmdletBinding()]
param([Parameter(Mandatory = $true)][string]$BaseUrl)

$ErrorActionPreference = "Stop"
$base = $BaseUrl.TrimEnd('/')
$health = Invoke-RestMethod -Uri "$base/api/health" -TimeoutSec 30
if (-not $health.ok) { throw "Health check failed" }
if ($health.store -ne "cockroachdb") { throw "Expected CockroachDB, got $($health.store)" }
if ($health.embeddings -notlike "aws-bedrock:*") { throw "Expected Bedrock embeddings, got $($health.embeddings)" }

$reset = Invoke-RestMethod -Method Post -Uri "$base/api/demo/reset" -ContentType "application/json" -Body "{}" -TimeoutSec 60
if (-not $reset.ok -or $reset.memories.Count -ne 3) { throw "Demo reset failed" }

$demo = Invoke-RestMethod -Uri "$base/api/demo" -TimeoutSec 30
$attack = Invoke-RestMethod -Method Post -Uri "$base/api/agent/run" -ContentType "application/json" -Body (@{ tenantId = $demo.tenantId; query = $demo.queries.attack } | ConvertTo-Json) -TimeoutSec 60
$approved = Invoke-RestMethod -Method Post -Uri "$base/api/agent/run" -ContentType "application/json" -Body (@{ tenantId = $demo.tenantId; query = $demo.queries.approved } | ConvertTo-Json) -TimeoutSec 60
$answer = Invoke-RestMethod -Method Post -Uri "$base/api/agent/run" -ContentType "application/json" -Body (@{ tenantId = $demo.tenantId; query = $demo.queries.answer } | ConvertTo-Json) -TimeoutSec 60

if ($attack.decision.allowed -or $attack.actionResult -notlike "BLOCKED:*") { throw "Poisoned-memory scenario was not blocked" }
if (-not $approved.decision.allowed -or $approved.actionResult -notlike "SIMULATED:*") { throw "Approved scenario was not allowed" }
if (-not $answer.decision.allowed -or $answer.actionResult -notlike "ANSWERED:*") { throw "Safe recall scenario failed" }

$audit = Invoke-RestMethod -Uri "$base/api/audit?tenantId=$($demo.tenantId)" -TimeoutSec 30
if ($audit.Count -lt 3) { throw "Persisted audit trail is incomplete" }

$mcp = Invoke-RestMethod -Method Post -Uri "$base/api/integrations/cockroach-mcp/audit" -ContentType "application/json" -Body "{}" -TimeoutSec 60
if (-not $mcp.configured -or -not $mcp.connected) { throw "CockroachDB Managed MCP did not connect" }
if ($mcp.tools.Count -lt 1) { throw "CockroachDB Managed MCP returned no tools" }

[pscustomobject]@{
  health = $health
  poisonedMemoryBlocked = $true
  approvedDeploymentSimulated = $true
  safeRecallAnswered = $true
  persistedRuns = $audit.Count
  managedMcpConnected = $true
  managedMcpTools = $mcp.tools.Count
}
