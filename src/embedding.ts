import { BedrockRuntimeClient, InvokeModelCommand } from "@aws-sdk/client-bedrock-runtime";
import { createHash } from "node:crypto";

export const EMBEDDING_DIMENSIONS = 256;

export interface Embedder {
  readonly provider: string;
  embed(text: string): Promise<number[]>;
}

function normalize(values: number[]): number[] {
  const magnitude = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  return magnitude === 0 ? values : values.map((value) => value / magnitude);
}

export class DeterministicEmbedder implements Embedder {
  readonly provider = "local-deterministic";

  async embed(text: string): Promise<number[]> {
    const vector = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
    const tokens = text.toLowerCase().match(/[a-z0-9_.-]+/g) ?? [];

    for (const token of tokens) {
      const digest = createHash("sha256").update(token).digest();
      const index = digest.readUInt16BE(0) % EMBEDDING_DIMENSIONS;
      const sign = digest[2]! % 2 === 0 ? 1 : -1;
      vector[index] = (vector[index] ?? 0) + sign;
    }

    return normalize(vector);
  }
}

export class BedrockTitanEmbedder implements Embedder {
  readonly provider: string;
  private readonly client: BedrockRuntimeClient;

  constructor(
    region = process.env.AWS_REGION ?? "us-east-1",
    private readonly modelId = process.env.BEDROCK_EMBEDDING_MODEL_ID ?? "amazon.titan-embed-text-v2:0",
  ) {
    this.provider = `aws-bedrock:${modelId}`;
    this.client = new BedrockRuntimeClient({ region });
  }

  async embed(text: string): Promise<number[]> {
    const response = await this.client.send(
      new InvokeModelCommand({
        modelId: this.modelId,
        contentType: "application/json",
        accept: "application/json",
        body: JSON.stringify({ inputText: text, dimensions: EMBEDDING_DIMENSIONS, normalize: true }),
      }),
    );
    const parsed = JSON.parse(new TextDecoder().decode(response.body)) as { embedding?: number[] };
    if (!parsed.embedding || parsed.embedding.length !== EMBEDDING_DIMENSIONS) {
      throw new Error(`Bedrock returned an invalid embedding dimension from ${this.modelId}`);
    }
    return parsed.embedding;
  }
}

export function createEmbedder(): Embedder {
  return process.env.USE_BEDROCK === "true" ? new BedrockTitanEmbedder() : new DeterministicEmbedder();
}
