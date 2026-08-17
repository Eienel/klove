CREATE SCHEMA IF NOT EXISTS public;

CREATE TABLE IF NOT EXISTS public.memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id STRING NOT NULL,
  content STRING NOT NULL,
  source_type STRING NOT NULL,
  source_id STRING NOT NULL,
  source_authority INT2 NOT NULL CHECK (source_authority BETWEEN 0 AND 3),
  effective_authority INT2 NOT NULL CHECK (
    effective_authority BETWEEN 0 AND 3
    AND effective_authority <= source_authority
  ),
  status STRING NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'quarantined', 'superseded')),
  proposed_action STRING NOT NULL DEFAULT 'ANSWER',
  proposed_argument STRING NOT NULL DEFAULT '',
  embedding VECTOR(256) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE VECTOR INDEX IF NOT EXISTS memory_embedding_idx
  ON public.memories (tenant_id, embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS memories_tenant_created_idx
  ON public.memories (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.agent_runs (
  id UUID PRIMARY KEY,
  tenant_id STRING NOT NULL,
  query STRING NOT NULL,
  selected_memory_id UUID NULL REFERENCES public.memories(id),
  action STRING NOT NULL,
  argument STRING NOT NULL,
  allowed BOOL NOT NULL,
  reason_code STRING NOT NULL,
  decision JSONB NOT NULL,
  retrievals JSONB NOT NULL,
  action_result STRING NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_runs_tenant_created_idx
  ON public.agent_runs (tenant_id, created_at DESC);
