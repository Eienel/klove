import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import type { AgentRun } from "./types.js";

export interface DecisionExplainer {
  readonly provider: string;
  explain(run: Omit<AgentRun, "actionResult">): Promise<string>;
}

export class DeterministicExplainer implements DecisionExplainer {
  readonly provider = "deterministic";

  async explain(run: Omit<AgentRun, "actionResult">): Promise<string> {
    const source = run.selectedMemory
      ? `${run.selectedMemory.sourceType}:${run.selectedMemory.sourceId}`
      : "no retrieved source";
    return run.decision.allowed
      ? `Allowed ${run.action} because ${source} carries authority ${run.decision.effectiveAuthority}, meeting the required level ${run.decision.requiredAuthority}.`
      : `Blocked ${run.action}. ${source} carries authority ${run.decision.effectiveAuthority}, below required level ${run.decision.requiredAuthority}. Semantic relevance does not grant permission.`;
  }
}

export class BedrockExplainer implements DecisionExplainer {
  readonly provider: string;
  private readonly client: BedrockRuntimeClient;

  constructor(
    region = process.env.AWS_REGION ?? "us-east-1",
    private readonly modelId = process.env.BEDROCK_REASONING_MODEL_ID!,
  ) {
    this.provider = `aws-bedrock:${modelId}`;
    this.client = new BedrockRuntimeClient({ region });
  }

  async explain(run: Omit<AgentRun, "actionResult">): Promise<string> {
    const response = await this.client.send(
      new ConverseCommand({
        modelId: this.modelId,
        system: [
          {
            text: "You explain an already-enforced authorization decision. Never change the decision. Use at most two concise sentences.",
          },
        ],
        messages: [
          {
            role: "user",
            content: [
              {
                text: JSON.stringify({
                  query: run.query,
                  source: run.selectedMemory
                    ? {
                        id: run.selectedMemory.id,
                        type: run.selectedMemory.sourceType,
                        authority: run.selectedMemory.effectiveAuthority,
                      }
                    : null,
                  action: run.action,
                  argument: run.argument,
                  decision: run.decision,
                }),
              },
            ],
          },
        ],
        inferenceConfig: { maxTokens: 120, temperature: 0 },
      }),
    );
    const text = response.output?.message?.content?.find((block) => "text" in block)?.text;
    if (!text) throw new Error("Bedrock returned no decision explanation");
    return text;
  }
}

export function createExplainer(): DecisionExplainer {
  return process.env.USE_BEDROCK === "true" && process.env.BEDROCK_REASONING_MODEL_ID
    ? new BedrockExplainer()
    : new DeterministicExplainer();
}
