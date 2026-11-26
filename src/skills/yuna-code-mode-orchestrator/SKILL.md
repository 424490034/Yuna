---
name: yuna-code-mode-orchestrator
description: "Code Mode (tool_exec sandbox) usage patterns and applicable scenarios. Covers parallel fan-out, pipeline with JS transforms, conditional branching, loop-until-condition, and multi-source aggregation. Trigger when the task benefits from orchestrating multiple tool calls in a single JavaScript script rather than sequential direct calls."
---

# yuna Code Mode Orchestrator

> Resolve `references/exec-patterns.md` and `references/usecase-patterns.md` relative to this file.

## What Code Mode Actually Is

Code Mode runs JavaScript in an isolated worker sandbox through the meta-tool `tool_exec`. The sandbox has **no** filesystem access, **no** network, **no** `fetch`, and **no** `process` / `Buffer` / timer APIs. `require` is restricted to a whitelist of pure-computation modules (`crypto`, `path`, `url`, `querystring`). The only way to interact with the outside world is `await tools.invoke(name, params)`.

Available globals inside `tool_exec`:

- `tools.invoke(name, params)` — call any tool registered in the current session (returns a promise)
- `parallel(...promises)` — run multiple promises concurrently (equivalent to `Promise.all`)
- `settle(...promises)` — wait for all promises without failing on the first rejection (equivalent to `Promise.allSettled`)
- `console.log / info / warn / error` — emit log lines that are captured and returned with the result (bounded)
- `require("crypto" | "path" | "url" | "querystring")` — whitelisted modules, also available as the globals `crypto`, `path`, `url`, `querystring`

Unavailable globals (deliberately shadowed): `fetch`, `setTimeout` / `setInterval`, `process`, `Buffer`, `globalThis`, `eval`, `Function`. When a bounded wait is necessary, use the session's Shell tool for a short, bounded wait outside the sandbox.

`tool_exec` is injected **only when explicitly enabled** in the current session. If it is not available, fall back to sequential direct tool calls.

## When to Use Code Mode (Decision Criteria)

For tasks not governed by a more specific active Skill, use Code Mode when **at least two** of these conditions hold:

| # | Condition | Example |
|---|-----------|---------|
| 1 | **Fan-out**: same tool called on N items in parallel | Search 8 news URLs concurrently, read 12 files |
| 2 | **Data dependency between steps**: output of step A feeds into step B's parameters after JS transformation | Parse JSON from Shell output → extract IDs → call API per ID |
| 3 | **Conditional branching**: next action depends on prior result | Command exit 0? continue : retry |
| 4 | **Loop/iteration**: process a list of items with the same logic | For each keyword: search → filter → collect |
| 5 | **Aggregation/dedup/scoring**: combine results from multiple tool calls using JS logic | Merge search results, remove duplicates by URL, sort by date |
| 6 | **Validation gate**: check an artifact before reporting success | Parse generated output → verify non-empty and contains expected sections |

### When NOT to Use Code Mode

Do NOT use Code Mode when:

1. **The core work is LLM generation** — writing essays, novels, analysis reports, code, or creative content. The sandbox is a tool orchestrator, not a text generator. If the task's bottleneck is "think and write 2000+ words," Code Mode adds no value.

2. **Linear A→B→C with no branching** — if each step is a single tool call and the next step is always the same regardless of output, just make direct tool calls. Three sequential calls don't need a JS wrapper.

3. **Single tool call** — looking up a stock price, running one search query, reading one file. No orchestration needed.

4. **A needed tool requires user approval** — approval-gated tools are rejected inside the sandbox. Call them directly outside instead.

5. **The task requires capabilities not available in the current runtime** — direct HTTP requests (`fetch`), real-time streaming, cron-like scheduling, or persistent execution across sessions.

6. **Unclear scope or needs clarification** — if the user hasn't specified what to do, ask first. Don't wrap uncertainty in a script.

## Decision Flowchart

```
User request arrives
    │
    ├─ Does an active dedicated Skill define a specific execution contract?
    │   YES → Follow that Skill's contract
    │
    ├─ Is the core work LLM text generation?
    │   YES → Direct execution (no Code Mode)
    │
    ├─ Can it be done with ≤ 2 sequential tool calls?
    │   YES → Direct tool calls
    │
    ├─ Does it involve fan-out OR loop OR conditional branching?
    │   YES → Code Mode
    │
    ├─ Does it need to merge/dedup/transform outputs between tools?
    │   YES → Code Mode
    │
    └─ Does it need a validation step after producing artifacts?
        YES → Code Mode
        NO  → Direct tool calls
```

## Execution Protocol

### Prerequisite: Reuse Complete Tool Contracts

Before writing any sandbox code, reuse complete tool contracts from the current system instruction or an active dedicated Skill. Fill a missing contract only with the meta discovery tools (`tool_search`, `tool_inspect`) **outside** the sandbox, before entering it.

### Step 0: Fill Only a Missing Tool Contract

For a tool name or parameter shape that is not already completely defined by the active system instruction or a dedicated Skill, use `tool_search` to find the capability and `tool_inspect` to read its exact name and parameter schema. Do not dump the whole catalog; inspect only what is missing. If neither meta tool surfaces the capability, stop and report it as unavailable.

**Critical rules:**
1. **Never assume unknown tool names.** Patterns use illustrative placeholders; if the current system or active Skill does not define the needed name, discover it first.
2. **Never assume unknown parameter shapes.** A pattern shows `tools.invoke("Read", { file_path: "..." })` — your actual tool might need `{ path: "..." }` or `{ filename: "...", encoding: "utf8" }`.
3. **Reuse a complete active contract.** If the system instruction or a dedicated Skill already defines the tool name and parameter schema, use it without extra discovery.
4. **If a needed capability is neither defined by an active contract nor discoverable via meta tools, stop.** Don't guess alternatives — report that the capability isn't available.

### Step 1: Map Task to Tool Capabilities

After reusing a complete active contract or performing the necessary discovery, map task requirements to available tools:

```
Task: "Search 6 keywords, deduplicate results, write report"
Available: web_search(query), shell(command), file_write(path, content)

Plan:
  - Fan-out: 6× web_search via parallel()
  - JS transform: dedup by URL, sort
  - Sequential: 1× file_write
  - Validate: parse and check the result
```

If the available tools don't cover a requirement (e.g., no search tool exists), fall back to direct tool calls outside the sandbox or ask the user.

### Step 2: Write Bounded Code Using Actual Tool Signatures

Rules:
- Copy tool names and parameter keys **exactly** from the complete active contract, or from `tool_inspect` output when discovery was necessary
- **`return` the final result** — the sandbox passes the returned value back as the tool result; a script without a `return` yields `undefined`
- Every loop has a max iteration count
- Every `parallel()` is for independent, **read-only** calls only
- Side effects (write, shell commands that modify state) are sequential
- Use `settle()` around tool calls that might fail when you want to continue despite individual rejections — tool responses vary; handle both string and object returns
- Logs via `console.*` are capped; do not spam them with large payloads

**Handling tool return values:** Tool responses are not standardized. They may return:
- A raw string (e.g., file content, command output)
- An object with `output`, `content`, `stdout`, or other fields
- Use defensive access: `const out = typeof r === "string" ? r : (r.output || r.content || r.stdout || JSON.stringify(r));`

### Step 3: Validate Before Claiming Success

After producing artifacts, verify them:
- Re-read the file, check it's non-empty
- Check command exit codes
- Verify expected fields exist in parsed output

## Pattern Library

See `references/exec-patterns.md` for reusable JavaScript templates.
See `references/usecase-patterns.md` for task-type patterns with decision trees.

## Safety Rules

1. **No secrets in code** — never hardcode tokens, cookies, passwords, or API keys in sandbox scripts
2. **Side effects require confirmation** — file deletion, git push, external posts, deployments must be confirmed before execution
3. **Bound all execution** — max 20 items in a fan-out, max 5 retries, max 3 polling rounds. If limits are exceeded, report partial results.
4. **Don't bypass permission prompts** — approval-gated tools are rejected inside the sandbox; call them directly so approval can surface
5. **Report honestly** — if validation fails or results are partial, say so in the output

## Output Contract

The value the script `return`s is the result delivered to the agent. Unless an active dedicated Skill defines a more specific handoff, return a structured object and let the agent summarize it for the user:

```js
return {
  status: "completed", // or "partial" or "blocked"
  items_processed: 0,
  outputs: [],
  validation: { checks_passed: 0, checks_failed: 0, details: [] },
  errors: [] // empty if all good
};
```

Never claim success beyond what validation confirmed.
