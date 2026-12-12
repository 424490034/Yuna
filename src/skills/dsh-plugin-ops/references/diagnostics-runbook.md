# Quick diagnostics runbook

Concrete commands and log anchors for each failure class. All RPC calls go to
the local serve port (dev default 14520; read `LOCAL_SERVE_PORT` from the
userData `config.json`).

## Runtime state

```bash
curl -s -X POST http://127.0.0.1:<port>/api/ide/plugin/rpc \
  -H "Content-Type: application/json" \
  -d '{"action":"plugins:getRuntimeState","payload":{},"yunaWinId":""}'
```

Read: `tools` count + sample names, `plugins` array with per-plugin
activation/skill/tool summaries.

## Bundle rows

```bash
# list rows (per plugin install dir)
{"action":"plugins:listBundleRows","payload":{"installDir":"<abs path>"}}

# toggle a row (patch write-back + hot reload)
{"action":"plugins:setBundleRowDisabled","payload":{"installDir":"<abs path>","rowId":"<row id>","disabled":false}}

# update a row's config independently (hot reloads when mounted)
{"action":"plugins:setBundleRowConfig","payload":{"installDir":"<abs path>","rowId":"<row id>","config":{}}}
```

Row toggle error codes and meanings: `bundle-patch-not-found` (wrong
installDir), `bundle-row-not-found` (bad rowId), `bundle-row-disabled-expression`
(expression-valued disabled; edit the patch manually), `bundle-patch-unwritable`
(file lock/permission).

## Log anchors (`logFolder/<date>/ai.log`)

| Line pattern | Meaning |
| --- | --- |
| `[cordis] plugin "<id>" loader.create start/done` | install attempt lifecycle |
| `[cordis] plugin "<id>" not active: <reason>` | fiber did not reach ACTIVE; reason carries fiber state or waiting services |
| `[cordis] plugin "<id>" 未激活诊断: ...` | entry surface + module import surface for PENDING diagnosis |
| `[cordis] event "<name>" listener failed: <stack>` | a plugin listener threw; host contained it; the stack names the plugin file |
| `[cordis] tools/execute listener failed` | official pre/post pipeline listener threw (often the checkpoint-policy flush path) |
| `session "<id>" is not live in this store` | resolved (facade store entry); if it reappears, facade was created before sessions mounted |

## Install gate rejection

`incompatible-services:<k1>, <k2>` → the exact missing inject keys. Cross-check
each key against `support-matrix.md` (provided list) and the client-UI
exclusion list before declaring the plugin unsupported.

## Engagement order for "plugin not working"

1. `plugins:getRuntimeState` — is the plugin listed and active? tools present?
2. Plugin panel diagnose dialog — missing services / fiber state / fiber error.
3. `ai.log` grep for the plugin id — load attempt lifecycle lines.
4. One end-to-end contribution invocation — a tool call or `/command`.
5. Listener-failure grep — correlate stacks to the owning plugin.
