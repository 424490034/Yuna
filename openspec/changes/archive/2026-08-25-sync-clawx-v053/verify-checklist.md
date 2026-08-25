# 死代码 / 孤儿逻辑检查清单（verify 阶段执行）

> 目标：确保 sync-clawx-v053 同步完成后，`src/main/utils/openclaw` 与 `src/renderer/src/features/openclaw` 不残留死代码、孤儿文件、孤儿逻辑（从未被调用的导出、重复副本、悬空引用）。
>
> 判定基准：ClawX v0.5.3 快照（`.tmp-sync/clawx-v053`，若已清理则以 `openspec/changes/sync-clawx-v053/design.md` 的文件映射表为准）。

## 一、检查前置

- [ ] 0.1 确认基准快照可用（`.tmp-sync/clawx-v053` 存在，或 design.md 映射表可查）
- [ ] 0.2 `pnpm run typecheck` 通过（tsgo main+renderer，0 错误）
- [ ] 0.3 `npm run build` 通过（main/preload/client 全部构建成功）

## 二、孤儿文件检测（文件级，零引用即孤儿）

- [ ] 2.1 对 `src/main/utils/openclaw/**/*.{ts,tsx}` 每个文件执行反向引用扫描：全仓 Grep `from '.*<文件名>'`（含 `@/`、相对路径两种写法），零引用且非入口（非 index.ts barrel、非 nodeServer handler 注册点）→ 判定孤儿
- [ ] 2.2 对 `src/renderer/src/features/openclaw/**/*.{ts,tsx}` 同样扫描；例外：页面入口（pages/*/index.tsx 由路由引用）、Provider 根组件
- [ ] 2.3 检查 nodeServer 注册链：`src/main/utils/nodeServer/server/` 下注册的每个 openclaw 相关 handler，其 Strategy 类必须存在且被注册表引用；反向：openclaw 内每个导出的 Strategy 必须出现在注册表
- [ ] 2.4 检查路由枚举：`NodeIPCServerUrl` 中 openclaw 相关的每个枚举值，渲染侧（useRequest/postIpcHttp 调用点）至少 1 处使用；零使用 → 孤儿接口

## 三、死导出检测（符号级）

- [ ] 3.1 对 openclaw 目录所有 `export`（函数/类/常量/类型）抽样逆向引用：全仓 Grep 符号名，零引用 → 死导出。重点：v0.5.3 同步中被改名/删除但旧导出残留的（如旧 `projectSessionRunState(status, hasActiveRun)` 双参版本）
- [ ] 3.2 barrel（index.ts）只做 re-export：确认没有 export 未被内部文件定义的悬空 re-export，也没有被 re-export 但全仓无人消费的符号（连续两轮 sync 均无人用 → 删除）
- [ ] 3.3 类型导出检查：`_PROVIDER_TYPES` / `BUILTIN_PROVIDER_TYPES` 数组每个字符串值必须有对应的 registry provider 条目与 ProviderType 联合类型成员，三方一致；反之 registry 中每个 provider 的 type 必须在这两个数组中（防再出现 moonshot-global 式遗漏）

## 四、重复副本检测

- [ ] 4.1 同名文件多点存在检测：`stores/session-*.ts`、`components/AcpFileCard` 类顶层 vs 子目录重复——Glob `**/session-catalog.ts`、`**/session-status.ts`、`**/AcpFileCard*` 等，确认唯一副本（本次已清理 3 处，防回潮）
- [ ] 4.2 功能重复检测：`lib/error-message` vs `lib/api-client.toUserMessage`、`lib/image-generation` vs `apis/image-generation`、`use-new-chat-action` vs Sidebar 内联——确认每对只保留一份实现，另一份不存在残留文件
- [ ] 4.3 v0.5.3 已删除的上游文件在 yuan 不应残留：gateway/client.ts、reload-policy.ts、rpc-backpressure.ts、前端 baseline-cache/helpers/history-transcript-*、runtime-send-actions、ExecutionGraphCard、task-visualization、image-generation-status、ChatMessage、ModelProviderSection、SessionGroupSection、toolbar-helpers、SessionRenameModal、SkillPicker——逐一 Glob 确认不存在

## 五、孤儿逻辑检测（被调用但无数据来源/无消费方）

- [ ] 5.1 数据链路完整性：store 中定义的每个 action/selector，至少有一个组件消费（Grep 调用点）；chat store（1377 行）重点抽查 `chat-compat.ts` 兼容层导出的每个旧 API 是否仍被 yuan 跨功能 composer 使用，无人用的兼容 API → 删除
- [ ] 5.2 hostApi 契约一致性：`shared/host-api/contract.ts` 定义的每个方法，主进程实现（src/main/utils/openclaw）与渲染侧调用（features/openclaw）至少一端真实使用；两端都无人调的方法 → 孤儿契约（本次已核对 imageGeneration* 属此类，维持不实现）
- [ ] 5.3 悬空事件/监听：`useIpcOn`/ipcMain.on 中 openclaw 相关的每个 channel，必须有对应的发送方；只有监听无发送 → 死监听
- [ ] 5.4 envVar 检查：registry 中每个 provider 的 envVar（如 MOONSHOT_GLOBAL_API_KEY）在主进程读取链路（openclaw-auth / provider-validation）被一致处理

## 六、工具化建议（可选加强）

- [ ] 6.1 引入 `knip` 或 `ts-prune` 做 CI 级死导出检测，白名单排除 Electron 入口与 nodeServer 注册点
- [ ] 6.2 `dependency-cruiser` 生成 openclaw 模块依赖图，orphan 规则（无入边的非入口节点）设为 error

## 七、结论记录（2026-08-25 执行完毕）

### 执行结果总览

| 节 | 结论 |
|---|---|
| 二 孤儿文件 | **PASS**（处置完成：删 4 个纯孤儿，3 项可启用保留） |
| 三 死导出 | **PASS**（chat-compat 全消费；死导出记录在案保留） |
| 四 重复副本 | **PASS**（无同名副本、无等价对残留、无 v0.5.3 已删文件残留） |
| 五 孤儿逻辑 | **PASS**（IPC 监听全部有发送方；hostApi 契约两端核对完成） |
| 附 | typecheck 0 错误（删除后复验通过） |

### 二节处置明细（用户确认："删纯孤儿，留可启用"）

**已删除（纯孤儿，上游 v0.5.3 不存在或已删）**：
- `src/main/utils/openclawSdk.ts` — 与 `openclaw/utils/openclaw-sdk.ts` 完全重复且零引用
- `openclaw/shared/language.ts` — 上游不存在，yuan 独有零引用
- `openclaw/utils/gemini-cli-oauth.ts` — 上游不存在，yuan 独有零引用
- `openclaw/gateway/gateway-watchdog.ts` — 上游不存在（manager.ts 仅残留日志前缀字符串）

**保留待启用（上游有引用方，yuan 侧由 nodeServer 等价实现替代，v0.5.4+ 同步时评估接入）**：
- `openclaw/utils/channel-status.ts` — 上游 channels-api.ts:44 使用（computeChannelRuntimeStatus 等）
- `openclaw/utils/openclaw-sdk.ts` — 上游 channels-api.ts:73 使用（Discord/Telegram/Slack 目录与消息目标工具）
- `openclaw/extensions/`（7 文件）— 上游 main/index.ts:21-22 使用（extensionRegistry + loadExtensionsFromManifest）

### 三节记录在案（用户确认："全部保留"，均为 API 预留，不删）

- renderer `apis/groupChat` 约 40 个零消费 hooks（useRoomDetail/useMemberList/useOrchestration*/useStrategy* 等）— 群聊功能演进预留
- 6 个零使用 `NodeIPCServerUrl` 枚举：OpenClawSettingsQuery/Edit/Reset/WorkspaceLabels/SetWorkspaceLabel、OpenClawCronHistory（cron 历史实际走 `/openclaw/cron/sessionHistory` 字符串路径）
- `provider-model-sync.ts` 3 个死导出（buildNonOAuthAgentProviderUpdate 等）、`getProviderEnvVars()`、`clearPendingSecondInstanceFocus`
- 风格项：`lib/host-api.ts` 约 20 处用字符串路径绕过枚举调用（非死代码，建议后续改用枚举键）

### 三节 ProviderType "差异"澄清（非问题）

`contract.ts` ProviderType（含 modelstudio、无 zhipu/qwen-portal）与上游 v0.5.3 完全一致；yuan 的 `types.ts`/`registry.ts` 保留 zhipu/qwen-portal 是 yuan 有意适配（ai/config/runtimeConfig.ts 也在用 zhipu），两套类型服务不同层，不修。
