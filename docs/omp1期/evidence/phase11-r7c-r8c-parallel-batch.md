# Phase 11 · R7C/R8C 第三批并行验收（10 任务）

> 集成分支：`dev/p14-sync`，基线 `1999bed96`，合并后 HEAD `a26be4543`，注释修复 `4037362cb`。
> 范围：R7 剩余逻辑与 R8 包/UI 余量；OAuth/Devin Provider 仍不在本期。
> 约束：功能分支不推送；UI 仅使用 yuna 共享类与 `--void-*` 令牌。

## 1. 任务与结果

| # | 分支 | 内容 | 提交 | 结论 |
|---:|---|---|---|---|
| 1 | `p14/r7c-01-plugin-market` | 插件市场来源分类 + 目录大小写冲突守卫 | `2597e4963` | 已合并 |
| 2 | `p14/r7c-02-recursion-guard` | 子代理自递归防护与 lineage 接入 | `49854c048` | 已合并 |
| 3 | `p14/r7c-03-schedule-prompts` | 通用定时提示纯核、存储、RPC 与调度 | `54d18d46a` | 已合并 |
| 4 | `p14/r7c-04-context-notes-inject` | 上下文笔记自动注入稳定前缀 | `b41959c0f` | 已合并 |
| 5 | `p14/r7c-05-a11y-audit` | 浏览器 AX 可访问性审计与摘要 | `028cad8b2` | 已合并 |
| 6 | `p14/r7c-06-collab-v3` | collab 协议 v1/v3 协商与能力裁剪 | `a5373c0e2` | 已合并 |
| 7 | `p14/r7c-07-web-site-rules` | webFetch Top-N 站点规则 | `8885565ec` | 已合并 |
| 8 | `p14/r8c-01-image-tokenization` | 按 provider 估算图片 token | `b9f1e232b` | 已合并 |
| 9 | `p14/r8c-02-pdf-markdown` | PDF 读取 Markdown 输出 | `a0216929d` | 已合并 |
| 10 | `p14/ui4-01-tool-icons` | 工具卡类别图标与状态色 | `b768e4e4e` | 已合并 |

## 2. 合并期修复

- 10 个分支顺序合并，无冲突；`ideChatService.ts` 三处改动由 git 自动合并。
- `rules:check` 发现 1 处注释溯源表述，已改为“半数向偶数舍入”。
- 修复提交：`4037362cb`。

## 3. 门禁结果

- 定向 Jest：23 套件 / 301 用例，300 通过、1 跳过、0 失败。
- `pnpm run typecheck`：通过。
- `pnpm run lint`：0 error；15 个既有/局部 warning。
- `pnpm run rules:check`：通过。
- `pnpm run check:wiring`：通过。
- `pnpm run check:fast`：通过（docs/rules/i18n/lint:changed）。
- `pnpm run build`：通过（renderer/main/daemon/preload/worker 全部构建）。
- CSS 括号校验：`open=6364 close=6364`。

## 4. 行为要点

- 插件市场：来源 kind 覆盖 npm/git/github/url/file/directory/unknown，市场卡片显示来源徽标；Windows 安装与目录扫描拒绝大小写冲突。
- 子代理：spawn 决策新增祖先 lineage 自递归/同类型拦截，保留 depth/budget/concurrency 原行为。
- 定时提示：支持 `2h30m`、`14:05`、`7:30am`、reset/limit、取消、列表、忙时退避；SQLite 持久化并接入统一 tick。
- 上下文笔记：每轮请求在稳定前缀末位注入当前段笔记，按字节截断、与既有前缀去重、reset 后不再注入。
- 可访问性：基于真实 CDP AX 树审计缺名称交互节点、空标题、空链接、图片缺 alt、重复 landmark，输出严重度摘要。
- collab：join/peer-joined/welcome 协商协议版本与能力；v1↔v3 降级，未知版本拒绝，降级后拒绝 v3 帧。
- webFetch：新增 GitHub、arXiv、HN、Wikipedia、npm、PyPI、MDN、StackOverflow、YouTube 等规则，失败回退原链路。
- 图片 token：OpenAI patch、DeepSeek、Anthropic、Gemini 规则接入 tokenizer/压缩预算；未知 provider 回退默认。
- PDF：按页提取文本并识别标题/列表/段落/页码，默认输出 Markdown；扫描件仍走 `no_text`。
- 工具卡：shell/read/edit/search/web/todo/subagent/mcp/default 图标统一，成功/失败/超时状态点使用 `--void-*`。

## 5. 未完成与风险

- 未启动 Electron 实机核对明暗主题、图标间距、插件市场徽标与大小写冲突提示。
- 定时提示 `reset/limit` 依赖 usage 窗口数据，当前默认返回 `null`，实际新增会返回明确错误；投递到独立“定时提示”线程，非当前会话。
- collab v3 仅完成版本/能力协商与降级，v3 专属帧、writeToken/followUp 真实通道尚未实现。
- 可访问性审计基于 AX 启发式，不是 axe-core 全规则；图片 alt 映射与严重度分级需实机抽查。
- 图片 token 数值来自本机 19.4.0 catalog 缓存；图片密集会话可能更早触发压缩，未知 provider 仍按 256。
- PDF 默认输出由纯文本变为 Markdown，临时文档后缀改为 `.md`；无章节标记的中文标题可能保留为段落。
- 上下文笔记注入位于稳定段末位，子代理复用父 threadId 时可能继承注入；极短笔记子串去重可能误判。
- 插件市场 C4 将非 `.json` 的 http(s) 地址按 git 克隆；若存在直链清单用法需回归。
- 工具卡边框仍按 `isSuccess`，状态点按 exit/timedOut；`success=true` 且 `exitCode≠0` 时二者可能不一致。
- 未推送；本批 `r7c-*`、`r8c-*`、`ui4-*` worktree 仍保留。
