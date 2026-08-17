import { GetParametersByPathCommand, SSMClient } from "@aws-sdk/client-ssm";

const PARAMETER_ENV_MAP: Record<string, string> = {
  "database-url": "DATABASE_URL",
  "ingestion-admin-token": "INGESTION_ADMIN_TOKEN",
  "cockroach-mcp-access-token": "COCKROACH_MCP_ACCESS_TOKEN",
};

export async function loadRuntimeConfig(): Promise<void> {
  const prefix = process.env.KLOVE_PARAMETER_PREFIX;
  if (!prefix) return;

  const normalizedPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
  const client = new SSMClient({ region: process.env.AWS_REGION ?? "us-east-1" });
  let nextToken: string | undefined;

  do {
    const response = await client.send(
      new GetParametersByPathCommand({
        Path: normalizedPrefix,
        WithDecryption: true,
        Recursive: false,
        NextToken: nextToken,
      }),
    );

    for (const parameter of response.Parameters ?? []) {
      const shortName = parameter.Name?.slice(normalizedPrefix.length);
      const envName = shortName ? PARAMETER_ENV_MAP[shortName] : undefined;
      if (envName && parameter.Value && !process.env[envName]) {
        process.env[envName] = parameter.Value;
      }
    }
    nextToken = response.NextToken;
  } while (nextToken);
}
