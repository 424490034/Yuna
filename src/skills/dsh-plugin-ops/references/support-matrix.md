# Provided service surface (current)

Source of truth: host mount list in `cordisHostServiceMount.ts` plus the
service catalog. Verify against live code before relying on this table; the
surface grows as adapters land. Last updated: 2026-12-12 (after the
event-surface sync rounds).

## Provided (host mounts a working implementation)

| Service key | Backed by |
| --- | --- |
| `tools` / `commands` / `skills` | host registries |
| `invariants` | `@deepseek-ai/dsh-invariants` |
| `sessionProjections` | `@deepseek-ai/dsh-session-projection` |
| `systemPrompt` | `@deepseek-ai/dsh-system-prompt` |
| `fs` | `@deepseek-ai/dsh-fs-local` |
| `subprocess` | `@deepseek-ai/dsh-subprocess-local` |
| `shell` / `shellEnv` | platform backend / `@deepseek-ai/dsh-shell-env` |
| `sessions` | `@deepseek-ai/dsh-session` (facade sessions are entered into this store) |
| `agents` / `goals` | `@deepseek-ai/dsh-agent` / `@deepseek-ai/dsh-goal` |
| `llm` | `@deepseek-ai/dsh-llm` (official `ctx.llm.stream` waterfall works) |
| `subagents` | `@deepseek-ai/dsh-subagent` + spawn/fork transports |
| `attachments` | `@deepseek-ai/dsh-attachment-local` |
| `credentials` | `@deepseek-ai/dsh-credentials-local` |
| `settings` | `@deepseek-ai/dsh-settings` (+ host `settings.register` compat shim with `watch`) |
| `sessionPersistence` / `sessionQuery` | official packages |
| `tokenMeter` / `compaction` / `toolResultPruner` | official packages |
| `sandbox` / `authorization` | official packages |
| `codeRuntime` (PTC) / `deepseekLlmApiExtensions` | official packages |
| `connection` | host HTTP service |
| `approval` / `userQuestions` / `workingDirectory` / `jobs` | host services |
| `agentDefaultModel` | official row (neutral default; IDE model system is authoritative) |
| `webServer` | official row, host-mounted with authorize + routes adapters |
| `configEditor` / `profileContext` | host bridge equivalents |

## Event surface (dispatched by the host event bus)

All events below reach both root listeners and agent-scoped listeners
(`agent.ctx.on`), the latter filtered by facade identity:

- `agent/*`: created (serial), status, disposed, pre-step (waterfall),
  request (waterfall, provider/model/reasoningEffort locked),
  request-error (waterfall, `{kind:'retry'}` claims), turn-stopping (serial),
  error, assistant-stream (payload carries `agent`)
- `tools/*`: change, result (`[exec, result]` — exec is the FIRST argument and
  carries `agent`), pre-execute / execute / post-execute (waterfall, host
  plugin-tool pipeline)
- `session/*`: created, disposed, event (`[session, event]` — projected on
  assistant message persistence)
- `system-prompt/assemble` (waterfall via prompt assembly forwarding),
  `settings/document-updated` `(namespace, revision)`,
  `agent/inbox/inserted` `{agent, message}` (on user message persistence),
  `llm/stream` (waterfall wrapping the IDE main stream),
  `llm/adapters-updated` + `llm/models-updated` (on model settings changes),
  `tools/change`, `commands/change`, `skills/change`
- Official rows self-dispatch their own events when mounted (`subagent/*`,
  `webserver/*`, `fs/*`, `schedule/*`, …) — no host wiring needed.

Long-tail keys not yet dispatched (~40: `workflow/*`, `api-session/*`,
`goal/*`, `forge/*`, `feedback/committed`, `timeline/priority`, …) are
on-demand: add a dispatch function + host anchor when a plugin actually
listens to one (audit doc §三 defines the maintenance policy).

## Explicitly unavailable

- `terminals`, `sandboxPolicy`, `sessionTitle`, `planMode`
- client-UI keys (renderer-only; see the exclusion list in
  `dsh-plugin-convert/references/support-matrix.md`)

## Support levels (支持级别)

Derived from the `plugins:doctor` report (ignoring the `activation` check, which
only reflects enablement):

| Level | Criteria |
| --- | --- |
| 完全支持 (full) | manifest recognized, all required services provided, preflight clean |
| 部分支持 (partial) | installable and runs, but a `warn` check (client-UI capability, non-applicable preflight item) or a known limitation below applies |
| 暂不支持 (unsupported) | `error` check: manifest unrecognized, required service missing/unavailable, or preflight blocked |

## Known limitations / 无法支撑（部分支持或暂不支持）

- **`useConversation`** — IDE does not run the official ui-conversation assembler;
  `useConversation` returns an empty `ConversationSnapshot`. Conversation-view
  plugins (`ui-chat` / `ui-conversation` / `ui-subagent` style) get empty views →
  treat as 部分支持.
- **Host-persisted unread / reading records** — unread is renderer-memory only;
  `sessionStatus.completionUnread/completionFailed` are bridged from the IDE unread
  set + local `mark()`. Cross-window/reload persistence is absent → 部分支持 for
  session-list/status/badge plugins.
- **`accountUi`** — placeholder (`{ view: undefined, failed: false }`); the IDE has
  no DeepSeek-platform account counterpart (only provider credentials / IM channel
  logins) → 部分支持 for account/notification plugins.
- **Approximate slot mappings** — `conversation.header* → chat.header.right`,
  `sidebar.right.tab.* → sidebar.right.tab`, `deliverables.review.file.actions →
  chat.message.after`, etc. owner props / placement may differ.
- **Slots without a host outlet** — `mnemon.component.settings/status`,
  `mnemon.source.page` have no host outlet (unless the plugin renders them as
  children); `settings.plugins.sectionIcon` and the `conversation.images.content`
  factory have no consumer.
- **`workspaceChanges.summary`** — first synchronous call returns `undefined` while
  the host summary is prefetched and cached.
- **`webTerminals`** — bridged to the IDE terminal (`term:*` RPC: create, subscribe,
  write, resize, rename, kill, list, profiles); agent-control hand-back and the
  streaming roster semantics are simplified → 部分支持 for sidebar-terminal plugin.
- **Gateway client** — `RemoteSnapshotStream` / `RemoteJournalStream` implemented;
  the standalone `RemoteStream` export is not provided; `RemoteJournalStream`
  has light test coverage.
- **Not-installed official UI packages** — `ui-chat`, `ui-conversation`,
  `ui-layout`, `ui-settings-general`, `ui-sidebar-*`, `ui-approval`,
  `ui-user-questions`, `ui-plan`, `ui-schedule` are not in this repo's
  node_modules; their slot owner props are unverified (slot alias map only).
