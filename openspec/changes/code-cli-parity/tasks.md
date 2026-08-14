# code-cli-parity 完成进度（tasks）

> 变更：code-cli-parity（full workflow，story）｜目标：编码 CLI 对齐 cherry-studio 原版能力
> Task 拆分原则：实现与集成在同一 Task 内完成（防未集成规则）。每个 Task 含实现 + 验证。

## 任务拆分

### P1 类型与存储层

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T01 | 扩展共享类型 codeCli.ts | ✅ 已完成 | CodeCliId(9)、CodeCliToolPreset、CliProviderConfig、CodeCliToolState、CodeCliConfigs、LaunchToolInput/TerminalInfo 升级、删除/停用旧 CliToolConfig 业务类型 |
| T02 | 迁移 CodeCliStore 至 per-tool 状态 | ✅ 已完成 | config 字段升级为 CodeCliConfigs；写队列（handler 内串行）；旧结构迁移函数；TDD |

### P2 后端能力（nodeServer/server/ai/codeCli.ts）

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T03 | 9 工具 preset 注册 + 安装/卸载/升级/版本检测 | ✅ 已完成 | npm install/uninstall/upgrade 真实成败判定；`--version` 回读；`npm view` 最新版；状态持久化；删除假安装（P0 硬伤修复） |
| T04 | 9 工具配置生成 builders | ✅ 已完成 | Claude/Codex/OpenCode/Gemini/Qwen/Kimi/Pi 配置生成；Qoder/Copilot 登录引导（无配置）；路径与结构逐个验证官方文档；脱敏修复（P0） |
| T05 | 事务写入 configWriter + read/clear | ✅ 已完成 | 快照→临时文件0600→rename 原子替换→失败回滚；读取/清除接口 |
| T06 | 三平台终端检测 + 启动 | ✅ 已完成 | macOS/Windows/Linux 终端枚举+5min缓存；环境变量注入；shell 防护（posixQuote/escapeBatchText/model id 白名单）；bat0600+清理；目录校验；gemini-cli `--model` 三平台传递（macOS/Linux 内联脚本 + win32 bat）；网关模式强制 `GOOGLE_GENAI_API_VERSION=v1beta` |
| T07 | resolveProvider 收敛 + 接口接线 | ✅ 已完成 | 保留 providerService/getApiKey 路径，删除 openclaw-auth 兜底；router 注册 13 个接口（含 upgrade/read/clear）；写队列防并发；删除 @deprecated 过渡方法；网关启动/写盘 model 转 `providerId:model` 地址格式 |

### P3 前端（features/ai/pages/TraceSettings/components/CodeCli/）

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T08 | cliTools 常量 + useCodeCli 状态 hook | ✅ 已完成 | 9 工具 preset（中文名/图标/协议）；per-tool providers map + current/terminal/directory + 写队列 + upsert/delete/reorder/selectFolder(dialog:open 真实接入，P0) |
| T09 | 安装/版本 hooks | ✅ 已完成 | useCliToolInstall（安装/升级/移除 + loading/error 状态）；useCliVersionStatuses（当前/最新/可升级） |
| T10 | 供应商过滤/元数据 hooks | ✅ 已完成 | useSortedSupportedProviders（模型协议兼容过滤）；useConfigMetadata；provider-less 工具返回空列表 + 登录引导数据 |
| T11 | CodeCliSidebar + ContentPanel + VersionStatusCard + ConfigList | ✅ 已完成 | 工具列表/状态点/版本；版本状态卡（升级按钮）；provider 配置列表（搜索/排序/当前标记/编辑/删除） |
| T12 | ConfigEditPanel + LaunchDialog + CodeCliPanel 组装与集成 | ✅ 已完成 | 模型选择器（共用数据源级联）；raw 参数编辑（RawConfigEditor + monaco）；启动对话框（目录+三平台终端+loading）；GatewayConfigModal（网关模式）；CodeCliPanel 组装；TraceSettings 接入；删除旧 CodeCliSettings/LaunchDialog |

### P4 验证收尾

| 任务ID | 任务 | 状态 | 说明 |
| ------ | ---- | ---- | ---- |
| T13 | typecheck + eslint + 冒烟验证 | ✅ 已完成 | 修改文件 typecheck/eslint 全绿；launcher/configBuilders/server handler 单测通过（56 用例）；功能同步复核补齐 gemini `--model` 三平台与网关 v1beta |
| T14 | 深度同步复核（sanitize 白名单 + 工具参数表单补齐） | ✅ 已完成 | 修复 sanitize `case 'open-code'`→`'opencode'` 分发失效（P0）；Claude env 白名单布尔开关透传 + 写盘转字符串；前端补齐 Claude 推理强度 + 10 个 env 开关、OpenCode autoCompact/OPENCODE_REASONING、Gemini/Qwen/Kimi 各开关字段（与 cherry 原版 ClaudeConfigFields/GeminiConfigFields/QwenConfigFields/KimiConfigFields/OpenCodeConfigFields 对齐）；新增 sanitize.test.ts（7 用例）；codeCli 96 用例全绿 + typecheck/eslint 全绿 |
| T15 | 第三轮深度复核（契约修正 + Pi/Gemini/own-login 修复） | ✅ 已完成 | Claude 权限模式契约修正（前端 `permissionMode`→`permissions.defaultMode`，与后端 sanitize 白名单一致，P0）；Claude env 开关值对齐 cherry（ENABLE_TOOL_SEARCH='true'/DISABLE_*='1'/ATTRIBUTION_HEADER='0'）+ 读回兼容字符串与历史布尔 + attribution 隐藏开关；Pi `api` 值映射修正（openai-completions/google-generative-ai 等，P0）；Gemini 保存仅管理可写键、保留非可写受管键（preferredEditor 等）；own-login 剥离 codex-auth 残留 apikey 凭证恢复自有登录；前端 subagent 移除后端不存在的 name 键；新增/更新测试 4 处；codeCli 99 用例全绿 + typecheck/eslint 全绿 |
| T16 | 第四轮复核（JSONC 容错 + baseUrl 归一化 + 协议协商） | ✅ 已完成 | JSONC 容错解析：parseJson 去除注释/尾逗号（自实现 stripJsonC，Claude settings 带注释/尾逗号不再解析成 `{}` 导致用户配置清空，P0 数据安全）；baseUrl 归一化：Claude 去末尾 `/v1`（二进制自行追加）、Gemini 去版本段（SDK 追加 /v1beta）、Codex/OpenCode/Qwen/Kimi 缺失 `/v1` 补齐、Pi 按 api 类型（google 补 /v1beta、anthropic 仅去尾斜杠、openai 补 /v1）；启动 env 与配置写入一致归一化；OpenCode npm 包 / Pi api 类型按供应商 `apiProtocol` 推导（anthropic→@ai-sdk/anthropic、responses→@ai-sdk/openai、gemini→@ai-sdk/google，P0），`ResolvedProviderConfig`/`BuildConfigContext` 扩展 apiProtocol、网关覆盖保留协议；修正共享类型过时测试（OPENCLAW 枚举为既定设计）；新增 configRender.test.ts（19 用例）+ builder 级 5 用例；codeCli 172 用例全绿 + typecheck/eslint 全绿 |
| T17 | 第五轮复核（模型元数据写入） | ✅ 已完成 | 模型元数据随写配置请求透传：前端模型目录（contextWindow/supportsReasoning）→ `modelMeta` → 后端 `WriteConfigInput` → builders；OpenCode 写入 modelLabel/limit.context/reasoning（contextWindow 正整数时写 limit，推理模型标 reasoning）；Pi 写入 name/contextWindow/reasoning（展示名回退 id）；Qwen 模型 name 优先 modelLabel；Kimi max_context_size 优先 contextWindow（缺省 128000）；`BuildConfigContext.resolved` 扩展 modelLabel/contextWindow/supportsReasoning；网关提交同样透传；新增 builder 级 4 用例；codeCli 176 用例全绿 + typecheck/eslint 全绿 |
| T18 | 第六轮深度复核（实现完整性 P1 修复） | ✅ 已完成 | 模型裸名链路修复（P1）：后端 codeCli.ts `stripModelProviderPrefix` 写盘/启动剥离 `provider/` 前缀（含 applyGatewayOverride 防双重前缀）；前端 useCliPanel 5 处（handleConfigSubmit/handleToggleCurrent 网关与已选分支/handleGatewaySubmit/handleLaunch）透传裸模型名，修复「所选模型不落盘」「ANTHROPIC_MODEL 带斜杠」「网关双重前缀」；macOS 终端启动对齐 cherry（SYSTEM_DEFAULT do script/iTerm2 write text/Tabby 剪贴板+keystroke 模拟粘贴，Tabby 修正为剪贴板方式），WSL 改 cmd.exe interop；configClear Qwen 补删 `security.auth.selectedType`；OpenCode builders 补 model options（anthropic thinking/openai reasoningEffort/google thinkingConfig）；redact 脱敏捕获组重构（键名引号收进组 1，修复 JSON `"apiKey"` 丢闭合引号）；新增/更新测试（terminals 4 + configBuilders 3 + server 4 + redact 结构修正）；codeCli 全量 16 套件 186 用例全绿 + 本变更文件 eslint 全绿 |

## 任务勾选清单

- [x] T01 扩展共享类型 codeCli.ts（9 工具/预设/每工具状态/配置结构/启动输入）
- [x] T02 迁移 CodeCliStore 至 per-tool 状态（写队列 + 旧结构迁移 + TDD）
- [x] T03 9 工具 preset 注册 + 安装/卸载/升级/版本检测（真实成败判定）
- [x] T04 9 工具配置生成 builders（含脱敏修复）
- [x] T05 事务写入 configWriter + read/clear（快照→临时文件→rename→回滚）
- [x] T06 三平台终端检测 + 启动（环境注入/shell 防护/gemini --model/网关 v1beta）
- [x] T07 resolveProvider 收敛 + router 13 接口接线（写队列防并发）
- [x] T08 cliTools 常量 + useCodeCli 状态 hook（9 工具 preset + 写队列）
- [x] T09 安装/版本 hooks（useCliToolInstall / useCliVersionStatuses）
- [x] T10 供应商过滤/元数据 hooks（协议兼容过滤 + provider-less 登录引导）
- [x] T11 CodeCliSidebar + ContentPanel + VersionStatusCard + ConfigList
- [x] T12 ConfigEditPanel + LaunchDialog + CodeCliPanel 组装与集成
- [x] T13 typecheck + eslint + 冒烟验证（56 用例 + gemini --model/v1beta 补齐）
- [x] T14 深度同步复核（sanitize 白名单 + 工具参数表单补齐，P0 修复）
- [x] T15 第三轮深度复核（契约修正 + Pi/Gemini/own-login 修复，P0）
- [x] T16 第四轮复核（JSONC 容错 + baseUrl 归一化 + 协议协商，P0）
- [x] T17 第五轮复核（模型元数据写入，176 用例全绿）
- [x] T18 第六轮深度复核（模型裸名链路 + macOS 终端 + redact 捕获组重构，186 用例全绿）

## 里程碑

| 里程碑 | 目标日期 | 状态 | 技术验证 |
| ------ | -------- | ---- | -------- |
| M1-后端能力完成（T01-T07） | 2026-08-12 | ✅ | install/version/writeConfig 冒烟 |
| M2-前端对齐完成（T08-T12） | 2026-08-12 | ✅ | UI 走查 + 端到端 |
| M3-全部完成（T13） | 2026-08-12 | ✅ | typecheck/eslint 全绿 |

## 技术债影响分析 — 2026-08-12

> 新建变更时必须执行，规范见 docs/rules/development.md「4.1 遗留技术债影响分析」。

- **已扫描技术债**：3
- **影响本期开发的**：
  - [x] TD-001 `server/ai/codeCli.ts` 假安装逻辑（npm 失败仍标记 installed）— 处理方式：**纳入开发（T03）**
  - [x] TD-002 `buildCodexConfig`/`buildOpenCodeConfig` 硬编码 `yuan-platform` 脱敏违规 — 处理方式：**纳入开发（T04）**
  - [x] TD-003 `LaunchDialog` 假文件夹选择（仅提示手动输入）— 处理方式：**纳入开发（T08）**
- **无影响的技术债**：0（已确认不涉及本子系统）
- **结论**：可启动

## 变更回顾

> 变更验收完成后追加，规范见 docs/rules/iteration.md「五、变更回顾」。

### 数据统计

- 任务总数：13
- 完成数：0
- P0问题数：3
- 需求变更次数：0

### 做得好的

- <列举>

### 需要改进的

- <列举>

### 行动计划

- 变更回顾数据待归档后补充
