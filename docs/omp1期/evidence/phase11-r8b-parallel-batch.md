# Phase 11 · R8/R7 第二批并行验收（10 任务）

> 集成分支：`dev/p14-sync`，基线 `f1ca2b622`，合并后 HEAD `195546c88`，lint 修复 `478f5e5a2`。
> 范围：R8 排版/交互余量与 R7 插件、MCP、PTY 逻辑；OAuth/Devin Provider 仍不在本期。
> 约束：功能分支不推送；UI 仅使用 yuna 共享类与 `--void-*` 令牌。

## 1. 任务与结果

| # | 分支 | 内容 | 提交 | 结论 |
|---:|---|---|---|---|
| 1 | `p14/ui3-01-bash-footer` | bash 工具 exit code/耗时/超时 footer | `25008c680` | 已合并 |
| 2 | `p14/ui3-02-diff-words` | diff 逐词高亮、上下文折叠、变更统计 | `964612198` | 已合并 |
| 3 | `p14/ui3-03-todo-match` | Todo 计划匹配、完成度 tally、未匹配 pending | `f91f85b4c` | 已合并 |
| 4 | `p14/ui3-04-thinking-prose` | thinking 仅 prose 渲染与完整切换 | `1b2007657` | 已合并 |
| 5 | `p14/ui3-05-settings-provenance` | 设置来源 provenance 与已修改计数 | `0909dd163` | 已合并 |
| 6 | `p14/ui3-06-activity-overflow` | 活动结果超长截断与展开提示 | `0ee3a6502` | 已合并 |
| 7 | `p14/r7b-01-plugin-guards` | 插件市场信任、路径与脚本守卫、失败回滚 | `468929c68` | 已合并 |
| 8 | `p14/r7b-02-tolerant-json` | MCP 配置导入容错 JSON 解析 | `d448cf6bb` | 已合并 |
| 9 | `p14/r7b-03-pty-responder` | PTY 终端 DA/DSR/OSC 能力查询应答 | `b55040d97` | 已合并 |
| 10 | `p14/ui3-07-subagent-tally` | 子代理卡片组完成度统计 | `44fe85f2c` | 已合并 |

## 2. 合并期修复

- 10 个分支顺序合并，无代码冲突；`index.css`、i18n 与 `AgentChatPanel.tsx` 均由 git 自动合并。
- 全量 lint 发现并修复 6 个 error：
  - `terminalQueryResponder` 控制字符正则改为 `RegExp + String.raw`。
  - `proseOnlyThinking` 去除字符类多余转义。
  - 清理 `evalProbeCore.test.ts` 未使用辅助函数。
  - `codeCliAcp.test.ts` 的 `require()` 改为静态 import。
- 修复提交：`478f5e5a2`。

## 3. 门禁结果

- 定向 Jest：28 套件 / 197 用例通过，0 失败。
- lint 修复后追加 Jest：4 套件 / 50 用例通过（含 2 个重叠套件）。
- `pnpm run typecheck`：通过。
- `pnpm run lint`：0 error；15 个既有/局部 warning。
- `pnpm run rules:check`：通过。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：通过（docs/rules/i18n/lint:changed）。
- `pnpm run build`：通过（renderer/main/daemon/preload/worker 全部构建）。

## 4. 行为要点

- bash footer：解析 `exitCode/durationMs/timedOut`，保留合法 `exitCode=0`；仅 shell 工具展示，耗时人类可读。
- diff：旧/新行 token 级前后缀 + LCS 高亮；长未变更段折叠；头部 `+N/−M` 统计；行号、路径、空态不变。
- Todo：计划项归一化后精确→前缀→包含匹配，不重复分配；状态优先级 `in_progress > completed > pending`；未匹配计划按 pending 展示。
- thinking：完成态默认仅 prose，过滤围栏代码、纯 JSON、长表格与机器输出；可切回完整思考；流式阶段不过滤。
- 设置来源：新增只读 `settings:provenance` RPC；Agent 行为分组展示来源徽标与已修改计数，900ms 防抖刷新。
- 活动结果：默认显示前 8 行，显示“还有 N 行”并可展开全部；与原有详情展开状态独立。
- 插件守卫：自动更新仅信任已登记来源；插件名拒绝 traversal/绝对路径/盘符/NUL；安装脚本强制禁用且参数不可绕过；失败保留旧版本并返回 reason。
- 容错 JSON：支持 BOM、代码块/前后说明包裹、尾逗号、截断闭括号/闭字符串；接入 MCP 市场导入与工作区配置发现。
- PTY：识别 DA1/DA2、DSR 5n/6n、OSC 10/11，跨块保留残片并回写 stdin；应答自回灌不再触发二次应答。
- 子代理：卡片组展示总数、完成比例、运行中/失败计数；卡片点击与选中作用域保持不变。

## 5. 未完成与风险

- 未启动 Electron 实机核对明暗主题、文字间距、虚拟滚动与卡片组新 DOM 层级；构建与组件测试通过，视觉仍需实机验收。
- PTY 光标固定回 `1;1`，OSC 颜色固定白字黑底；echo/cooked 模式下应答字节可能回显，需实机冒烟。
- 插件 `allowUntrustedSources` 默认关闭，当前无 UI/RPC 显式入口；后续如需放开需补入口与审计。
- 容错 JSON 接入工作区配置发现属行为扩展：畸形配置可能被部分修复后导入；如需严格隔离可回退该接入点。
- bash footer 仅覆盖结构化 renderDetails 与 live block 路径；旧 XML 路径仍以 activity 行展示。
- diff 对超大变更限制最多 600 对增删行做逐词高亮；预览截断态不做上下文折叠。
- thinking prose-only 依赖渲染阶段判定；历史消息若阶段字段异常可能默认显示全文。
- 设置 provenance 当前仅接入 Agent 行为分组；`runtime/global` 不属该设置存储通道，未伪造展示。
- `AgentActivityGroup.tsx` 基线已超 250 行，本批继续增量；新增 `resultLines` useMemo 依赖 warning 留待拆分时收敛。
- 未推送；旧 `ui-01..10` 与本批 `ui3-*`、`r7b-*` worktree 仍保留。
