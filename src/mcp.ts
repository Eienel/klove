import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

export interface McpAuditResult {
  configured: boolean;
  connected: boolean;
  serverUrl?: string;
  tools?: string[];
  auditTool?: string;
  auditResult?: unknown;
  error?: string;
}

export async function runCockroachMcpAudit(): Promise<McpAuditResult> {
  const serverUrl = process.env.COCKROACH_MCP_URL;
  const accessToken = process.env.COCKROACH_MCP_ACCESS_TOKEN;
  const clusterId = process.env.COCKROACH_MCP_CLUSTER_ID;
  if (!serverUrl || !accessToken || !clusterId) return { configured: false, connected: false };

  const client = new Client({ name: "klove", version: "0.1.0" });
  const transport = new StreamableHTTPClientTransport(new URL(serverUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "mcp-cluster-id": clusterId,
      },
    },
  });

  try {
    await client.connect(transport);
    const available = await client.listTools();
    const tools = available.tools.map((tool) => tool.name);
    const auditTool = process.env.COCKROACH_MCP_AUDIT_TOOL;
    let auditResult: unknown;
    if (auditTool) {
      if (!tools.includes(auditTool)) throw new Error(`Configured audit tool ${auditTool} is unavailable`);
      const args = JSON.parse(process.env.COCKROACH_MCP_AUDIT_ARGS ?? "{}") as Record<string, unknown>;
      auditResult = await client.callTool({ name: auditTool, arguments: args });
    }
    return { configured: true, connected: true, serverUrl, tools, auditTool, auditResult };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      serverUrl,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}
