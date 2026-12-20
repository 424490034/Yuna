---
name: dsh-plugin-ops
description: |
  Install DSH (DeepSeek Harness) plugins into this IDE and troubleshoot activation or
  runtime failures. Use when the user asks to install/enable a DSH plugin, a plugin
  shows as inactive/rejected, plugin tools or commands do not appear, plugin runtime
  logs show listener failures, or the user asks why a plugin is not working. Covers
  the install pipeline, the service-surface gate, fiber-state diagnosis, and the
  event-surface compatibility layer.
---

# DSH plugin install and troubleshooting

## Scope

This skill operates the IDE's DSH plugin pipeline end to end: install, activation
diagnosis, runtime troubleshooting, and safe removal. It does not convert plugin
source code (see the `dsh-plugin-convert` skill for conversion/auditing), does not
modify IDE source, and does not disable fail-loud gates.

## Mental model — three layers

1. **Install gate** — the package is validated at install time: `engines.dsh`
   semver gate, `@deepseek-ai/*` peer resolvability, then the `inject` service
   surface check. A rejection reads `incompatible-services:<keys>`.
2. **Activation (cordis fiber)** — `loader.create` imports the module and mounts
   it. Success requires fiber state `ACTIVE`. Non-active states mean missing
   inject services (PENDING) or a module/config error.
3. **Runtime (event surface)** — mounted plugins receive host events through the
   cordis event bus (emit/parallel/serial/waterfall) plus agent-scoped dispatch
   filtered by facade identity. Listener failures are logged, never fatal.

## Step 0 — Pre-install model precheck (模型预检)

Before installing a DSH plugin, run a pre-install precheck and give the user a
predicted support level **before** touching the install pipeline. Do not install
when the verdict is 暂不支持 (unsupported).

1. **Read the package** — `package.json` (`name`, `version`, `engines.dsh`,
   `peerDependencies`, `dsh.client`, `dsh.bundle.patch`) and the entry module's
   static exports (`name`, `inject`, `Config`, `apply`).
2. **Classify each `inject` key** against `references/support-matrix.md`:
   - Provided (host mounts an implementation) → supported.
   - Client UI (renderer-only) → handled by the IDE client compatibility layer;
     not counted as missing.
   - Missing / explicitly unavailable → the plugin cannot run as-is.
3. **Check consumed client surfaces** (for client-UI plugins) against
   `references/support-matrix.md`: slots (host alias map), primitives, gateway
   streams, and known limitations. Run `plugins:doctor` when the plugin is
   installed (or the static precheck before install): a `compatibility` warn is
   authoritative evidence that the verdict is **部分支持** even when every
   injected service exists. Use `listUnmappedOfficialSlotIds()` / the matrix for
   official slots that have no IDE outlet yet.
4. **Check model requirements** — a plugin that registers an LLM adapter
   (`llm`), overrides `agentDefaultModel`, or declares model/provider names must
   be satisfied by the IDE's configured models. State which model(s) it needs and
   whether they are configured; a missing model is 部分支持, not a crash.
5. **Produce the verdict**:
   - **完全支持 (full)** — every required service/surface is provided and no known
     limitation is hit.
   - **部分支持 (partial)** — installable and runs, but hits a known limitation or an
     approximate slot mapping; list exactly what is partial.
   - **暂不支持 (unsupported)** — a required service is missing/explicitly
     unavailable, the manifest is unrecognized, or `engines.dsh` fails.
6. Report the verdict with evidence **before** installing. Never bypass the
   install gate or fabricate support for a missing key.

Subagent-related compatibility must reuse the IDE's existing `AgentSessionState`
and subagent drawer. Its projection is exposed as DSH `subagentCatalog` /
`subagentTiming` data; do not create a second subagent runtime or DSH native
session for a plugin.
The same three-way label is shown on the plugin card in the plugin panel
(支持级别徽标), derived from the `plugins:doctor` report (ignoring activation).

## Step 1 — Install a plugin

1. Identify the package form: a directory with `package.json` + entry module
   (`name`/`inject`/`Config`/`apply` static exports), optionally a
   `dsh.bundle.patch` for multi-row bundles.
2. Install through the plugin panel, or the install RPC
   (`plugins:install` family over the nodeServer ideAsync channel). The gate
   runs automatically; do not bypass it.
3. After install, confirm the row is enabled and re-check runtime state
   (Step 3).

If the install is rejected for missing services, report the exact keys. Check
`references/support-matrix.md` for the current provided-surface list before
declaring a key missing — the surface grows as adapters land.

## Step 2 — Diagnose a plugin that will not activate

Run diagnostics in this order; each level narrows the cause:

1. **Install rejection** — `incompatible-services:<keys>`: the inject keys are
   not provided. Verify against the support matrix; if the key is genuinely
   absent, the plugin stays rejected. Do not suggest editing the plugin's peer
   dependencies.
2. **Fiber PENDING (waiting on services)** — the entry exists but fiber state
   is not ACTIVE and the diagnose dialog lists waiting keys. This is the same
   root cause as a rejection, observed post-install. Check the plugin's
   `inject` declaration against the provided surface.
3. **Fiber error** — the diagnose report carries the fiber error message
   (module import failure, config schema violation). Fix belongs to the plugin
   package: required `Config` fields can be supplied at activation time via the
   plugin's config UI; schema violations cannot be patched.
4. **engines gate** — `engines.dsh` must be satisfied by the host's DSH API
   version (prerelease ranges allowed). A gate failure is reported at install.

Evidence to collect before concluding: the plugin panel row state, the diagnose
report (missing services / fiber state / fiber error), and the `ai.log` lines
around the load attempt (`[cordis] plugin "<id>" ...` lines).

## Step 3 — Verify runtime health

1. Query runtime state (`plugins:getRuntimeState` RPC or the plugin panel):
   plugin count, active flags, tool count, per-plugin contributions.
2. Confirm contributions appear: tools in the session tool list, commands under
   `/`, skills in the catalog, bundle rows in the manager.
3. Invoke one contribution end-to-end (one tool call or one command). A
   registered-but-unusable contribution counts as a failure.
4. Grep `ai.log` for `[cordis] event "<name>" listener failed` and
   `[cordis] tools/* listener failed`. Listener failures are contained (the
   host never breaks), but repeated failures on the same event point at a
   plugin bug worth reporting to the plugin author.

## Step 4 — Runtime troubleshooting playbook

| Symptom | Likely cause | Action |
| --- | --- | --- |
| Plugin active but tool missing from sessions | tool registered under a disabled bundle row, or overlay disables that row | check the bundle row toggle and the host overlay list |
| Agent-scoped listeners never fire | listener registered after the event fired, or facade identity changed by runtime restart | re-check with a fresh conversation turn; scoped dispatch filters by facade identity |
| `session "... is not live in this store"` warnings | resolved historically (facade sessions are entered into the official store); if it reappears, a facade was created before the sessions service mounted | collect the log lines and the plugin id, then escalate |
| Listener failures on `agent/pre-step` or `tools/execute` from official plugins | plugin bug (it threw inside its listener) | read the stack in `ai.log`; the host continues regardless; report to plugin author |
| Plugin config changes not taking effect | volatile-only configs apply without restart; structural changes reload the plugin | use the plugin config panel, then re-verify Step 3 |
| Bundle row cannot be toggled | row carries an expression-valued `disabled` (not a boolean) | expression rows are fail-loud by design; edit the patch file manually |

## Step 5 — Enable/disable/remove

- Toggle a bundle row: patch-file write-back (`disabled: true/false`) plus
  hot reload; row config can be updated independently
  (`plugins:setBundleRowConfig` RPC).
- Remove a plugin through the panel (uninstall RPC); install dir and snapshot
  entries are cleaned up. Built-in overlay-disabled rows are host decisions and
  stay disabled.
- Never hand-edit the install snapshot while the runtime is running.

## Step 6 — Report

Deliver: (1) what was installed/diagnosed, (2) the gate/fiber/runtime evidence
verbatim, (3) actions taken, (4) remaining risks. If a surface key is genuinely
missing, say so and stop — do not fabricate support, and do not propose
disabling the gate.

## Don'ts

- Don't bypass the install gate or hand-edit activation snapshots.
- Don't patch a plugin's `Config` schema or `peerDependencies`.
- Don't count client-UI keys as missing (they are out of scope by design; see
  `dsh-plugin-convert` for the exclusion list).
- Don't treat listener warnings as host failures — they are contained by
  design; correlate them to the owning plugin before reporting.
