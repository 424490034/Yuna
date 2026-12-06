# Event and hook contracts

This file describes the runtime contracts a converted plugin relies on: how events dispatch, which hooks are gated, and what the tool execution wrapper does.

## Event dispatch modes

Every event name has one fixed dispatch mode. A listener written for the wrong mode silently misbehaves, so check the mode before relying on an event.

| Mode | Semantics | Use for |
| --- | --- | --- |
| `emit` | synchronous fan-out, return values ignored | notifications, observations |
| `parallel` | all listeners run, results collected | independent aggregation |
| `serial` | listeners run in order, first non-undefined result stops the chain | first-answer-wins |
| `bail` | same as `serial` but truthy result stops | early veto |
| `waterfall` | each listener receives `next` as the last argument; **not calling `next()` short-circuits** | interception, rewriting |

## Interception points that matter most

### File system intents

```
'fs/write-intent'(target, actor, next) => Promise<FsWriteIntent | undefined>
'fs/edit-intent'(target, actor, next) => Promise<FsWriteIntent | undefined>
'fs/delete-intent'(target, actor, next) => Promise<FsWriteIntent | undefined>
'fs/observed'(target, observation, actor) => void        // emit, not waterfall
```

`FsWriteIntent` is either `{ kind: 'createIfAbsent' }` or `{ kind: 'replaceIfVersion', version }`. Returning an intent claims the decision: the host verifies it before touching the disk and refuses the write on mismatch. `fs/observed` reports what actually happened (`{ kind: 'present', version }` or `{ kind: 'absent' }`).

A plugin that guards writes must both return the intent **and** stay consistent with `fs/observed`, otherwise later version checks fail against a stale observation.

### Working directory access

```
'working-directory/access'(request, next) => Promise<string>
```

`request` carries `{ agent, path, signal }`. Returning a different string redirects the effective directory for that call; not calling `next()` denies it.

### Tool execution

```
'tools/execute'(exec, next) => Promise<ToolExecutionResult>
```

A wrapper may only change `exec.signal`. It does not get to rewrite arguments or fabricate results. If the wrapper never calls `next()`, the host replays the returned result **only** when the abort signal was not raised; once aborted, the real tool body runs so cancellation stays authoritative.

Wrapper errors are logged and the real tool body runs — a broken wrapper degrades to "no wrapper", never to "tool is gone".

### Approval and questions

```
'approval/request'        (waterfall)  -> answerer decides allow/deny
'user-questions/request'  (waterfall)  -> answerer supplies answers
```

Four approval outcomes exist: `allowed-once`, `rejected`, `cancelled`, `unavailable`. `cancelled` takes priority over everything. A policy of `never` never asks anyone. No answerer registered means `unavailable`, never a silent allow.

## Hook gating

Plugin hooks merge into the workspace hook chain. A hook carrying `workflowId` is merged **only when that workflow is initialized in the current workspace**:

- workflow not initialized → hook is filtered out, guard does not run;
- no `workflowId` → hook always merges (ordinary plugin behavior).

The merge recalculates the config hash, so adding or removing a workflow re-triggers the approval gate rather than silently changing the effective hook set.

## Contribution gates

Workflow-class plugin contributions carry `gate: { kind: 'workflow', id }`. They are registered when the plugin activates but stay invisible to the host until that workflow is the active one. Ordinary tool/skill plugins carry no gate and behave as "enabled means effective".

## Lifecycle events the host emits

| Event | When |
| --- | --- |
| `agent/created` | turn starting |
| `agent/status` | before each step |
| `agent/assistant-stream` | text delta; the end frame does **not** mark a turn end |
| `tools/result` | plugin tool finished (success or failure) |
| `tools/change` | tool registered or removed |
| `commands/change`, `skills/change` | contribution registry changed |

## Rules for converted plugins

- Subscribe with the mode the event declares; a `waterfall` listener must accept and decide on `next`.
- Never assume `tools/execute` lets you rewrite arguments — it only exposes the abort signal.
- Clean up every listener and route registration on dispose; the host re-applies the plugin on config change.
- Do not emit `agent/assistant-stream` end frames expecting a turn to end; turn lifecycle belongs to the host.
