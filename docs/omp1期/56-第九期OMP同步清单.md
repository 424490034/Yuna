# 56 - 第九期 OMP 同步清单（上游 6f3c2844b5）

> 前置：[43-第八期升级差异清单](./43-第八期升级差异清单.md) ~ [55-第八期P4质量收口八路并行计划](./55-第八期P4质量收口八路并行计划.md)。
> 上游源码：`D:\code\oh-my-pi`，本次由 `517aaf00c4` 快进到 `6f3c2844b5`。
> 生产 worker：`@oh-my-pi/pi-coding-agent` 18.20.2（`build/ide/package.json`、`build/ide-tool-poc/package.json`）。
> 状态：**第九期探索与登记中；本文件只记录缺口、顺序与验收口径，不表示已实现**。

---

## 1. 本轮拉取结论

| 项 | 结论 |
|---|---|
| 上游源码 | `517aaf00c4` → `6f3c2844b5` 快进成功，423 文件变更，`+21768 / -3951` |
| npm 最新版本 | `19.1.0`（2026-11-21 发布）；tag `v19.1.0 = c61a4881a5` |
| npm 发布包阻塞 | `19.1.0` 的 `native-host-manifest.ts` 仍引用 `../../../../../browser-relay/extension/messages`；上游 main 已改为 `./protocol`，但 npm 包未重发；且 `v19.1.0..6f3c` 的浏览器/电脑修复不在包内 |
| 当前生产 worker | 继续固定 `18.20.2`；不直接升级 npm `19.1.0` |
| Skills/Workspace | `517aaf..6f3c` 这两块源码本身没有新增 diff；差距来自当前 IDE 内核尚未接入 19.x capability/provider 体系 |
| MCP | 有明确 6f3c 新修复需要回灌，尤其是 era fallback 与 session extension roots |

> 结论：源码已拉取到最新，但生产依赖仍不能升级；第九期重点不是“复制 6f3c”，而是把 19.x 能力面与当前 IDE 内核的接线补齐。

---

## 2. P0 任务

### P9-01 MCP host 单栈接线

| 项 | 内容 |
|---|---|
| 现状 | `src/main/utils/aiRuntime/mcp/host/*` 已存在，但 IDE 会话仍走 `McpClientRuntime` + `McpToolAdapter`；host 主要被 daemon module 与测试使用 |
| 缺口 | 共享 store、lease、crash guard、modern/legacy host、跨会话复用没有进入主聊天链路 |
| 目标 | 明确唯一 MCP 数据面：要么主会话统一接 host，要么保留旧 client 并明确 host 仅服务 daemon；不能长期双栈并行 |
| 验收 | 至少一条真实 stdio MCP 与一条真实 remote MCP 经主会话完成 discover/list/call；两会话共享同一 modern 上游；daemon 不可用时按设计回退 |
| 关键文件 | `mcp/McpClientRuntime.ts`、`mcp/McpToolAdapter.ts`、`mcp/host/daemonModule.ts`、`ide/services/daemon/unified/modules.ts` |

### P9-02 回灌 6f3c MCP host 修复

| 上游提交 | 修复 | 本仓缺口 |
|---|---|---|
| `ac3b31acb8` | modern server 拒绝 2026-07-28 时回退 handshake era | `host/peers.ts` 只有 `isModernError`，未按 `UnsupportedProtocolVersion.supported` 判断 legacy；`host/link.ts` 无 era recovery；`host/endpoint.ts` 未按 era 清理错误判定 |
| `ac3b31acb8` | store schema v2、并发迁移保护、按 era 清理 | `host/store.ts` 仍为 schema v1、`clearEra(key)` 无 era 参数 |
| `1ecca3d474` | MCP 重发现保留 session extension roots | 当前 loader/重发现链没有透传 `extensionRoots` |

**验收**：构造“先答 modern、再拒绝 2026-07-28、列出 legacy 版本”的真实/夹具服务器；一次请求失败后下一请求命中 legacy unit；store 迁移可重复执行且不丢缓存；插件 session 重发现后 server 集合不丢。

### P9-03 MCP 配置发现扩展

| 项 | 内容 |
|---|---|
| 现状 | `mcp/workspaceDiscoveryCore.ts` 只扫项目级 `.mcp.json`、`.vscode/mcp.json`、`.claude/mcp.json`、`.cursor/mcp.json`、`.opencode/mcp.json` |
| 缺口 | 用户级 MCP 配置、Codex `config.toml`、Claude `.claude.json`、OpenCode v2 `opencode.json[c]` 的 `mcp.servers`、`command: string[]`、`mcp.json` 无点前缀回退 |
| 目标 | 统一 provider 式发现：项目/用户/插件/内置来源、优先级、等价去重、禁用名单、未信任 stdio 待确认 |
| 验收 | 每类来源至少一个夹具；同名/等价冲突留痕；`enabled:false` 与 `disabledServers` 不占位；未信任 stdio 不自动挂载 |
| 关键文件 | `mcp/workspaceDiscoveryCore.ts`、`mcp/mcpSourceDiscovery.ts`、`mcp/mcpSourcePolicy.ts`、`mcp/McpService.ts` |

### P9-04 Skills 单管线与来源扩展

| 项 | 内容 |
|---|---|
| 现状 | `prompt/skills.ts` 有完整碰撞/命名空间/managed 语义，但 IDE 回合实际走 `ideChatService.loadWorkspaceDiskSkills`；两套链路未统一 |
| 现状来源 | 项目/用户 `.yuna/skills`、`.claude/.cursor/.opencode` 兼容目录、插件运行态、继承技能、已安装技能 |
| 缺口 | 祖先目录 walk-up；`.agents`、`.codex`、`.github`、Claude marketplace plugins、skillshare、custom directories；`extensionRoots`；统一 provider 开关与缓存 |
| 目标 | 一套 capability 快照产出技能、来源、警告、冲突与重发现宿主；回合装配只消费快照 |
| 验收 | 同名跨来源、自定义目录覆盖、禁用来源不占键、祖先技能、插件升级重指、`skill://` 子资源 containment 全部覆盖 |
| 关键文件 | `prompt/skills.ts`、`ide/chat/ideChatService.ts`、`ide/ecosystem/ecosystemScanSources.ts`、`ide/chat/skillProviderAssemblyCore.ts` |

### P9-05 Workspace 单次索引与上下文加载

| 项 | 内容 |
|---|---|
| 现状 | `loadWorkspaceRules` 只加载根目录上下文文件和根级规则目录；嵌套 `AGENTS.md/CLAUDE.md/GEMINI.md` 只生成目录索引；`workspaceContextCore` 与 `workspaceFileIndexService` 各自遍历 |
| 缺口 | 祖先 `AGENTS.md/RULES.md` walk-up；用户级上下文；`contextFiles.extra` additive；多根工作区能力发现；树摘要/嵌套上下文/技能根共用一次遍历 |
| 目标 | 以工作区索引为单一遍历来源，派生文件清单、树摘要、嵌套上下文文件、技能/规则候选；上下文按 depth 去重并保留 additive |
| 验收 | 多层 monorepo 的祖先与当前目录上下文顺序正确；自定义上下文不被同名 scope 遮蔽；重启后索引复用；大仓遍历次数与耗时下降 |
| 关键文件 | `ide/chat/workspaceContextCore.ts`、`ide/chat/workspaceFileIndexService.ts`、`ide/chat/agentMessagePrepCore.ts`、`prompt/contextFiles.ts` |

### P9-13 VCS 整体文件草稿期冻结（六路探索新增）

| 项 | 内容 |
|---|---|
| 上游 | `commit/selective/draft.ts`、`apply.ts`、`crates/vcs/src/git/{mutate,diff}.rs`；提交 `f91a840071`、`5f273d8a49`、`c57342dbe1` |
| 现状 | `selectiveDraft.ts` 的 whole 只存 `added`；`selectiveCommitPatchCore.ts` 在提交时才 `git diff`，草稿审阅后继续改文件会提交未审阅内容 |
| 目标 | 草稿期冻结整体文件 before/after blob（含 clean filter/EOL/LFS），提交只用冻结内容；被更新提交改写时拒绝 |
| 验收 | 二进制、非 UTF-8、>4MB、clean-filtered、added whole file、草稿后继续改文件、更新提交冲突七类夹具 |
| 关键文件 | `ide/chat/commit/selectiveDraft.ts`、`selectiveDraftFileCore.ts`、`selectiveCommitPatchCore.ts`、新增 `selectiveBlobCore.ts` |

### P9-14 worker/native 升级路径（六路探索新增）

| 项 | 内容 |
|---|---|
| 事实 | 当前 worker 与 `pi-natives` 均固定 18.20.2；npm `19.1.0` 路径缺陷未修，且不含 6f3c 浏览器/电脑修复 |
| 目标 | 推荐短期 C（继续 18.20.2 只同步 TS）+ 排期 B（6f3c 源码构建，统一 19.1.1，Bun ≥1.4.5）；A（等 19.1.1+ 重发）作为触发式替代。升级时同步 worker、平台 native leaf、`engine-version.json`、relay server 19.x `installRegistryFile`（禁用 `chatOnly`，否则 `/ext` 失效） |
| 验收 | `verify:worker-staging` 的 import/handshake/ping/native-call 通过；真实浏览器 relay `/ext` 与电脑控制冒烟通过；core/leaf 版本错配明确失败；安装包覆盖升级/回滚可用 |
| 关键文件 | `build/ide/package.json`、`build/ide-tool-poc/package.json`、`scripts/bundle-ide-tool.mjs`、`scripts/verify-worker-staging.ts`、`src/main/utils/ai/tools/ide/worker/browserRelayServer.ts`、`resources/binaries/<platform>/bun.exe` |

---

## 3. P1 运行优化与能力补齐

| 编号 | 项目 | 当前 | 目标 |
|---|---|---|---|
| P9-06 | 技能与 MCP 描述压缩 | `installedSkillsBridge` 将技能描述硬截断到 200 字符；MCP 工具 description 全量进入稳定前缀 | 引入 RoutingHintCatalog 等价物：preview 100 / 压缩 ≤160 / 落盘缓存 / 延迟压缩 / 单飞；MCP schema 不压缩 |
| P9-07 | 回合扫描缓存 | 技能、规则、已安装技能、命令、子代理每回合全量扫描/读取 | 统一 capability 快照 + 文件监听/签名失效；写后后台预热 |
| P9-08 | tool command 复合行（已降级） | 本仓无 OMP 同名扩展替换 bash 路径，原生命令宿主已等价；仅 `; && \|\| \|` 复合行仍是存量差异 | 不作为 P1 移植；复合行按 P2 记录 |
| P9-09 | magic edit | 仍是一次补全 + 行操作编译；直接 atomicWrite | 同步 12 轮 draft tool loop（read/search/replace/DONE/CANNOT）、重复 replace 拒绝、多语言语法诊断、提交走 edit 引擎 + LSP writethrough |
| P9-10 | LSP watcher 预算 | `MAX_TREE_DIRS` 仅有本地上限 | 引入进程级 inotify 预算与 ENOSPC 回收 |
| P9-11 | Agent 运行时 | 已有 speculative/prewalk/output budget | 补 context overrun 预判、claimed/aborted speculation 守卫、errorId；handoff 路由 pin 另议 |
| P9-12 | Session 运行边界 | 已有 index/archive/approval/async notify | 补空停结构化日志、provider refusal 落盘接线、失败轮 requestId |
| P9-15 | `ask` split-radio 校验 | 仅 named-controls 校验，可能一次提交两个答案 | 同 fieldset 内不同 radio name 直接拒绝，不进入用户等待 |
| P9-16 | LSP/DAP/SSH 运行边界 | DAP 无 exit grace/自动 attach；SSH 直写远端路径 | DAP stdout end/close grace、pid/V8 探测、SSH 原子写与目录/symlink/FIFO 拒绝 |
| P9-17 | Browser hostError / install stamp | relay 只 failAll，无拒绝原因；升级只比版本号 | 面板/状态显示浏览器拒绝原因；VERSION+build 驱动重写/重载 |
| P9-18 | Provider strict schema / OpenRouter 空完成 | 自由对象可能被闭成空对象；reasoning-only 空完成不探测 | 节点级回退非 strict；OpenRouter `/generation` 探针进入回退 |
| P9-19 | Wait/Async 生命周期 | wait 与 run_command/TaskCreate 同批并行；顶层 300s 等于缓存 TTL；dispose 不等待 owner settle | wait/wait_agent 互斥、顶层 ≤ TTL-60s、owner 级 settle 屏障与有界 dispose |
| P9-20 | Extension runtime 决策 | 已有 VS Code 宿主 + 声明式插件；OMP JS 宿主未引入 | **决策：不引入 OMP JS 宿主**；只补 session/tool_result 观测、插件工具审批/loading；provider 清单 P2 |

---

## 4. P2 续探项

- **工具提示细节**：`wait` 的 tan fork idle 文案、`read` 在 line-number/hashline 模式下的 `:raw` 说明；`ask` split-radio 已升 P1。
- **Browser Relay**：embedded extension 懒加载/zstd 解码、scroll 参数校验；hostError 与 install stamp 已升 P1。
- **Provider/Catalog/AI**：402 计费错误回退、thinking loop、Copilot 模型过滤、Gemini 签名、Llama 3 splitToolCalls；strict schema 与 OpenRouter 空完成探测已升 P1。
- **Native Desktop**：Windows/iOS Mirroring、Linux AX/slider、X11 remap；仅在继续使用原生电脑控制时评估。
- **TUI/CLI/todo backend**：不作为 IDE 交付范围，除非后续明确要同步 OMP JS 扩展宿主。

---

## 5. 需要 Sir 确认的决策

1. **MCP 数据面**：主会话统一接 host，还是保留 `McpClientRuntime` 并把 host 限定在 daemon？
2. **多根工作区**：参考根是否参与技能/规则/MCP 发现，还是仅作为只读引用根？
3. **worker 升级路径**：短期 C（18.20.2 + TS 同步）并排期 B（源码构建 6f3c），A（等 19.1.1+）触发式替代；是否按此执行？
4. **第九期范围**：只做 P0，还是 P0 + P1 运行优化一起排期？
5. **VCS 整体文件冻结**：是否作为第九期 P0 与 MCP/Skills/Workspace 同批交付？
6. **ask split-radio**：是否从 P2 升为 P1 并进入本轮？
7. **MCP host 切换**：是否采用 `legacy|host|auto` 门面 + 单 server 回退；远程 OAuth 暂留 legacy？
8. **Wait/并发默认值**：wait 顶层窗口是否改为 ≤ 缓存 TTL-60s；子代理/Provider 并发默认值是否维持 4？
9. **Extension runtime**：确认第九期不引入 OMP JS 宿主，只扩展现有钩子/插件审批？

---

## 6. 探索进度与剩余队列

已探索：session/agent、provider/catalog/auth、VCS/commit/worktree/OVNFS、LSP/DAP/SSH/terminal、extensions/prompts/slash/plan、browser/computer/native；第二轮已深挖 MCP、extension runtime、prompt/context、subagent/wait、工具面、worker/native；第三轮八路已深挖 OMP MCP/Skills 真实链路、18 客户端配置矩阵、registry、自主安装安全、Skills 生态、插件贡献、架构切片；第四轮八路已深挖 MCP 2026-07-28 协议、host 回灌、OAuth 安全、配置夹具、Registry 实测、Skills 安装安全、Agent Plugins 1.0；第五轮八路已深挖启动/每轮/工作区/LSP/IPC/会话/渲染/资源性能；第六轮八路已深挖搜索/Git/编辑器/插件/浏览器/Provider/知识/后台任务性能；第七轮八路已深挖工具/编辑AST/Shell构建/Web/媒体/设置/下载更新/DB性能；最终轮十路已深挖多窗口/输入IME/主题i18n/事件/远程/导出ACP/Forge/缓存/并发/文件系统性能。功能模块扫描到此停止。

剩余队列：

- **MCP 真实环境**：OAuth issuer/DCR/PKCE/refresh、daemon 无 Electron safeStorage、真实 Streamable HTTP + SSE、双进程 store 迁移、2026-07-28 `server/discover`/MRTR/`subscriptions/listen` 实机。
- **MCP 客户端原文**：Cursor 官方字段、Windsurf 旧 schema、Codex 官方 MCP/Skills 正文、JetBrains env/headers/OAuth、LM Studio 本地 command。
- **Registry 合规**：Official Registry 是否正式解冻、MCPB PKCS#7 CA 信任链、Glama 署名/反链商用授权。
- **provider 真实凭据验证**：Kiro/Devin/Modal/Bifrost、Copilot 可选模型、OpenRouter 空完成、Bedrock 规则。
- **CoW 真机验证**：ReFS/Dev Drive 块克隆、ProjFS 可选功能、Windows ARM64 仿真拒绝。
- **LSP/DAP/SSH 真实环境矩阵**：tsserver/clangd、js-debug/debugpy/gdb、真实 OpenSSH 写语义。
- **worker 源码构建**：Linux/macOS baseline leaf、Bun 1.4.5、relay registry、本地 tarball verify。
- **性能基线**：longtask/compaction 已有 84.43%/73.58% 命中基线；继续测技能/MCP 描述压缩后的 token 与命中率。
- **交付顺序**：P0 五项拆 worktree 与合并门禁；P1 按 Session/Provider/VCS/LSP/Browser 分批。

---

## 7. 六路并行探索结果

> 详细证据见 [omp-phase9-six-track-exploration.md](./evidence/omp-phase9-six-track-exploration.md)。

| 探索线 | 结论 | 新增/调整 |
|---|---|---|
| Session / Agent / Async | 无 P0；index/archive/approval/async notify 已等价；缺口集中在 context overrun、speculation 竞态、errorId | P9-11、P9-12 |
| Provider / Catalog / Auth | 无 P0；auth-broker/sqlite salvage/perturbation/model scopes 范围外；strict schema 与 OpenRouter 空完成探测有实际影响 | P9-18 |
| VCS / Commit / Worktree / OVNFS | 六路探索发现 P0：整体文件在草稿期未冻结，提交可能混入未审阅内容；CoW/真 checkout 不在本轮 | **P9-13 新增 P0** |
| LSP / DAP / SSH / Terminal | 无 P0；inotify 预算、DAP exit grace/自动 attach、SSH 写语义落后；nested root/completeness/symbol lookup 已等价 | P9-10、P9-16 |
| Extensions / Prompts / Plan / Tool commands | `ask` split-radio 应升 P1；tool command override 本仓已等价，仅复合行是 P2 存量差异；todo/tan/wt 范围外 | P9-15；P9-08 降级 |
| Browser / Computer / Native | 浏览器/电脑 P0 是 worker/native 升级路径；可独立做 hostError 与 install stamp；native desktop 修复必须升级 addon | **P9-14 新增 P0**、P9-17 |

**修订结论**：第九期 P0 变为 MCP host 接线、Skills 单管线、Workspace 单次索引、VCS 整体文件冻结、worker/native 升级路径五项。其余按 P1/P2 回归吸收，不为对齐引入 OMP TUI/extension runtime。

---

## 8. 验收命令与边界

- 相关改动：Jest 专项、`pnpm run typecheck`、`pnpm run lint`、`pnpm run rules:check`、`git diff --check`。
- 涉及界面/设置：明暗双主题实机核对，无空白、重复标题、字段或消息。
- 外部能力无法实测：标记 `skipped` 并写明原因、影响与后续验证步骤；不得用 mock 冒充完成。
- 本文件不修改 `build/ide`、`build/ide-tool-poc` 或 npm 锁文件；worker 升级必须先完成 P9-14 复评。

---

## 9. 第二轮六路深挖结果

> 详细证据见 [omp-phase9-second-six-track-exploration.md](./evidence/omp-phase9-second-six-track-exploration.md)。

| 深挖线 | 关键结论 | 修订 |
|---|---|---|
| MCP 深度 | host 已存在但主会话未接；`detectMcpDaemon()` 恒空；era key 用了带凭据 identity；host 无 OAuth；`mcpSourceDiscovery` 是死代码；插件 MCP 未补 cwd | P9-01/02/03 补门面、public identity、OAuth 边界、配置源 |
| Extension runtime | 不引入 OMP JS 宿主；本仓已有 VS Code 宿主 + 声明式插件；todo/tan/wt/registerProvider JS 入口范围外 | P9-20 |
| Prompt/Context | `countContextOverrun` 缺失；技能描述硬截断、MCP 描述全量进前缀；usageAnchor 未生效；memo 失效未接线 | P9-06、P9-11 扩容 |
| Subagent/Wait | wait 与同批任务并行可能重复投递；300s 顶层等于缓存 TTL；owner settle/dispose 不等待 | **P9-19 新增 P1** |
| 工具面 | magic 仍是一次补全，缺 draft loop/多语言诊断/writethrough；ask split-radio P1；复合命令 P2 | P9-09、P9-15 扩容 |
| Worker/Native | 19.1.0 包坏且 tag 早于修复；推荐 C 短期 + B 源码构建排期；Bun 需 ≥1.4.5；relay 需 registry 迁移 | P9-14 明确三路径 |

**第二轮结论**：P0 仍为五项；新增 P1 为 Wait/Async 生命周期，P9-06/P9-09/P9-14 范围扩大；Extension runtime 决策为“不引入”。

---

## 10. 专项：Skills / MCP 载入与自主发现安装

| 文档 | 说明 |
|---|---|
| [57-第九期Skills与MCP载入与自主发现安装设计](./57-第九期Skills与MCP载入与自主发现安装设计.md) | OMP Skills/MCP 载入模型、市面 MCP 配置兼容矩阵、registry/安装生态、统一 Package/信任/锁/审计、自主发现安装分期；已并入第三轮八路修正 |
| [omp-phase9-skills-mcp-market-scan.md](./evidence/omp-phase9-skills-mcp-market-scan.md) | 官方资料与证据：客户端配置矩阵、registry API、Skills 生态、官方 URL |
| [omp-phase9-third-eight-track-exploration.md](./evidence/omp-phase9-third-eight-track-exploration.md) | 第三轮八路深挖：OMP MCP/Skills 真实链路、18 客户端配置矩阵、registry 修正、自主安装状态机、Skills 生态、插件贡献、架构切片 |
| [omp-phase9-fourth-eight-track-exploration.md](./evidence/omp-phase9-fourth-eight-track-exploration.md) | 第四轮八路深挖：MCP 2026-07-28 协议、host 回灌、OAuth 安全、配置夹具、Registry 实测、Skills 安装安全、Agent Plugins 1.0 |

> 专项结论：MCP 通过“来源 adapter + canonical 模型 + 显式优先级/冲突/信任”兼容主流格式；自主发现自动、安装确认、脚本默认不执行、健康检查失败回滚。Skills 走单管线 + strict/lenient frontmatter + 锁/摘要/回滚。
>
> 第三轮修正：Official Registry 仍只有 v0.1 且活跃、搜索不强制 `version=latest`；MCPB 可选 PKCS#7；Smithery API 已停；Docker 非仅 WSL2；skills.sh/ClawHub 均有 API 但认证不同；OMP MCP 有 `cwd`/`!command`，本仓缺；OMP Skills 安装仅 registry，Git/zip 属插件市场。
>
> 第四轮修正：MCP 最新正式版 2026-07-28 无 initialize、`server/discover` 必实现；OAuth 发现 fail-open（safeStorage 不可用明文、clientInfo 可能含明文 secret、state 可跳过、key 仅 URL）为 P0；Official Registry 匿名 limit≤100；skills.sh/Glama 匿名 401；Agent Plugins 1.0 核心无 `contributes`，只可放 `extensions`。

---

## 11. 专项：IDE 运行效率与时效

| 文档 | 说明 |
|---|---|
| [58-第九期IDE运行效率与时效优化清单](./58-第九期IDE运行效率与时效优化清单.md) | 启动/每轮/工作区/LSP/IPC/会话/渲染/资源八条链路；P0/P1/P2、实施波次、验收预算 |
| [omp-phase9-fifth-eight-track-performance.md](./evidence/omp-phase9-fifth-eight-track-performance.md) | 第五轮八路性能证据：file:line 热点、重复全量工作、缓存/失效、基准方法 |
| [omp-phase9-sixth-eight-track-performance.md](./evidence/omp-phase9-sixth-eight-track-performance.md) | 第六轮八路性能证据：搜索/Git/编辑器/插件/浏览器/Provider/知识/后台任务 |
| [omp-phase9-seventh-eight-track-performance.md](./evidence/omp-phase9-seventh-eight-track-performance.md) | 第七轮八路性能证据：工具/编辑AST/Shell构建/Web/媒体/设置/下载更新/DB |
| [omp-phase9-eighth-ten-track-performance.md](./evidence/omp-phase9-eighth-ten-track-performance.md) | 最终轮十路性能证据：多窗口/输入IME/主题i18n/事件/远程/导出ACP/Forge/缓存/并发/文件系统 |
| [59-第九期并行开发工作区准备](./59-第九期并行开发工作区准备.md) | 并行开发准备：10 个低冲突任务、11 个 worktree、文件所有权、合并顺序与门禁；不表示已启动 |

> 性能结论：最大单点是整仓快照同步写、JSONL O(N²)、工作区多套遍历与流式全列表重建；先做 Wave 0 基线，再做低风险快赢，最后做增量持久化/单源索引/前缀复用/面板隔离等结构改造。
>
> 已有实测锚点：assemble 约 820-896ms、tokenize prefix 约 132ms、persist 约 189ms、provider TTFT 约 13.2s；其余目标值待基线校准，不得用估算回填。
>
> 最终轮补充：多窗口重复水合/设置广播、IME 门缺失、826KB 双语与 983KB CSS、事件无 topic 路由、远程搜索/远程 LSP 缺口、导出多份内存、Forge 每次现拉、缓存 300MiB+ 叠加、并发无全局预算、文件系统四套原子写。功能模块扫描到此停止。
