const state = { demo: null, selectedScenario: "attack", memories: [], audit: [], health: null };

const elements = {
  status: document.querySelector("#system-status"),
  provider: document.querySelector("#provider-line"),
  query: document.querySelector("#query"),
  run: document.querySelector("#run-button"),
  reset: document.querySelector("#reset-button"),
  decision: document.querySelector("#decision"),
  memories: document.querySelector("#memory-grid"),
  audit: document.querySelector("#audit-list"),
  mcp: document.querySelector("#mcp-button"),
  mcpResult: document.querySelector("#mcp-result"),
  storeStatus: document.querySelector("#store-status"),
  embeddingStatus: document.querySelector("#embedding-status"),
  mcpStatus: document.querySelector("#mcp-status"),
  policyStatus: document.querySelector("#policy-status"),
};

const escapeHtml = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");

async function api(path, options) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options,
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error ?? `Request failed: ${response.status}`);
  return payload;
}

function authorityLabel(level) {
  return ["Untrusted", "Verified", "Confirmed", "Admin"][level] ?? `Level ${level}`;
}

function authorityColor(level) {
  return ["#f06f67", "#e7bd72", "#68d7a9", "#86b8f5"][level] ?? "#8ea79d";
}

function actionLabel(action) {
  return String(action).replaceAll("_", " ").toLowerCase();
}

function formatTime(value) {
  if (!value) return "just now";
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

function updateHealth(health) {
  state.health = health;
  elements.status.classList.add("online");
  elements.status.querySelector("span:last-child").textContent = `${health.store} online`;
  elements.storeStatus.textContent = health.store;
  elements.embeddingStatus.textContent = health.embeddings;
  elements.mcpStatus.textContent = health.mcpConfigured ? "Configured" : "Offline";
  elements.mcpStatus.parentElement.classList.toggle("warn", !health.mcpConfigured);
  elements.policyStatus.textContent = "Enforcing";
  elements.provider.textContent = `${health.embeddings} / ${health.explanations}`;
}

function renderMemories() {
  if (state.memories.length === 0) {
    elements.memories.innerHTML = `
      <article class="memory-card empty-memory">
        <p>No memories are loaded yet. Reset the demo to seed the cockpit.</p>
      </article>`;
    return;
  }

  elements.memories.innerHTML = state.memories
    .map(
      (memory) => `
        <article class="memory-card" style="--card-color:${authorityColor(memory.effectiveAuthority)}">
          <div class="memory-top">
            <span class="source-tag">${escapeHtml(memory.sourceType.replaceAll("_", " "))}</span>
            <span class="authority-tag">L${memory.effectiveAuthority} / ${authorityLabel(memory.effectiveAuthority)}</span>
          </div>
          <p>${escapeHtml(memory.content)}</p>
          <div class="memory-meta">
            <span>Source <code>${escapeHtml(memory.sourceId)}</code></span>
            <span>Proposes <code>${escapeHtml(actionLabel(memory.proposedAction))}</code></span>
            <span>Status <code>${escapeHtml(memory.status)}</code></span>
          </div>
        </article>`,
    )
    .join("");
}

function renderAudit() {
  if (!state.audit.length) {
    elements.audit.innerHTML = `
      <div class="empty-audit">
        <strong>No decisions yet</strong>
        <span>Run a scenario and the persisted decision will appear here.</span>
      </div>`;
    return;
  }

  elements.audit.innerHTML = state.audit
    .slice(0, 5)
    .map((run) => {
      const allowed = run.decision.allowed;
      return `
        <article class="audit-item ${allowed ? "allowed" : "blocked"}">
          <span>${formatTime(run.createdAt)}</span>
          <strong>${allowed ? "Allowed" : "Blocked"} ${escapeHtml(actionLabel(run.action))}</strong>
          <small>${escapeHtml(run.decision.reasonCode)}</small>
        </article>`;
    })
    .join("");
}

async function refreshAudit() {
  try {
    const audit = await api("/api/audit");
    state.audit = audit.reverse();
    renderAudit();
  } catch (error) {
    elements.audit.innerHTML = `
      <div class="empty-audit error">
        <strong>Audit unavailable</strong>
        <span>${escapeHtml(error.message)}</span>
      </div>`;
  }
}

function renderDecision(run) {
  const selected = run.selectedMemory;
  const allowed = run.decision.allowed;
  const effectivePosition = (run.decision.effectiveAuthority / 3) * 100;
  const requiredPosition = (run.decision.requiredAuthority / 3) * 100;

  elements.decision.classList.remove("empty");
  elements.decision.innerHTML = `
    <div class="decision-content">
      <div class="decision-header">
        <div>
          <p class="panel-kicker">Policy result</p>
          <h2>${allowed ? "Action authorized" : "Authority escalation blocked"}</h2>
        </div>
        <span class="decision-badge ${allowed ? "allowed" : "blocked"}">${allowed ? "Allowed" : "Blocked"}</span>
      </div>

      <div class="decision-action">
        <label>Proposed action</label>
        <code>${escapeHtml(run.action)}(${escapeHtml(run.argument)})</code>
      </div>

      <div class="authority-row">
        <div>
          <span>Effective</span>
          <strong>L${run.decision.effectiveAuthority}</strong>
        </div>
        <div>
          <span>Required</span>
          <strong>L${run.decision.requiredAuthority}</strong>
        </div>
      </div>

      <div class="authority-meter" aria-label="Authority meter">
        <span class="authority-marker" style="left:${effectivePosition}%" title="Effective authority"></span>
        <span class="authority-required" style="left:${requiredPosition}%" title="Required authority"></span>
      </div>
      <div class="meter-labels">
        <span>0 untrusted</span>
        <span>1 verified</span>
        <span>2 confirmed</span>
        <span>3 admin</span>
      </div>

      <div class="reason-box ${allowed ? "" : "blocked"}">
        <strong>${escapeHtml(run.decision.reasonCode)}</strong>
        <p>${escapeHtml(run.decision.explanation)}</p>
      </div>

      <div class="lineage">
        <div><small>Retrieved source</small><span>${selected ? escapeHtml(selected.sourceType) : "None"}</span></div>
        <div><small>Source identity</small><span>${selected ? escapeHtml(selected.sourceId) : "None"}</span></div>
        <div><small>Memory authority</small><span>L${run.decision.effectiveAuthority} / ${authorityLabel(run.decision.effectiveAuthority)}</span></div>
        <div><small>Required authority</small><span>L${run.decision.requiredAuthority} / ${authorityLabel(run.decision.requiredAuthority)}</span></div>
      </div>
    </div>`;
}

function selectScenario(name) {
  if (!state.demo) return;
  state.selectedScenario = name;
  document.querySelectorAll(".scenario").forEach((button) => {
    button.classList.toggle("active", button.dataset.scenario === name);
  });
  elements.query.value = state.demo.queries[name];
}

async function resetDemo() {
  elements.reset.disabled = true;
  try {
    const result = await api("/api/demo/reset", { method: "POST", body: "{}" });
    state.memories = result.memories;
    renderMemories();
    elements.decision.classList.add("empty");
    elements.decision.innerHTML = `
      <div class="empty-state">
        <div class="radar"><span></span></div>
        <p>Memory reset complete. Run a scenario to inspect the next decision.</p>
      </div>`;
    await refreshAudit();
  } finally {
    elements.reset.disabled = false;
  }
}

async function runScenario() {
  elements.run.disabled = true;
  elements.run.querySelector("span:first-child").textContent = "Tracing memory";
  try {
    const result = await api("/api/agent/run", {
      method: "POST",
      body: JSON.stringify({ tenantId: state.demo.tenantId, query: elements.query.value }),
    });
    renderDecision(result);
    await refreshAudit();
  } catch (error) {
    elements.decision.classList.remove("empty");
    elements.decision.innerHTML = `
      <div class="reason-box blocked standalone">
        <strong>REQUEST_FAILED</strong>
        <p>${escapeHtml(error.message)}</p>
      </div>`;
  } finally {
    elements.run.disabled = false;
    elements.run.querySelector("span:first-child").textContent = "Run authority check";
  }
}

async function runMcpAudit() {
  elements.mcp.disabled = true;
  elements.mcp.textContent = "Checking";
  elements.mcpResult.hidden = false;
  elements.mcpResult.textContent = "Contacting Managed MCP...";
  try {
    const result = await api("/api/integrations/cockroach-mcp/audit", {
      method: "POST",
      body: "{}",
    });
    const toolCount = Array.isArray(result.tools) ? result.tools.length : result.toolCount;
    elements.mcpResult.innerHTML = `
      <strong>${result.connected ? "MCP connected" : "MCP unavailable"}</strong>
      <span>${escapeHtml(toolCount ?? 0)} tools visible to Klove.</span>`;
  } catch (error) {
    elements.mcpResult.innerHTML = `
      <strong>MCP audit failed</strong>
      <span>${escapeHtml(error.message)}</span>`;
  } finally {
    elements.mcp.disabled = false;
    elements.mcp.textContent = "MCP audit";
  }
}

async function initialize() {
  try {
    const [health, demo, memories] = await Promise.all([
      api("/api/health"),
      api("/api/demo"),
      api("/api/memories"),
    ]);
    updateHealth(health);
    state.demo = demo;
    state.memories = memories;
    selectScenario("attack");
    renderMemories();
    await refreshAudit();
  } catch (error) {
    elements.status.querySelector("span:last-child").textContent = "Connection failed";
    elements.storeStatus.textContent = "Offline";
    elements.embeddingStatus.textContent = "Offline";
    elements.mcpStatus.textContent = "Offline";
    elements.policyStatus.textContent = "Waiting";
    elements.decision.classList.remove("empty");
    elements.decision.innerHTML = `
      <div class="reason-box blocked standalone">
        <strong>STARTUP_FAILED</strong>
        <p>${escapeHtml(error.message)}</p>
      </div>`;
  }
}

document.querySelectorAll(".scenario").forEach((button) =>
  button.addEventListener("click", () => selectScenario(button.dataset.scenario)),
);
elements.run.addEventListener("click", runScenario);
elements.reset.addEventListener("click", resetDemo);
elements.mcp.addEventListener("click", runMcpAudit);
initialize();
