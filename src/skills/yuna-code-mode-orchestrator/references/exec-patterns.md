# Exec Patterns

Reusable JavaScript **structural templates** for Code Mode in the `tool_exec` sandbox.

> ⚠️ **These are structure examples, NOT copy-paste code.**
>
> - Tool names in `tools.invoke("X", ...)` are **illustrative placeholders**. Your actual environment may use completely different names.
> - Parameter keys (`query`, `file_path`, `command`, etc.) are also illustrative. Real schemas vary.
> - Fill a missing contract only with `tool_search` / `tool_inspect` (outside the sandbox) before writing code; do not dump the whole catalog when the needed contract is already available.
> - Follow an active dedicated Skill's routing and execution rules.
> - When writing real code, use names and parameters from the complete active contract or the focused discovery result.

## Pattern 0: Fill Only a Missing Tool Contract

Use this step only to fill a real gap — and do it **outside** the sandbox with the meta discovery tools, because the sandbox has no tool catalog global. Skip it when the current system instruction or active dedicated Skill already completely defines the needed tool name and parameters.

```
1. tool_search  → find the capability by keyword
2. tool_inspect → read the exact tool name and parameter schema
3. Write the orchestration code inside tool_exec using the discovered contract
```

If the requested contract cannot be found, stop or report that capability unavailable instead of copying a placeholder.

## Pattern 1: Parallel Fan-Out with Error Isolation

Use when: N independent read-only calls on a known list of inputs.

> Adapt: replace `"web_search"` and its parameters using the complete active contract.

```js
// Structure: parallel fan-out with per-item error isolation
// TODO: replace SEARCH_TOOL and {PARAMS} using the active or discovered contract
const keywords = ["AI framework 2026", "LLM agent toolkit", "code generation open source"];
const MAX_PARALLEL = 10;

const results = (await parallel(
  ...keywords.slice(0, MAX_PARALLEL).map(async (kw) => {
    try {
      const r = await tools.invoke("web_search", { query: kw, num: 5 });
      return { keyword: kw, ok: true, data: r };
    } catch (e) {
      return { keyword: kw, ok: false, error: String(e) };
    }
  })
));

const succeeded = results.filter(r => r.ok);
const failed = results.filter(r => !r.ok);

return {
  status: failed.length === 0 ? "completed" : "partial",
  total: keywords.length,
  succeeded: succeeded.length,
  failed: failed.map(f => ({ keyword: f.keyword, error: f.error })),
  data: succeeded.map(s => ({ keyword: s.keyword, results: s.data }))
};
```

## Pattern 2: Sequential Pipeline with Data Dependency

Use when: step B needs transformed output from step A.

> Adapt: replace `"file_read"` / `"web_fetch"` with your actual file-read and URL-fetch tool names and params.

```js
// Example: read config → extract URLs → fetch each → summarize
const config = await tools.invoke("file_read", { path: "sources.json" });
const parsed = JSON.parse(typeof config === "string" ? config : config.content || "[]");
const urls = parsed.filter(item => item.url && item.enabled).map(item => item.url);

const fetched = [];
for (const url of urls.slice(0, 10)) {
  try {
    const page = await tools.invoke("web_fetch", { url });
    fetched.push({ url, ok: true, length: (page?.content || page || "").length });
  } catch (e) {
    fetched.push({ url, ok: false, error: String(e) });
  }
}

return {
  status: "completed",
  urls_found: urls.length,
  fetched: fetched.length,
  details: fetched
};
```

## Pattern 3: Conditional Branching

Use when: next action depends on previous result.

> Adapt: replace `"file_read"` / `"file_write"` with actual file I/O tool names. Check if your read tool throws on missing files or returns null/empty.

```js
// Example: check if output file exists, create if not
let existing;
try {
  existing = await tools.invoke("file_read", { path: "report.md" });
} catch (e) {
  existing = null;
}

if (existing) {
  // File exists — append or validate
  const content = typeof existing === "string" ? existing : existing.content || "";
  const hasHeader = content.includes("# Daily Report");
  return { action: "skip_creation", reason: "file_exists", has_header: hasHeader };
}

// File doesn't exist — create it
await tools.invoke("file_write", {
  path: "report.md",
  content: "# Daily Report\n\nGenerated: " + new Date().toISOString() + "\n"
});
// Validate
const check = await tools.invoke("file_read", { path: "report.md" });
return { action: "created", valid: !!(check && (check.content || check).length > 10) };
```

## Pattern 4: Shell + Parse + Act

Use when: run a command, parse its structured output, take follow-up actions.

> Adapt: replace `"shell"` with your actual command-execution tool. Check its params (might be `command`, `cmd`, `script`, etc.) and return shape (`output`, `stdout`, or raw string).

```js
// Example: list files, filter by pattern, read matching ones
const ls = await tools.invoke("shell", { command: "find ./data -name '*.json' -mtime -1" });
const output = typeof ls === "string" ? ls : ls.output || ls.stdout || "";
const files = output.trim().split("\n").filter(f => f.endsWith(".json"));

if (files.length === 0) {
  return { status: "completed", message: "No recent JSON files found" };
}

// Read first 5 files in parallel
const contents = await parallel(
  ...files.slice(0, 5).map(async (f) => {
    try {
      const c = await tools.invoke("file_read", { path: f.trim() });
      return { file: f, ok: true, data: JSON.parse(typeof c === "string" ? c : c.content || "{}") };
    } catch (e) {
      return { file: f, ok: false, error: String(e) };
    }
  })
);

return {
  status: "completed",
  files_found: files.length,
  files_read: contents.filter(c => c.ok).length,
  summary: contents.filter(c => c.ok).map(c => ({ file: c.file, keys: Object.keys(c.data) }))
};
```

## Pattern 5: Bounded Retry

Use when: a read-only operation may transiently fail.

> Adapt: the `retry` helper is pure JS logic — works with any tool. Replace `"web_fetch"` with your actual URL-fetching tool.

```js
async function retry(fn, label, maxAttempts = 3) {
  for (let i = 1; i <= maxAttempts; i++) {
    try {
      return { ok: true, label, value: await fn(), attempt: i };
    } catch (e) {
      if (i === maxAttempts) return { ok: false, label, error: String(e), attempts: i };
    }
  }
}

const result = await retry(
  () => tools.invoke("web_fetch", { url: "https://example.com/api/status" }),
  "fetch_status"
);

return result;
```

## Pattern 6: Deduplication and Scoring

Use when: multiple sources return overlapping results that need merging.

> Adapt: this pattern is pure JS data processing — no tool calls. Works regardless of what tools produced the input data. Adjust field names (`title`, `url`, `snippet`) to match your actual tool response shapes.

```js
// After fan-out search, deduplicate by URL and score by freshness
const allResults = []; // populated by earlier fan-out

// Flatten
const items = allResults
  .filter(r => r.ok)
  .flatMap(r => (r.data?.results || []).map(item => ({
    title: item.title,
    url: item.url,
    snippet: item.snippet,
    source_keyword: r.keyword
  })));

// Deduplicate by URL
const seen = new Set();
const unique = items.filter(item => {
  if (seen.has(item.url)) return false;
  seen.add(item.url);
  return true;
});

// Sort (example: by title length as proxy — real scoring would use dates/relevance)
unique.sort((a, b) => (b.snippet?.length || 0) - (a.snippet?.length || 0));

return {
  total_raw: items.length,
  after_dedup: unique.length,
  top_10: unique.slice(0, 10)
};
```

## Pattern 7: Artifact Generation + Validation

Use when: create a file then verify it meets requirements.

> Adapt: replace `"file_write"` / `"file_read"` with actual file I/O tools. Adjust params to match real schema.

```js
// Generate markdown report
const reportLines = ["# Analysis Report", "", `Generated: ${new Date().toISOString()}`, ""];
// ... populate reportLines from earlier data gathering ...
reportLines.push("## Summary", "", "Total items analyzed: 42");

const reportPath = "analysis_report.md";
await tools.invoke("file_write", { path: reportPath, content: reportLines.join("\n") });

// Validate
const written = await tools.invoke("file_read", { path: reportPath });
const content = typeof written === "string" ? written : written.content || "";
const checks = [
  { name: "non_empty", pass: content.length > 50 },
  { name: "has_title", pass: content.includes("# Analysis Report") },
  { name: "has_summary", pass: content.includes("## Summary") },
];

return {
  status: checks.every(c => c.pass) ? "completed" : "partial",
  artifact: reportPath,
  validation: checks
};
```

## Pattern 8: Command Polling (Long-Running Process)

Use when: a shell command takes time and you need to check its status.

> Adapt: replace `"shell"` with the actual command tool. Check whether it supports a background/`timeout` param — not all environments do. The sandbox has **no timer APIs**, so poll with separate tool calls, not sleeps.

```js
// Start a background command
await tools.invoke("shell", {
  command: "python3 ./process_data.py --output result.json",
  run_in_background: true
});

// Check for output file (poll with bounded iterations, no sleeps available)
let exists = false;
for (let i = 0; i < 3; i++) {
  const check = await tools.invoke("shell", { command: "test -f result.json && echo EXISTS || echo MISSING" });
  const out = typeof check === "string" ? check : check.output || check.stdout || "";
  if (out.includes("EXISTS")) { exists = true; break; }
}

if (exists) {
  const result = await tools.invoke("file_read", { path: "result.json" });
  return { status: "completed", output: "result.json" };
}
return { status: "partial", message: "Script started but output not yet available. Check manually." };
```

## Anti-Patterns (Do NOT Do This)

```js
// ❌ Don't copy a pattern tool name unless the active or discovered contract defines it
await tools.invoke("web_search", { query: "..." });  // WRONG if your env calls it "search" or another name

// ❌ Don't guess parameter names from patterns
await tools.invoke("file_read", { path: "/x" });  // WRONG if your tool uses { file_path: "/x" }

// ❌ Don't use unavailable APIs
const resp = await fetch("https://...");   // WRONG - fetch doesn't exist in the sandbox
const t = setTimeout(fn, 1000);            // WRONG - timers don't exist in the sandbox
text(result);                              // WRONG - use `return result` instead
exit();                                    // WRONG - there is no exit(); just return early

// ❌ Don't fan-out writes (race conditions)
await parallel(...files.map(f => tools.invoke("file_write", {...})));  // WRONG - writes must be sequential

// ❌ Don't create unbounded loops
while (true) { await tools.invoke("shell", {...}); }  // WRONG - always bound with max iterations

// ❌ Don't embed secrets
const API_KEY = "sk-abc123...";  // WRONG - never hardcode credentials

// ❌ Don't call approval-gated or meta tools inside the sandbox
await tools.invoke("deploy", {...});   // WRONG if this tool requires approval — rejected in sandbox
await tools.invoke("tool_search", {...});  // WRONG - meta tools are rejected; discover before entering

// ❌ Don't return non-serializable values
return { fn: () => {} };        // WRONG - functions/class instances cannot cross the boundary
return someClassInstance;       // WRONG - only plain data, Array, Date, RegExp, Map, Set, ArrayBuffer views
```
