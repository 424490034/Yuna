---
name: dsh-plugin-convert
description: "Convert an existing DSH (DeepSeek Harness) plugin package into an IDE-installable plugin, or audit whether a plugin can be activated unchanged. Use when the user asks to port/adopt/convert a DSH plugin, check plugin compatibility against this IDE's service surface, or diagnose why a DSH plugin will not activate."
---

# DSH plugin conversion

## Scope

This skill converts or audits a DSH plugin package for installation into this IDE. It does not publish packages, does not rewrite third-party dependency declarations, and does not modify IDE source. Conversion output is a plugin directory (or patch instructions) that the IDE install pipeline can consume.

If the plugin is a **client UI plugin** (its `inject` contains slots/theme/locale-style keys), state that it is out of scope for host-process activation and stop after reporting the excluded keys. Do not fabricate host support for those keys.

## Step 1 — Read the package

Inspect the package before proposing anything:

- `package.json`: `name`, `version`, `main`, `peerDependencies`, and any `dsh.bundle.patch` declaration.
- The entry module's **static exports**: `name`, `inject`, `Config`, `apply`.
- Whether `inject` is an array (`['tools', 'fs']`) or a name→config object (`{ tools: {}, fs: {} }`); both forms are legal.

Record the exact `inject` list. It is the single most important fact for conversion — every later step depends on it.

## Step 2 — Audit the service surface

For each key in `inject`, classify it against this IDE:

| Class | Meaning | Action |
| --- | --- | --- |
| Provided | Host mounts an equivalent implementation | No change needed |
| Missing | Host has no implementation | Conversion must supply it, or the plugin is rejected at install |
| Client UI | Renderer-only capability (slots/theme/locale/conversation/client modules/`remote.*`) | Not applicable to host process — exclude, do not count as missing |

Run the IDE's own diagnostics rather than guessing: install the directory and read the rejection reason, or open the plugin's diagnose dialog. A rejection reads `incompatible-services:<key1>, <key2>` — those are the exact missing keys.

Report the table to the user before writing any code. If the plugin only misses client UI keys, the verdict is "not applicable", not "broken".

## Step 3 — Decide the conversion shape

Three shapes, in order of preference:

1. **As-is install** — every `inject` key is Provided or Client UI. No conversion; install the directory directly.
2. **Manifest adoption** — the package has no `plugin.json` but declares `@deepseek-ai/cordis` as a peer dependency plus a `main` entry. This is a standard cordis plugin package and is recognized without a manifest. Do not add a manifest.
3. **Config completion** — the plugin's `Config` has required fields (`provider`, `cwd`, `dshHome`, …). Supply them at install/activation time; never patch the plugin's own `Config` schema.

Only when a Required key is Missing does conversion touch code, and then the change belongs in the **plugin's own repository**, not here.

## Step 4 — Handle workflow plugins

A workflow plugin additionally declares `contribution.workflow`:

```json
{
  "contribution": {
    "workflow": {
      "id": "idea",
      "name": "Idea workflow",
      "trigger": "idea",
      "phases": ["open", "design", "build", "verify", "archive"],
      "statusInjection": { "template": "workflow={id} phase={phase} change={change}" },
      "activationPrompt": "first-turn body",
      "skillsDir": "./skills",
      "hooksFile": "./hooks/hooks.json"
    }
  }
}
```

Rules that conversion must respect:

- `id` must match `^[a-z0-9][a-z0-9_-]*$`; `phases` must be a non-empty array. Both are fail-loud.
- `skillsDir` / `hooksFile` are relative to the plugin root and must not escape it.
- Hooks that belong to the workflow must carry `workflowId` so they only take effect after the workflow is initialized in the workspace.
- `setup.steps[].mode: "probe"` must be idempotent; a non-zero probe skips the remaining install steps.

## Step 5 — Verify activation

Verification is mechanical, not declarative:

1. Install the directory through the plugin panel (or the install RPC).
2. Confirm the plugin row shows enabled and the assistant/plugin runtime reports it active.
3. Confirm the contributions actually appear: tools in the tool list, commands under `/`, skills in the skill catalog, workflow in the `#` menu.
4. Invoke one contribution end-to-end (call one tool, or run one command) and confirm a real result — a registered-but-unusable contribution is a failure.

Report pass/fail per contribution with the observed evidence. Do not report success from the install step alone.

## Step 6 — Report

Deliver a short report with four parts:

1. **Package facts** — name, version, entry, `inject` (verbatim).
2. **Surface table** — each key classified Provided / Missing / Client UI.
3. **Verdict** — as-is / manifest adoption / config completion / not applicable.
4. **Evidence** — activation result plus one end-to-end invocation result.

If the verdict is "missing services", list the exact keys and state that the plugin was rejected at install; do not suggest disabling the check.

## Don'ts

- Don't rewrite `peerDependencies` or add overrides to make a plugin resolve.
- Don't vendor plugin source into the IDE repository.
- Don't invent service keys the host does not provide; check the diagnose dialog first.
- Don't claim client UI keys are missing — they are out of scope by design.
- Don't skip the end-to-end invocation: activation without a working contribution is not conversion success.
