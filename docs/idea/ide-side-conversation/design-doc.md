---
pulse_change: ide-side-conversation
role: technical-design
canonical_spec: openspec
---

# Design Doc: ide-side-conversation（侧边对话）

> 本文档为 Pulse full 工作流 Design Doc，规范源以 OpenSpec 产物为准
> （[proposal.md](../../openspec/changes/ide-side-conversation/proposal.md) /
> [design.md](../../openspec/changes/ide-side-conversation/design.md) /
> [tasks.md](../../openspec/changes/ide-side-conversation/tasks.md)）。
> 原型：[prototype.html](./prototype.html)（已评审通过）。

## 1. 背景与问题

当前 IDE 的 agent(yuna) 与 editor 页面只有一条主会话流。用户在审查代码/等待主任务时需要"开小差"提问，只能在主输入框提问（污染主线、顶掉滚动位置）或新建普通会话（丢失上下文）。

目标：新增与主会话强绑定的「侧边对话」——带入主会话最近进展、多开 Tab、关闭即删除（二次确认）、双入口触发（消息工具栏按钮 + 正文选区浮层）、手动摘要回传；同时修复两个主对话并行流式即卡顿的既有性能问题（用户明确要求一并纳入）。

## 2. 总体架构

```
渲染层（src/renderer/packages/ide/src/features/yuna）
├─ hooks/useSideConversations        # 按 parentThreadId 分组的 tabs 状态 + 切换跟随 + 持久化
├─ hooks/useSideConversationChat     # 单 Tab 独立发送/停止/流式订阅（composerScope=side:<id>）
├─ utils/sideConversationStorage     # localStorage 版本化持久化 + skip-confirm
├─ apis/sideConversationApi          # threads:createSide / listSide / delete / 摘要回传
├─ components/side-conversation/
│  ├─ SideConversationHost           # agent 分栏 / editor 覆盖层两种形态（portal 挂当前窗口容器）
│  ├─ SideConversationTabs           # Tab 条（◎ 标题 × ＋）
│  ├─ SideConversationPanel          # 引用块 + 消息列表 + 空态 + Composer + 摘要回传按钮
│  ├─ SideConversationCloseConfirm   # ThemeModal 关闭确认（不再提示）
│  └─ SideMessageSelectionPopover    # 选区浮层：添加到对话 / 在侧边对话中提问
主进程（src/main/utils/nodeServer/server/ideAsync/chatRpc.ts）
├─ threads:createSide                # 创建子线程 + 快照继承父线程最近 6 轮
├─ threads:listSide                  # 按 parentThreadId 查询（冷恢复）
└─ threads:list                      # 过滤 parentThreadId != null（不进会话列表）
```

## 3. 关键决策（D1–D9）

### D1 数据模型：带 parentThreadId 的子线程

- 新增 RPC `threads:createSide { parentThreadId, title?, initialContext? } → ThreadInfo`。
- 创建时**快照继承**：复制父线程最近 6 轮（用户/助手消息摘要 + 附件/文件引用）作为子线程系统上下文注入；子线程消息独立持久化（参考 dsh-side-chat）。
- **切换跟随**：渲染层监听 `currentThreadId` 变化，右栏自动切到该主会话绑定的 Tab；无绑定显示空态。
- 不进 `threads:list`；`threads:listSide` 按 parent 查询用于冷恢复。

### D2 渲染层状态 Hook

- `useSideConversations`：维护 `sideTabsByParent: Record<parentThreadId, SideConversationTab[]>` + 各 parent 的 `activeSideId`；每 Tab 独立 `useThreads` 实例。
- 每 Tab 独立 `composerScope`（`side:<threadId>`），草稿互不干扰。
- 持久化 localStorage `yuna:side-conversations-v1`（版本化 key）；冷恢复仅恢复 Tab 列表 + activeId。
- 单主会话最多 **5** 个 Tab；切换跟随**保留**各主会话上次浏览的 Tab（回切恢复 activeId）。

### D3 布局（两种形态）

- **agent 页**：三栏分栏 —— 左导航 | 主会话 | 侧边对话（可拖拽调宽 380–480px）。
- **editor 页**：**覆盖层** —— `position:absolute` 从右滑入，覆盖编辑器/终端/资源管理器区域；右侧 AI 主对话面板（380px）保持可见；编辑器布局不动、不新增 grid 列。
- portal 挂载到当前窗口容器内（Modal 挂载规则）。

### D4 视觉（全部 `--void-*` 令牌）

- agent 页：Tab 条（◎ 图标 + 标题 + × + ＋）+ 空态（居中图标 + 「侧边对话」+ 提示语）。
- editor 页：覆盖层内沿用 `ref-editor-chat-tab-rail` 风格；内容顶部「来自主对话」引用块。
- 样式一律追加到 `features/yuna/styles/index.css`，仅 `--void-*` 令牌，禁止硬编码颜色。

### D5 关闭删除确认

- Tab × → ThemeModal 确认「关闭并删除侧边对话？」+「不再提示」复选框；确认后 `threads:delete` 并移除 Tab。
- 「不再提示」存 `yuna:side-conversation:skip-delete-confirm`。

### D6 入口（均触发式）

1. 消息工具栏：`TurnActionsBar` 的 `extraActions` 前插「在侧边对话中提问」按钮（朗读按钮左侧）。
2. 正文选区浮层（agent 页与 editor 页主对话面板一致）：
   - 「添加到对话」→ 选中文本作为引用填入主 composer（不开侧边对话）；
   - 「在侧边对话中提问」→ 打开/新建侧边对话（`initialContext = { selectedText, anchorMessageId }`）。
3. 快捷键 `Ctrl/Cmd+Shift+Alt+S` 打开/聚焦侧边对话。

### D7 动效（仅 transform/opacity）

- editor 覆盖层：进入 `opacity 0→1 + translateX(48px→0)` 300ms `--void-ease-out-expo`；退出 225ms。
- agent 分栏：进入 180ms（translateX 12px）；退出 140ms。
- Tab 切换内容 fade 120ms。
- `prefers-reduced-motion` 降级为仅淡入淡出。

### D8 摘要回传（手动触发）

- 侧边对话 AI 回复行提供「⊕ 生成摘要带回主对话」按钮；一次性摘要请求（≤500 字），结果作为引用块填入**主对话 composer** 并聚焦，用户确认后发送；不自动发送、不默认开启。

### D9 性能前置修复（既有问题，一并修复）

- 现状：两个主对话同时流式即卡顿。
- 怀疑点：`useStreamingChatSubscription` 全局订阅 + 主会话组件树大面积重渲、流式 token 高频 setState 无节流、markdown 全文重解析。
- 手段：build 阶段先定位热点（Profiler / 节流计数），修复限于订阅隔离、setState 节流（rAF 合帧）、重列表 memo 化；**不重构发送链路**。
- 验收：两个主对话 + 1 个侧边对话并行流式，输入与滚动无明显掉帧（实测 + 计时证据）。

## 4. 错误处理与边界

- 后端创建/删除失败：按钮 Loading + 错误提示，状态不落库（失败回滚内存态）。
- 冷恢复时父线程已不存在：过滤孤儿 Tab。
- 流式断开：沿用 `useStreamingChat` 现有错误呈现，不额外处理。
- 老数据无 `parentThreadId`：按普通会话处理（兼容）。

## 5. 测试策略（jest 为主）

- 主进程：快照继承、`threads:list` 过滤、`threads:listSide` 按 parent 查询。
- 渲染层 hook：tabs 增删切换、切换跟随、冷恢复、5 上限、skip-confirm 读写。
- 多实例流式路由：两个 Tab 并行流式互不串流。
- 回归：`pnpm run rules:check`、eslint、tsc（修改文件）。

## 6. 风险

| 风险 | 缓解 |
| --- | --- |
| 多 `useThreads` 实例监听膨胀 | Tab 上限 5 + D9 订阅隔离 |
| 快照继承 token 成本 | 截断最近 6 轮 / 8k token |
| streamingStore 单例多实例路由 | 3.2 jest 验证不串流 |
| 覆盖层遮挡编辑器 | 显式关闭（× / Esc / 聚焦主对话面板） |
| `editor-layout.css` 硬编码颜色 | 新增样式仅 `--void-*` |

## 7. 迁移

纯增量功能，无数据迁移；localStorage key 带版本号。

## 8. 定稿结论（Q1–Q4）

- Q1：单主会话侧边 Tab 上限 **5**。
- Q2：切换跟随**保留**上次浏览的侧边 Tab。
- Q3：摘要长度 ≤**500 字**。
- Q4：快捷键 `Ctrl/Cmd+Shift+Alt+S` **保留**。
