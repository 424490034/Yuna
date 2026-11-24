# 第九期六路并行探索报告

> 日期：2026-11-23
> 上游：`D:\code\oh-my-pi` @ `6f3c2844b5`，上一基线 `517aaf00c4`。
> 本仓：`D:\code\me\yuan-platform` @ `2b2381c11`。
> 范围：session/agent、provider/catalog/auth、VCS/commit/worktree/OVNFS、LSP/DAP/SSH/terminal、extensions/prompts/slash/plan、browser/computer/native。
> 状态：**只读探索，不改代码、不提交**。

---

## 1. 总结论

1. 第九期原有 P0（MCP host 接线、Skills 单管线、Workspace 单次索引）不变。
2. 新增 P0：**选择性提交整体文件在草稿期冻结**；**worker/native 升级路径**。
3. 新增 P1：`ask` split-radio 校验、LSP inotify 预算、DAP exit grace/attach、SSH 写语义、Browser hostError/install stamp、Provider strict schema/OpenRouter 空完成探测。
4. `19.1.0` npm 包不仅路径缺陷未修，其 tag `v19.1.0 = c61a4881a5` **不包含 6f3c 的浏览器/电脑修复**；升级到 19.1.0 也拿不到本轮重点修复。
5. `/tan`、`/wt`、OMP todo backend、auth-broker/sqlite salvage、prompt perturbation、TUI 能力判定为范围外，不做补丁式移植。

---

## 2. Session / Agent / Async

| 能力 | 上游 6f3c | 本仓 | 判定 | 优先级 |
|---|---|---|---|---|
| context overrun 预判 | `packages/agent/src/output-budget.ts` `countContextOverrun`；交接压缩前拒绝超窗 | `core/outputBudgetCore.ts` 只有输出预算拟合，无 floor 计数；`ideChatService.ts:4570` 交接前未预判 | 缺失 | P1 |
| aborted/claimed speculation | `speculative-execution.ts` `#isClaimable`/`untilAborted`；中止即 discard | `ide/chat/speculativeExecutionCore.ts` 无 claimed 互斥与 AbortSignal 守卫 | 落后 | P1 |
| provider errorId | `agent/src/agent.ts` 保留 errorId/errorStatus | `chatStreamAdapter.ts:548` 只保留 errorStatus | 部分落后 | P1 |
| 空停重试可观测 | `turn-recovery.ts` 结构化日志 | `emptyCompletionRetryCore.ts` 只有 wrapper warn | 落后（可观测） | P2 |
| handoff routed model pin | `prewalk.ts`/`model-controls.ts` 路由身份 | 无 routedModelsAreEqual/upstream pin；模型记录 provider/id | 范围外 | — |
| transcript/archive/approval/async notify | 本区间无变更 | 已有 transcript index、archive search、tool approval records、async notify | 已等价 | — |
| provider refusal 落盘 | 本区间无变更 | `providerRefusalHost.ts` 生产侧未接线 | 落后（接线） | P2 |
| TTSR discard | `ttsr-coordinator.ts` discard 模式 | 只有 warn/interrupt/replace | 范围外 | — |

**结论**：本范围无 P0；优先做 context overrun、speculation 守卫、errorId。

---

## 3. Provider / Catalog / Auth / AI

| 能力 | 上游 6f3c | 本仓 | 判定 | 优先级 |
|---|---|---|---|---|
| strict tool schema | `schema/normalize.ts` 对 bare object/$ref/allOf 节点级回退 | `nativeResponsesRequestBody.ts:344` 统一强制 `additionalProperties:false`，可能把自由对象闭成空对象 | 落后 | P1 |
| OpenRouter reasoning-only 空完成 | `openai-responses.ts` 查 `/generation`，native error 进入回退 | `nativeResponsesLanguageModel.ts`/SSE parser 无隐性失败探测 | 缺失 | P1 |
| 402 billing 文案/机器字段 | `error/rate-limit.ts` 补 credits/billing_error | `llmErrorClassifyCore.ts` 缺部分字段 | 部分落后 | P2 |
| thinking loop 结构化段 | JSON/表格段跳过，减少误报 | `thinkingLoopDetectorCore.ts` 无结构化段跳过 | 落后 | P2 |
| Copilot 可选模型过滤 | 过滤非 chat/policy disabled | `listModelsParse.ts` 未过滤 | 落后 | P2 |
| Gemini `function.thought_signature` | 支持 Portkey 形态签名回放 | 只有 `extra_content.google/vertex` | 缺失 | P2 |
| Llama 3 splitToolCalls | provider 消息拆分 | 无 splitToolCalls 轴 | 缺失 | P2 |
| auth sqlite salvage / auth-broker / perturbation / model scopes | 上游架构 | 本仓无对应子系统 | 范围外 | — |

**结论**：本范围无 P0；P1 只做 strict schema 与 OpenRouter 隐性失败探测，其余按真实模型回归吸收。

---

## 4. VCS / Commit / Worktree / OVNFS / CoW

| 能力 | 上游 6f3c | 本仓 | 判定 | 优先级 |
|---|---|---|---|---|
| 整体文件草稿期冻结 | `commit/selective/draft.ts` 保存 before/after blob；`apply.ts` 用冻结内容 | `selectiveDraft.ts:36` 的 whole 只存 `added`；`selectiveCommitPatchCore.ts:35` 提交时才 `git diff` | 落后 | **P0** |
| clean filter/EOL/LFS | `worktreeToGit` + 冻结后写入 | 无 clean filter 处理 | 落后 | P0 伴生 |
| gitlink/子模块可选提交 | draft 支持 gitlink whole 项 | `selectiveDraftCore.ts:78` 直接 skipped | 缺失 | P2 |
| keepChanges | `mutate.rs` 要求 target == source HEAD、保 staged | `gitBackendSupport.ts` 静默尝试、staged 状态被抹平 | 落后 | P2 |
| 子模块回灌/detach | `task/worktree.ts` copyGitObjects/detachSubmodules | `worktreeBaseline.ts` 排除 160000 | 缺失 | P2 |
| line journal/attribution | `commit/selective/journal.ts` | `changeJournalCore.ts` 已等价 | 已等价 | — |
| OVNFS checkout/task record | `ovnfs/*` | `ide/ovnfs/*` 已等价，in-process 为整树复制 | 已等价 | — |
| iso/CoW | `crates/iso` 区间无提交；Windows ProjFS/ReFS/rcopy | `cloneBackend.ts` 仅 FICLONE_FORCE + 递归降级 | 结构缺失 | P2/范围控制 |
| /wt post-checkout hook | `session-worktree.ts` hook + 重扫 | 无会话级 /wt，建树走 git 自身 hook | 范围外 | — |

**结论**：新增 P0 为整体文件冻结；CoW/真 checkout 不在本轮。

---

## 5. LSP / DAP / SSH / Terminal

| 能力 | 上游 6f3c | 本仓 | 判定 | 优先级 |
|---|---|---|---|---|
| LSP inotify 预算 | `InotifyBudget`、读 `/proc/sys/fs/inotify/max_user_watches`、ENOSPC 回收 | `lspWatchedFilesForwarder.ts` 只有 `MAX_TREE_DIRS` | 落后 | P1 |
| DAP exit grace | `dap/client.ts` 监听 stdout end/close，200ms grace | `dapHost.ts` 只有 data/child exit | 落后 | P1 |
| DAP attach 自动 adapter | pid 进程名/V8 inspector 探测 | 只看显式 adapter/attachDefaults.port | 落后 | P1 |
| ssh:// 写语义 | 常规文件原地写、新路径临时文件+rename、拒绝目录/symlink/FIFO | `client.put` 直写远端路径 | 落后 | P1 |
| writethrough formatted 标记 | `lsp/writethrough.ts` | 无 writethrough；magic/edit 无 formatted 标记 | 缺失 | P2，随 P9-09 |
| workspace/symbol | LSP 跨文件符号查询 | 只有 documentSymbol | 缺失 | P2 |
| 动态 workspaceFolders | 支持 worktree/checkout | 只回单根 | 落后 | P2 |
| nested root/completeness/symbol lookup | 已有 | 已有等价实现 | 已等价 | — |
| daemon LSP mux | 共享语言服务器 | 无 LSP daemon module | 范围外/多窗口时再做 | P2 |
| PTY | 上游 native PTY | 本仓 node-pty 终端面板 | 范围外 | — |

**结论**：本范围无 P0；P1 为 inotify、DAP 退出/附加、SSH 写。

---

## 6. Extensions / Prompts / Slash / Plan / Tool commands

| 能力 | 上游 6f3c | 本仓 | 判定 | 优先级 |
|---|---|---|---|---|
| `ask` split-radio | 同 fieldset 内每个 radio 各自 name 时拒绝，避免一次提交两个答案 | `askToolSchema.ts` 无 “One question = one name”；`ideChatService.ts:12328` 仅 named-controls 校验 | 落后 | **P1（建议升）** |
| tool command override | `servesToolCommandLine` 解决同名扩展替换 bash | 本仓无 OMP 同名扩展替换 bash 路径，原生命令宿主始终存在 | 已等价/范围外 | — |
| 纯工具命令复合行 | 支持 `; && || |` 组合 | `ideToolCommandShellCore.ts` 遇操作符直接拒识 | 落后（存量） | P2 |
| `read` 显示模式提示 | 按 hash/line-number 分支 | 描述来自 worker 18.20.2；随 P9-14 升级 | 范围外/低风险 | P2 |
| plan model transition | routedModelsAreEqual + 前态思考档位 | `planModelTransitionCore` 只比 modelId；前态思考档位未持久化 | 部分落后 | P2 |
| todo backend | `pi.registerTodoBackend()` | 本仓是 VS Code 式扩展宿主，无 OMP ExtensionRunner | 完全范围外 | — |
| `/tan` idle 文案 | tanFork 专用提示 | 无 `/tan` | 范围外 | — |
| `/wt` hook | 会话级 worktree hook | 无 `/wt` | 范围外 | — |
| tool command catalog/hooks/internal-urls | 区间无变更 | 已有 | 已等价 | — |

**结论**：唯一建议纳入的是 ask split-radio；不要为对齐而引入 OMP extension runtime。

---

## 7. Browser / Computer / Native

| 能力 | 上游 6f3c | 本仓 | 判定 | 优先级 |
|---|---|---|---|---|
| native host 拒绝原因 | `RelayStatus.hostError` + 面板展示 | `resources/browser-relay/extension/worker/relay.js` 只 failAll，无状态字段 | 缺失 | P1 |
| install stamp | VERSION+build 驱动重写/重载 | v2 写入 install.json，但升级只比版本号 | 落后 | P1 |
| native-host-manifest 路径 | 上游 main 已修复；npm 19.1.0 仍坏 | 本仓 v2 自包含，不受影响 | 已等价/升级门槛 | P0 升级 |
| relay server 19.x 选项 | `chatOnly`/`installRegistryFile`，无 extensionDir | `browserRelayServer.ts` 仍传 extensionDir | 升级阻塞 | P0 升级 |
| embedded zstd | npm/binary 内嵌懒加载 | 本仓直接打包 `resources/browser-relay`，不内嵌 | 范围外 | — |
| scroll 参数校验 | 拒绝无 delta 的 scroll 对象 | 当前仅数字 delta，对象形态未启用 | 落后但当前不触发 | P2 |
| Windows UIA 无激活点击 | Win32/WinForms 按钮 + fence | native 18.20.2 | 缺失 | P1（若交付 Windows CU） |
| Linux AT-SPI slider/selected | 新 AX 读取 | native 18.20.2；TS Linux 后端无生产引用 | 缺失 | P1/P2 |
| macOS 后台输入/归还 key window | 新 input/skylight | native 18.20.2 | 缺失 | P1（若交付 macOS） |
| Wayland picker/X11 keymap/iPhone Mirroring | 多项修复 | native 18.20.2 | 缺失 | P2 |
| native addon ABI | loader/embedded addon 版本配对 | worker 与平台 leaf 必须同版本 | 升级门槛 | P0 |
| download-extension / TS CU 后端 | 与 relay/native 不同 | `resources/download-extension` 是下载扩展；`ide/computer/**` TS 无生产引用 | 范围外/技术债 | — |

**结论**：浏览器/电脑的 P0 是 worker/native 升级路径；独立可做的是 hostError 与 install stamp。

---

## 8. 待确认

1. 是否接受“先源码构建/等 19.1.1+”，而不是升级到 npm 19.1.0。
2. 是否把 `ask` split-radio 升为 P1 并进入本轮。
3. Windows/Linux/macOS 电脑控制是否都在第九期交付范围。
4. 是否需要会话级 `/wt`；不做则 worktree hook 全部范围外。
5. 是否引入 OMP extension runtime；不做则 todo backend/tan 不进入第九期。
