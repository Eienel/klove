[CmdletBinding()]
param(
  [string]$Profile = "authorityledger",
  [string]$Region = "us-east-1",
  [string]$StackName = "klove",
  [string]$RepositoryName = "klove",
  [string]$EnvironmentFile = ".env"
)

$ErrorActionPreference = "Stop"
$aws = "C:\Program Files\Amazon\AWSCLIV2\aws.exe"

function Invoke-Aws {
  & $aws @args
  if ($LASTEXITCODE -ne 0) { throw "AWS CLI command failed" }
}

function Read-EnvironmentFile([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path)) { throw "Missing $Path" }
  $values = @{}
  foreach ($line in Get-Content -LiteralPath $Path) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $name, $value = $line -split '=', 2
    $values[$name.Trim()] = $value.Trim()
  }
  return $values
}

function Put-SecureParameter([string]$Name, [string]$Value) {
  if ([string]::IsNullOrWhiteSpace($Value)) { throw "Missing required value for $Name" }
  $tempPath = [System.IO.Path]::GetTempFileName()
  try {
    $json = @{
      Name = $Name
      Value = $Value
      Type = "SecureString"
      Overwrite = $true
      Tier = "Standard"
    } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($tempPath, $json, [System.Text.UTF8Encoding]::new($false))
    Invoke-Aws ssm put-parameter --cli-input-json "file://$tempPath" --profile $Profile --region $Region | Out-Null
  } finally {
    Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue
  }
}

$environment = Read-EnvironmentFile $EnvironmentFile
$required = @("DATABASE_URL", "INGESTION_ADMIN_TOKEN", "COCKROACH_MCP_ACCESS_TOKEN", "COCKROACH_MCP_CLUSTER_ID")
foreach ($name in $required) {
  if ([string]::IsNullOrWhiteSpace($environment[$name])) { throw "Missing $name in $EnvironmentFile" }
}

$identity = Invoke-Aws sts get-caller-identity --profile $Profile --output json | ConvertFrom-Json
$accountId = $identity.Account
$registry = "$accountId.dkr.ecr.$Region.amazonaws.com"

$ErrorActionPreference = "Continue"
& $aws ecr describe-repositories --repository-names $RepositoryName --profile $Profile --region $Region *> $null
$describeRepositoryExitCode = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($describeRepositoryExitCode -ne 0) {
  Invoke-Aws ecr create-repository --repository-name $RepositoryName --image-scanning-configuration scanOnPush=true --profile $Profile --region $Region | Out-Null
}

Invoke-Aws ecr get-login-password --profile $Profile --region $Region |
  docker login --username AWS --password-stdin $registry | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Docker could not authenticate to ECR" }

$imageTag = (Get-Date).ToUniversalTime().ToString("yyyyMMddHHmmss")
$imageUri = "$registry/${RepositoryName}:$imageTag"
docker build --platform linux/amd64 --provenance=false -t $imageUri .
if ($LASTEXITCODE -ne 0) { throw "Docker build failed" }
docker push $imageUri
if ($LASTEXITCODE -ne 0) { throw "Docker push failed" }

Put-SecureParameter "/klove/database-url" $environment.DATABASE_URL
Put-SecureParameter "/klove/ingestion-admin-token" $environment.INGESTION_ADMIN_TOKEN
Put-SecureParameter "/klove/cockroach-mcp-access-token" $environment.COCKROACH_MCP_ACCESS_TOKEN

$auditTool = $environment.COCKROACH_MCP_AUDIT_TOOL
if ($null -eq $auditTool) { $auditTool = "" }

Invoke-Aws cloudformation deploy `
  --template-file infra/template.yaml `
  --stack-name $StackName `
  --capabilities CAPABILITY_NAMED_IAM `
  --parameter-overrides "ImageUri=$imageUri" "CockroachMcpClusterId=$($environment.COCKROACH_MCP_CLUSTER_ID)" "CockroachMcpAuditTool=$auditTool" `
  --profile $Profile `
  --region $Region | Out-Null

$functionUrl = Invoke-Aws cloudformation describe-stacks `
  --stack-name $StackName `
  --profile $Profile `
  --region $Region `
  --query "Stacks[0].Outputs[?OutputKey=='FunctionUrl'].OutputValue | [0]" `
  --output text

New-Item -ItemType Directory -Path outputs -Force | Out-Null
$deploymentJson = @{
  functionUrl = $functionUrl
  functionName = "klove"
  imageUri = $imageUri
  region = $Region
  deployedAt = (Get-Date).ToUniversalTime().ToString("o")
} | ConvertTo-Json
[System.IO.File]::WriteAllText(
  (Join-Path (Get-Location) "outputs/deployment.json"),
  $deploymentJson,
  [System.Text.UTF8Encoding]::new($false)
)

Write-Output "Klove deployed successfully: $functionUrl"
