# Supported surface matrix

This file lists which DSH capabilities this IDE provides and which are out of scope. Read it before auditing a plugin so classifications are consistent.

## Provided (host mounts a working implementation)

| Service key | Backed by | Notes |
| --- | --- | --- |
| `tools` | host tool registry | plugins register model-facing tools |
| `commands` | host command registry | plugins register slash commands |
| `skills` | host skill catalog | plugins register skills |
| `invariants` | `@deepseek-ai/dsh-invariants` | package-level runtime invariants |
| `sessionProjections` | `@deepseek-ai/dsh-session-projection` | projection registration and reads |
| `systemPrompt` | `@deepseek-ai/dsh-system-prompt` | prompt sections merge into the host prompt |
| `fs` | `@deepseek-ai/dsh-fs-local` | local filesystem |
| `subprocess` | `@deepseek-ai/dsh-subprocess-local` | local child processes |
| `shell` | platform-selected backend | pwsh on Windows, bash elsewhere |
| `shellEnv` | `@deepseek-ai/dsh-shell-env` | trusted shell environment variables |
| `jobs` | host jobs registry | background task registry |
| `approval` | host approval service | policy evaluation plus in-IDE approval cards |
| `userQuestions` | host question service | renders as the IDE ask form |
| `workingDirectory` | host directory service | session directory plus access waterfall |
| `agents` | `@deepseek-ai/dsh-agent` | agent registry and initiator attribution |
| `sessions` | `@deepseek-ai/dsh-session` | event-sourced session store |
| `goals` | `@deepseek-ai/dsh-goal` | goal creation and advancement |
| `llm` | `@deepseek-ai/dsh-llm` | adapter registration and model discovery |
| `connection` | host HTTP service | exact routes plus request authentication |
| `subagents` | `@deepseek-ai/dsh-subagent` | plus in-process `spawn` / `fork` transports |
| `attachments` | `@deepseek-ai/dsh-attachment-local` | attachment registration |
| `credentials` | `@deepseek-ai/dsh-credentials` | credential records and references |
| `settings` | `@deepseek-ai/dsh-settings` | settings namespaces |
| `sessionPersistence` | `@deepseek-ai/dsh-session-persistence` | persistence seam |
| `sessionQuery` | `@deepseek-ai/dsh-session-query` | session content queries |
| `tokenMeter` | `@deepseek-ai/dsh-token-meter` | usage metering and pricing |
| `compaction` | `@deepseek-ai/dsh-compaction` | context compaction |
| `toolResultPruner` | `@deepseek-ai/dsh-compaction-tool-result-pruner` | tool result pruning |
| `sandbox` | `@deepseek-ai/dsh-sandbox` | sandbox capability surface |
| `authorization` | `@deepseek-ai/dsh-authorization` | authorization registration |
| `codeRuntime` | `@deepseek-ai/dsh-code-runtime` | PTC code runtime |
| `deepseekLlmApiExtensions` | `@deepseek-ai/dsh-deepseek-llm-api-extensions` | LLM API request extensions |

## Bridged later (official implementation exists, adapter not yet wired)

These keys have an official implementation but require an adapter to the IDE's own subsystem. A plugin depending on them is **rejected at install** until the adapter lands; report the key, do not patch the plugin.

Representative keys: `sessionController`, `workspaceController`, `workspaceFiles`, `workspaceRegistry`, `web`, `webServer`, `mcpManager`, `mcpClientHost`, `mcpResources`, `permissionPresets`, `jobController`, `storage`, `storageDomain`, `agentDefaultModel`, `workflowEngine`.

## Out of scope (renderer-only)

Plugins whose `inject` contains any of these are client UI plugins. They are **not applicable** to host-process activation, and their keys are never counted as missing.

- Slot/UI extension points: `slots`, `layout`, `sidebarRight`, `sidebarRightTabs`, `conversation`, `uiConversation`, `uiSession`, `uiWorkspace`, `uiRenderer`, `contextMenus`, `commandUi`, `accountUi`, `feedbackUi`, `userQuestionPanels`, `documentPreviews`, `fileActions`, `fileDrag`, `fileUploads`, `inputTriggers`.
- Presentation: `theme`, `locale`, `shortcuts`, `configForms`, `settingsSchema`, `modules`, `clientModules`, `config`, `resources`, `scriptRealms`.
- Client proxies: every key beginning with `remote.`, plus `remoteConnection`, `productAnalytics`, `chatFileMentions`, `connectorAccounts`, `pluginChanges`, `pluginEvents`, `pluginNavigation`, `pluginRegistryProbe`, `sessionStatus`, `sessionToolResults`, `modelDirectories`.

## Explicitly unavailable

- `terminals`: the official implementation is not the package default export.
- `sandboxPolicy`: construction requires deployment-side configuration.
- `sessionTitle`, `planMode`: construction requires mandatory section/config injection.
- `cliAccounts`, `upstreamSkills`, `connectorAccounts`: the official connector packages are not in this dependency tree.

## How to check without guessing

Install the directory and read the rejection reason, or open the plugin's diagnose dialog. A rejection message is `incompatible-services:<key1>, <key2>`; those keys are exactly the missing ones. A diagnose report classifies each dependency as missing or not-applicable, so the two never get conflated.
