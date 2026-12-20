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
| 完全支持 (full) | manifest recognized, all required services provided, preflight clean, no compatibility limitation |
| 部分支持 (partial) | installable and runs, but a `warn` check (client-UI capability, non-applicable preflight item, or a `compatibility` limitation) applies |
| 暂不支持 (unsupported) | `error` check: manifest unrecognized, required service missing/unavailable, or preflight blocked |

## Recently resolved contract gaps

- **Standalone `RemoteStream`** — exported by the gateway client compatibility
  module with physical generation, carrier retry, restart, dispose and single
  consumer semantics. Multi-client DSH Host unavailability still follows the
  IDE carrier model.
- **Conversation View runtime** — `conversationEvents` and `conversationViews`
  are exposed to client plugins. Retained IDE session event windows are rebuilt
  into official Definition Contexts, turn/step locations, Location data, view
  targets and grouped readers; slot `useConversation` now reads the session's
  assembled snapshot rather than a shared empty object.
- **IDE subagent projection** — DSH `subagentCatalog`, `subagent` and
  `subagentTiming` projections are materialised from the IDE's existing
  `AgentSessionState`. `uiWorkspace.openSession(address)` routes to the existing
  IDE subagent drawer. No second subagent runtime or native DSH session is
  created.
- **`sidebar.session.action`** — rendered as a real HOC around the existing New
  Agent button; plugin children receive the original button as `children`.
- **Subagent UI primitives** — added the official `DropZone`, `MenuSurface`,
  `IconAgentsOutlineRegular` and `IconPanelLeftOutlineRegular` exports used by
  `dsh-client-ui-subagent`.
- **Chat Markdown fence HOC/Factory** — `conversation.chat.markdown.fence` is
  rendered by the existing IDE Markdown renderer with language-keyed HOC
  selection, `lang`/`code`/`streaming` owner props, and the base code fence as
  `children`; official `ui-action-cards` activation no longer reports an
  unsupported slot.
- **Connectors compatibility surfaces** — `connectors.actions` and
  `connectors.custom` are rendered inside the existing IDE MCP panel and map
  `setView` / `view` to its existing MCP server drawer. The official
  ui-connectors panel is skipped so it cannot duplicate the IDE MCP UI.
- **Message image content Factory** — `conversation.images.content` is consumed
  by the existing message image strip through `PluginFactoryOutlet`; preview URLs
  are prepared with the IDE's existing attachment pipeline.
- **Developer tools bottom tabs** — `devtools.bottom.tab` contributions appear
  after the built-in Problems / Output / Terminal / Debug tabs in the existing
  IDE bottom panel.
- **Git change extension points** — `forge.changes.toolbar` and
  `forge.changes.file.menu` are rendered by the existing Git pane and file
  context menu using the current IDE session and changed-file facts.
- **Plugin section icon** — `settings.plugins.sectionIcon` is rendered inside
  each plugin-contributed settings tab button.- **Unread persistence** — `sessionStatus.mark()` records are versioned in the
  same-origin local storage, synchronize across IDE windows via `storage`, prune
  sessions removed from the retained catalog, and still merge with the IDE unread
  set. Remote DSH Web clients attached to the same Host do not share this local
  record; for local IDE use this closes reload/cross-window loss.

## Known limitations / 无法支撑（部分支持或暂不支持）


- **`accountUi`** — stable placeholder (`{ view: undefined, failed: false }`) plus
  `clientMetadata`. IDE has no DeepSeek Platform credential, balance or
  notification-center counterpart; mapping unrelated model credentials would be
  incorrect → 部分支持 for account/notification plugins.
- **Approximate slot mappings** — 68 official slot names are mapped to the nearest
  IDE surface (for example session header, composer, message tail, model option,
  document sidebar and settings entries). Owner props or physical placement may
  differ; `plugins:doctor` now emits a `compatibility` warning when the plugin
  bundle uses a known approximate name.
- **Forge provider and review semantics** — all four Forge review slots have
  real IDE outlets, and `ctx.forgeChanges` supports local change addresses and
  annotation sources. The IDE does not implement GitHub/GitLab change-request
  polling, remote review threads or durable Forge review comments; the local
  review card uses `ref/headSha/state = null`, and comments are local-only →
  部分支持 for full Forge review plugins. `listUnmappedOfficialSlotIds()` now has
  no top-level SlotMap gaps; `app-cast.overlay` and
  `conversation.chat.selection-actions` are child slots.
- **`workspaceChanges.summary`** — synchronous reader is backed by an async host
  request; the first call may return `undefined`, with the value available from
  cache after prefetch completes → 部分支持.
- **`webTerminals`** — basic create/subscribe/write/resize/rename/kill/list/profile
  operations map to IDE `term:*` RPC. Agent-control hand-back and streaming roster
  semantics are simplified because IDE terminals currently expose no origin or
  control-owner face → 部分支持 for sidebar-terminal plugins.
- **Official UI source audit** — the installed DeepSeek Harness app archive
  (`0.3.0-rc.4`) was audited for SlotMap and owner props. Those packages are not
  runtime dependencies of this repository, so contracts are checked statically;
  a package should still get a real activation smoke test before being labelled
  fully supported.