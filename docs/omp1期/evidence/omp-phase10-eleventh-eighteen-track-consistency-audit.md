# 第十期第十一轮十八路对比：上下文裁剪与材料注入逻辑一致性核查

> 本仓：`D:\code\me\yuan-platform` @ `319ab17aa`（worker 18.20.2）。
> 上游：`D:\code\oh-my-pi` @ `0ba99d7b35`（19.2.1）。
> 时间：2026-11-26。
> 方式：18 路只读并行（T1-T10 裁剪维度 + M1-M8 材料维度）。
> 用途：核查"上下文裁剪 + 工具/技能/MCP/材料注入"两侧逻辑一致性，产出对齐清单。

---

## 0. 十八路结论总览

| 路 | 维度 | 一致度 | 核心结论 |
|---|---|---|---|
| T1 | 会话压缩核心链 | **部分** | 六项第七轮差异全部仍成立；新发现：手动 handoff 门控过粗、非视觉模型投机提前终止、keep-tail 无 recovery band 收缩 |
| T2 | 工具结果截断 | **多处错位** | read 2000行/50000**字符**/无512列（vs 3000行/50KB/512）；grep 20K字符且劈行、无列裁剪、分页文案恒为1；glob 100 vs 200；bash 无 movedCwd/errexit/timedOut；**details 代理层几乎全丢** |
| T3 | 系统提示与上下文文件 | **核心一致** | contextFiles 去重/六桶/preview 100-160 逐字等价；缺口：installedSkillsBridge 200 硬截断残留（P9-06 未闭环）、hint 缺首渲染冻结、MCP 命名空间描述无压缩 |
| T4 | 子代理与预算 | **部分** | output budget 常数同源；**缺每消息 framing 16 token 计费**、**子代理 soft request budget 全缺**（三级护栏+midTurn 压缩）、context overrun 预判仍缺 |
| T5 | token 计数与截断 | **口径分叉** | 三模式同构；本仓用 JS 库非 natives（精度低）；**无 token 级截断**（按 chars/4）；图片固定 256 token（上游按尺寸）；渲染层 chars/4 vs 主进程 CJK 加权分叉 4 倍 |
| T6 | 落盘/归档/历史 | **基本一致** | 归档结构与校验一致；缺口：打包无 claimSession 租约、落盘裁剪门控缺省关闭（上游默认开）；**第九期 O(N²) 实际指 AppMainWorkspace 非 JSONL**（已不适用） |
| T7 | 流式渲染裁剪 | **部分** | 视图窗口/尾部隔离已对齐；**缺块级帧缓存与 stable 行**（P10-08 确证）、错误气泡无 8 行折叠上限、live blocks 每帧全量 segments 重建 |
| T8 | 错误/诊断/日志截断 | **多处差异** | 错误兜底 200 字符（上游 1000）；**LSP 诊断缺 50 条硬上限与跨轮 ledger 增量去重**；命令输出 inline 10 万字符（上游 50KB）；stderr 8KB vs 4KB |
| T9 | eval/任务输出 | **部分** | 通用 50KiB 已一致；**eval 窗口 32KiB/200行 vs 50KiB/3000行**、无 16 views；**后台投递正文完全未裁剪**（最大膨胀风险）；task 卡片缺 No results 守卫与 shortenEmbeddedPaths |
| T10 | 网关请求层 | **数值一致/结构分叉** | 常量层高度一致；**gateway trim 结构破坏**（保留区可始于 assistant/tool→Anthropic 400）、**trim 仍可超窗**（无单条硬顶/overrun 兜底）、gateway 路径无图片钳制、摘要单窗口 2000 无重试 |
| M1 | 工具注册与描述 | **部分** | 无统一注册表（每轮动态组装）；**缺 renderToolInventory（工具清单进 system 前缀）**、**缺 findHintVisible 式描述冻结**（grep 硬编码 "use find first" 在 find 关闭时误导）；MCP 碰撞检测为本仓增强 |
| M2 | 技能材料全链 | **高度一致** | 漏斗/碰撞/命名空间/词法/skill:// containment 逐字等价；缺口：pluginRoot 注入与 `${CLAUDE_PLUGIN_ROOT}` 替换、offline 约束、withFileLockSync、来源缺 codex/.github/祖先 walk-up、opencode 目录位置不同 |
| M3 | MCP 材料全链 | **架构性不一致** | **host/ 是孤儿栈未接线**（会话仍走 SDK Client，无 2026-07-28 每请求 _meta）；era key 带凭据（token 刷新即全失效）；**MRTR 未支持**；工具命名规约不同（双下划线 camelCase vs 单下划线小写）；mcpSourceDiscovery 确认死代码 |
| M4 | 规则与提示材料 | **核心一致/源缺失** | 六桶/@import 基本一致；**缺祖先 AGENTS.md walk-up、缺用户级上下文、缺 worktree extra 二次读、缺 extensionRoots overlay**；**上下文文件管道已建未接源**（ideChatService.ts:6651 未传 contextFiles）；@import 环路语义不同 |
| M5 | 图像附件材料 | **多处缺失** | 预算钳制语义同构；**7 项第七轮建议全部未落地**（sidecar 描述/内容寻址/decode 探针/JPEG EOI/压缩保持/WebP 转码/video contact-sheet）；入口 8MB vs 20MB、预处理 2048/4MB vs 1568/500KB |
| M6 | 子代理材料与命令 | **部分/危险差异** | **`tools: []` 语义相反**（本仓=不限制，上游=空允许清单）；旧 SubagentRegistry 与新 settings 域并存导致描述清单与实际池不符；**catalog 无 notice 通道**（增删破坏前缀）；命令 14 条 vs 上游 80+，无 ACP 单源收敛 |
| M7 | 记忆与 goals | **含同款 bug** | **goals 预算"洗白"死循环本仓存在**（resumeGoal 无条件 active，上游 f00126007d 已修）；缺 onBudgetMutated、缺 incomplete-todo 轮末提醒、续跑无无进展抑制 |
| M8 | 材料安全与脱敏 | **部分增强/部分缺失** | 本仓正则 19 种（上游 12）为增强；缺 secrets.yml 自定义条目体系、**审批卡参数未过 sanitize**、MCP 错误 data 无结构化递归脱敏、prompt 未声明占位符语义、导出匿名器缺 fallback cause |

---

## 1. 一致（无需改动，确认对齐）

- **压缩数值常量**：空结果占位 40k/20k/8k/90min、shake 16k/4k、保留尾部 20k（T10）
- **grep 核心参数**：窗口 20/10/50、总 cap 2000、文件 4MiB、超时 30s（T2）
- **图像预算**：provider 条数/字节表、优先级、地板 5（T4/T10）
- **contextFiles 去重语义**：scope 键/user/`project:depth`/additive 不占槽/段落包含去重（T3/M4）
- **规则六桶漏斗**（M4）、**技能漏斗与碰撞裁决**（M2）、**skill:// containment**（M2）、**/skill: 词法**（M2）
- **output budget 常数**（MIN 1024/HEADWAY 64/1-10 上浮）（T4）
- **snapcompact 五符号 / LSP 8 键 / 设置面**（第十期前序已确认零缺口）
- **归档结构/读取校验**（T6）

---

## 2. 必须修（P0：会造成报错、权限放宽、上下文爆炸）

| # | 问题 | 位置 | 依据 |
|---|---|---|---|
| P1 | **`tools: []` 语义相反**（本仓不限制 vs 上游空允许清单）——跨栈迁移放宽权限 | `subagentProfileCore.ts:38` vs 上游 `helpers.ts:342-352` | M6 |
| P2 | **gateway trim 结构破坏**：保留区可始于 assistant/tool → Anthropic 类 400 | `gateway/systemContextCompression.ts:111`、`messageRules.ts:202` | T10 |
| P3 | **gateway trim 仍可超窗**：不足 6 条强制保留、无单条硬顶、无 overrun 兜底 | `core/contextCompressor.ts:151-186` | T10 |
| P4 | **后台投递正文完全未裁剪**（大结果整段灌上下文） | `chat/asyncResultMessage.ts:156-162` vs 上游 `async-job-delivery.ts:28-34`（12k内联/4k预览/1k尾+artifact指针） | T9 |
| P5 | **details 在代理层几乎全丢**（read truncation/grep nextSkip/binaryMatches/bash timedOut 不入上下文） | `ai/tools/ide/proxy/ideToolProxies.ts:60-77` | T2（第七轮已登记 P0） |
| P6 | **goals 预算"洗白"死循环**（resume 无条件 active） | `ide/goals/goalModeRuntime.ts:352` vs 上游 `goals/runtime.ts:438` | M7 |
| P7 | **MCP era key 带凭据**（token 刷新即缓存全失效）+ host 未接线致 2026-07-28/MRTR 全缺 | `mcp/host/local.ts:142-155` | M3 |
| P8 | **技能 hint 压缩无首渲染冻结**（跨轮描述漂移破坏前缀缓存） | `skillHintCompressor.ts:148-169` vs 上游 RoutingHintCatalog | T3 |

---

## 3. 应当修（P1：口径/能力差距）

| # | 问题 | 差异 |
|---|---|---|
| P1-1 | read 三限全错位 | 自建 2000行/50000**字符**/无512列 → 应 3000行/50KB字节/512列 |
| P1-2 | grep 输出口径 | 20K字符且切行 → 50KB字节保整行；缺 `--max-columns`；分页文案 skip>0 恒报 1 |
| P1-3 | 缺每消息 framing 16 token 计费 | 贴窗场景会复现上游已修的 400 |
| P1-4 | 子代理 soft request budget 全缺 | 无 steer→1.5x 强停→硬中断三级 + midTurn 压缩 |
| P1-5 | LSP 诊断无 50 条硬上限、无跨轮 ledger 增量去重 | 多服务器合并可爆量 |
| P1-6 | 命令输出 inline 10 万字符 vs 上游 50KB | LLM 上下文易撑爆 |
| P1-7 | eval 窗口 32KiB/200行、无 16 views | 上游 50KiB/3000行/16 views |
| P1-8 | 缺块级帧缓存（P10-08） | 流式 O(n²)，已在第十期登记 |
| P1-9 | MCP 工具命名规约不同 | 双下划线 camelCase+63/FNV7 vs 单下划线小写+64/hash8 |
| P1-10 | 缺 renderToolInventory + 缺 findHintVisible 冻结 | 前缀稳定性弱于上游 |
| P1-11 | 缺祖先 AGENTS.md walk-up / 用户级上下文 / worktree extra | P9-05 已登记 |
| P1-12 | 图像 7 项建议全未落地 | 尤其压缩丢图（image_ref 随消息丢弃）+ 无 decode 探针 |
| P1-13 | 审批卡参数未过 sanitize | 控制字符/凭据可能入 UI |
| P1-14 | 手动压缩缺 soft 兜底 + 空序语义相反 + reserve provenance + MAX_SUMMARY_TOKENS 未接线 | 第七轮六项仍成立 |

---

## 4. 原列可延后项（决策已定：按上游搬运，全部纳入）

> Sir 决策：一切按 OMP 上游设计搬运。以下项不再延后，全部按上游实现对齐。

- 无 token 级截断（按 chars/4）→ 引入上游 `truncateToTokens`（保整词/NFC 快路径）
- 渲染层 chars/4 vs 主进程 CJK 加权分叉 → 统一口径
- 打包 claimSession 租约、落盘裁剪门控默认开 → 按上游开启
- 错误气泡 8 行折叠、错误兜底 200→1000 字符
- secrets.yml 自定义条目体系（`v` flag/unicodeSets）、导出匿名器 fallback cause
- 归档 transcript turn 粒度 budget 视图（上游独有语义）→ 按上游接入
- 字符串块 LRU(256)、@import 链式判环
- eval 窗口 50KiB/3000 行/16 views；图像七项；审批与 MCP 脱敏

---

## 5. 建议修复优先级（Top5，按上游实现对齐）

> 决策已定（一律按上游搬运），以下为执行顺序建议，不是取舍建议。

1. **P1 `tools: []` 语义相反**（改为上游"空允许清单"，一行级改动 + 单测）
2. **P2/P3 gateway trim**（改为上游合法切点 + `countContextOverrun` + `fitOutputTokensToContextWindow` 兜底）
3. **P4 后台投递正文裁剪**（移植上游 12k/4k/1k + artifact 指针）
4. **P5 details 透传**（第七轮已设计，改动小收益直接）
5. **P6 goals 预算洗白**（按上游 `isBudgetExhausted` 修复）

---

## 6. 与前序结论的关系

- 第七轮（T7-4 图像七项）、第九轮（P9-04/05/13 实施设计）**全部仍然有效**，本轮补充了执行级差异点
- 第十期 P10-08（渲染三件套）由 T7 进一步确证：缺 [kCompleted] 帧缓存 + 缺 stable 行 + live blocks 每帧全量重建
- 新发现（前序未登记）：gateway trim 结构破坏/超窗、后台投递未裁剪、tools:[] 语义反转、goals 预算洗白、MCP era key 带凭据、LSP 诊断无上限、grep 分页文案恒 1
