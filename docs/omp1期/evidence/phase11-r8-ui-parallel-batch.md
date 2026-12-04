# Phase 11 · R8 UI 并行批次验收（10 任务）

> 集成分支：`dev/p14-sync`，基线 `29ddf75a0`，合并后 HEAD `eca89f496`。
> 范围：69 R8 首批 UI 排版与交互；OAuth/Devin Provider 仍不在本期。
> 约束：功能分支不推送；UI 仅使用 yuna 共享类与 `--void-*` 令牌。

## 1. 任务与结果

| # | 分支 | 内容 | 提交 | 结论 |
|---:|---|---|---|---|
| 1 | `p14/ui-01-tokens` | T1–T5 主题令牌收敛 | `0f85e4935` | 已合并 |
| 2 | `p14/ui-02-markdown` | 代码块复制/语言标签/表格横向滚动 | `d4ec32719` | 已合并 |
| 3 | `p14/ui-03-todo` | Todo 阶段窗口、折叠与隐藏计数 | `143a17df1` | 已合并 |
| 4 | `p14/ui-04-settings` | 设置默认恢复、保存 loading/成功/失败反馈 | `5f53ef5cc` | 已合并 |
| 5 | `p14/ui-05-keys` | 键位规范化、冲突检测、平台键帽 | `69b62c175` | 已合并 |
| 6 | `p14/ui-06-mcp` | MCP 来源/范围/冲突徽标、空态与安装反馈 | `7d87aa52a` | 已合并 |
| 7 | `p14/ui-07-session` | 会话 Current/Fork 徽标、压缩前后/保留条数 | `af2991d64` | 已合并 |
| 8 | `p14/ui-08-approval` | 审批作用域徽标与按钮顺序 | `e32821e88` | 已合并 |
| 9 | `p14/ui-09-error` | 错误 kind 文案、限额重置提示、重试防重复 | `73773dd29` | 已合并 |
| 10 | `p14/ui-10-context` | token 格式单源化、上下文分级统一 | `4439e5841` | 已合并 |

## 2. 合并期修复

- `index.css` 多次追加段冲突：按任务块顺序拼接，保留 R8-02、R8-04、R8-06、R8-07 与设置反馈、错误气泡、市场反馈块，括号数校验平衡。
- 键帽测试预期修正：macOS `ctrl` 显示 `⌃`，`meta` 才显示 `⌘`。
- 市场 MCP 测试为 `react-markdown`/`remark-gfm` 增加本地替身，避免 ESM 解析失败。
- 修复提交：`ee7037ac1`（类型/夹具）、`eca89f496`（UI 测试）。

## 3. 门禁结果

- `pnpm run typecheck`：通过。
- `pnpm run rules:check`：通过。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：通过（docs/rules/i18n/lint:changed）。
- `pnpm run build`：通过（renderer/main/daemon/preload 全部构建）。
- UI Jest：22 套件通过，176 用例通过，0 失败。
- CSS 括号校验：`open=6306 close=6306`。

## 4. 行为要点

- 主题：重复 status 令牌去重；开关/徽标/toast/完成态改 `--void-*`；明暗两套保留。
- Markdown：代码块语言标签 + 复制按钮（成功/失败/防重复）；表格横向滚动。
- Todo：按 in_progress 锚点生成阶段窗口，折叠时保留当前阶段与最近完成，头部显示隐藏数；移除内联 style。
- 设置：启动窗口字段恢复默认走真实保存链路；保存中禁用返回，成功/失败 toast。
- 键位：canonical 归一与冲突检测；平台键帽展示；实际绑定不变。
- MCP：server 行展示来源/范围/同名冲突徽标；市场空态分层、安装全量禁用与单飞锁。
- 会话：当前行 Current、fork 行 Fork + 父标题；压缩卡展示前后 token、方法、帧数、保留条数。
- 审批：按钮顺序为允许→始终允许→拒绝，作用域徽标随会话勾选变化。
- 错误：19 kind 文案/建议、限额重置提示、未知兜底；重试按钮忙碌态防重复。
- 上下文：token 格式单一实现；环形与底栏共用 70/90 分级，绝对 token 270K/500K 双阈值。

## 5. 未完成与风险

- 未启动 Electron 实机做明暗双主题核对；构建与组件测试通过，但视觉间距仍需实机验收。
- 设置关闭时成功 toast 可能偏频繁；保存失败仍会关闭面板并由 toast 提示。
- Fork 父指针依赖快照 `parentSessionId`；仅从 JSONL 重建列表时可能缺失，缺失时回退通用提示。
- 压缩方法/帧数等字段后端当前未全部下发，卡片按“有字段才显示”；未造 mock。
- 审批 C2 分段明细未实现：审批载荷无 segments/criticalReason，主进程分段未下发。
- MCP 冲突为渲染侧跨分区同名聚合；宿主 shadowed/suppressed 精确冲突待后端字段。
- 绝对 token 兜底在 1M 窗口下会较早触发 warning/danger，属双阈值 OR 语义。
- 未推送；69 其余 Top20 项（bash footer、diff 逐词、会话状态徽标、设置 provenance 等）仍待后续批次。
