# ide yuna 审阅改动 UI 改版设计（消息内折叠条 + ai-changes 侧边面板）

> 状态：设计定稿，待开发
> 日期：2026-10-10
> 关联截图需求：审阅改动从「固定在对话框上方」改为「跟随模型回复底部」，agent 页点击文件打开右侧变更面板，editor 页点击文件直接打开 diff 对比 tab。

## 一、背景与目标

### 现状问题

- 审阅改动卡片（`AgentFileChangesPanel`）固定挂载在对话框上方（`AgentChatPanel.tsx` 的 commandStack 容器内，位于消息区之后、ChatComposer 之前），展开时占用输入区空间。
- 卡片仅展示「最后一条 assistant 消息」推导的改动，无法按轮回看历史改动。

### 目标

1. 折叠条跟随每条有改动的 assistant 回复底部，可内联展开文件列表。
2. agent 页点击文件 → 打开右侧 `ai-changes` 面板（diff 视图 + 文件树）；editor 页点击文件 → 直接在编辑器打开 diff 对比 tab。
3. 移除旧卡片挂载，Keep/Revert 能力迁移到折叠条与面板。

### 已确认决策（用户拍板）

| 决策点 | 结论 |
|--------|------|
| 旧卡片 | 彻底移除，Keep/Revert 迁移到折叠条（+606 左侧）与面板批量操作条 |
| 右侧面板形态 | 在现有 AgentRightSidebar 新增 `ai-changes` view，不新做独立浮层 |
| 统计口径 | 按轮（该轮回复的改动），面板标题 = 该轮用户输入原文 |
| editor 页 ↗ | 仅展开文件列表，点击列表中的文件才在编辑器打开，且为 diff 对比 |
| Keep/Revert 粒度 | 折叠条 = 整轮批量；面板复选框 = 文件级勾选批量操作 |
| Ctrl+Alt+B 快捷键 | 暂缓，后续做整合时统一实现 |
| 主题 | 所有新增 UI 强制走 Color/FontSize/FontWeight 令牌，适配明暗主题 |

## 二、现状代码地图（探索结论）

以下路径均相对 `src/renderer/packages/ide/src/features/yuna/`：

| 模块 | 位置 | 说明 |
|------|------|------|
| 旧卡片本体 | `components/panel/AgentFileChanges.tsx:33` | 文件列表 + 统计 + Keep/Revert |
| 旧卡片挂载点 | `components/panel/AgentChatPanel.tsx:2586-2608` | commandStack 容器内，`composerMode==='agent'\|'team'` 且 `!fileChangesDismissed` 时显示 |
| 改动合并计算 | `AgentChatPanel.tsx:675-687` → `utils/agentFileChangesCompute.ts:32` | 解析**最后一条** assistant 消息 + snapshotPaths + git diff 合并 |
| 消息段落解析 | `utils/agentChatSegments.ts:25`（`FileChangeSummary`）、`:1725`（`collectFileChanges`） | 从 assistant 消息提取文件改动（path/additions/deletions/startLine/diff） |
| git 数据源 | `components/shell/appShellContexts.tsx:84,248,315` → `hooks/useGitIntegration.ts:39,50,218-228` → `src/main/utils/nodeServer/server/ideAsync/gitRpc.ts` | `gitChangedPaths` / `diffPreviews`（增删行数） |
| 审阅状态 | `hooks/useAgentFileReview.ts:45` | dismissed/revertable/preview/keep/revert |
| 右侧面板容器 | `components/sidebar/AgentRightSidebar.tsx:550`，view 枚举 `:25` | `aside#agent-right-sidebar`，view: `git\|plan\|file\|team\|browser\|agents` |
| 面板开合状态 | `components/AppMainWorkspace.tsx:1065-1068`，`:3309/:3318` open/toggle | useState 驱动，`:6687` 经 `useAgentRightSidebarProps` 装配 |
| file 视图参考 | `AgentRightSidebar.tsx:354-468` → `components/sidebar/AgentFilePreviewPanel.tsx` | monaco 只读 + diff + hunk 审批；打开逻辑 `hooks/useAgentSidebarFilePreview.ts:53` |
| 消息行构建 | `AgentChatPanel.tsx:1896` `buildFlatMessageRows` | 已支持非消息行（preflight 行 :1798、子 Agent 卡片行 :1877） |
| DiffEditor 封装 | `components/editor/EditorPane.tsx:12`、`components/editor/diffEditorRegistry.ts:13` | monaco DiffEditor 按 groupId 注册实例 |
| SCM 变更列表参考 | `components/sidebar/ScmMainGroup.tsx:65`、`ScmChangeRow.tsx`、`ScmTreeView.tsx`、`components/common/GitScmVirtualLists.tsx` | staged/unstaged/conflicts 三分区 |
| 消息类型 | `types/threadTypes.ts:66` `ChatMessage` | meta 不含改动文件列表，改动全部运行时推导 |

## 三、数据层设计

### 3.1 按轮统计 `utils/agentTurnFileChanges.ts`（新增）

```ts
/** 单轮文件改动聚合结构 */
interface AgentTurnFileChanges {
  turnId: string                 // 该轮 user 消息 id
  userPrompt: string             // 面板标题 = 用户输入原文
  changes: FileChangeSummary[]   // 复用 agentChatSegments 既有类型
  additions: number              // 轮级累计新增行数
  deletions: number              // 轮级累计删除行数
}
```

- 输入：消息列表 + git diffPreviews + snapshotPaths；输出：按轮分组的数组（消息顺序倒序/正序由消费方决定）。
- 分组规则：以 user 消息为界，其后所有 assistant 消息（含工具调用产生的多条消息）归入同一轮；轮内复用 `collectFileChanges` 解析文件集合，按 path 去重合并。
- 增删行数归因：文件在该轮解析结果中出现 → 用 git diffPreview 的累计统计 enrich；同一文件多轮出现时，**最近一轮**持有 git 统计，早期轮保留解析统计（近似口径，见 3.2 已知取舍）。

### 3.2 已知取舍（记录，不阻塞）

- git diff 为工作区累计值，无法精确回溯每轮增量；采用「最近一轮持有 git 统计」近似。
- 轮内文件被多次编辑时，展示该文件最终累计增删。

### 3.3 Keep/Revert 适配

- `useAgentFileReview` 保留，操作粒度从「整会话」改为「按轮」：入参增加 `turnId` / 目标文件集。

## 四、组件设计

### 4.1 折叠条 `ChangeSummaryBar`（新增，agent/editor 共用）

**挂载**：`buildFlatMessageRows` 新增行类型 `file-changes-bar`，渲染在每条有改动的 assistant 消息底部。

**收起态**（1:1 截图）：

```
┌──────────────────────────────────────────────────────────┐
│ [📄] 17 个文件已更改 ⌄        [Keep][Revert]  +606  -11  ↗ │
└──────────────────────────────────────────────────────────┘
```

- 左：文件图标 + `N 个文件已更改` + ⌄
- 右（顺序固定）：Keep/Revert 权限按钮（仅未开启总是允许、且该轮 revertable 时显示）→ `+606`（绿）`-11`（红）→ ↗

**展开态**：内联文件列表，行 = 状态图标 + 文件名 + 灰色相对路径 + 行级 `+a −d`。

**交互**：

| 触发 | agent 页 | editor 页 |
|------|---------|-----------|
| 点 ⌄ / 标题 | 内联展开/收起列表 | 同左 |
| 点列表文件 | `openAgentRightSidebarView('ai-changes')` 并定位该文件 | 打开编辑器 diff 对比 tab（复用 `onOpenAgentConversationFile` diff 通道） |
| 点 ↗ | 直接打开右侧 ai-changes 面板 | 等同 ⌄ 展开列表（不打开编辑器） |
| 点 Keep/Revert | 对该轮文件批量保留/回滚，走现有审批流 | 同左 |

### 4.2 AgentRightSidebar 新增 `ai-changes` view

- view 枚举扩展为 `git|plan|file|team|browser|agents|ai-changes`；开合/宽度/动画复用现有机制。
- 新增 `hooks/useAgentAiChanges.ts`：维护 `aiChangesTurnId`（点击折叠条时写入），派生当前轮的 `AgentTurnFileChanges`。

**新增组件 `components/sidebar/AgentAiChangesPanel.tsx`**，结构自上而下：

| 区域 | 内容 |
|------|------|
| 头部 | 标题 `代码变更` + 关闭按钮 + 工具栏 4 icon |
| 工具栏 | ① 差异视图设置下拉：双栏 ✓ / 单栏 / 忽略空白字符 toggle / 自动换行 toggle；② 折叠所有文件；③ 刷新（重拉 git diffPreviews）；④ 隐藏文件树 |
| 标题区 | 该轮用户输入原文（截断 + 悬浮全文）+ `N 个文件已更改 +A -D` |
| 左侧 diff 区 | 按文件分段：段头 = 状态图标 + 完整路径 + `+2 -2`，可折叠；正文 = Monaco `DiffEditor`（side-by-side/inline 由设置驱动，注册到 `diffEditorRegistry`） |
| 右侧文件树 | 筛选输入框（占位 `筛选变更文件`）、行 = 文件类型图标 + 路径 + `+` 徽标 + 复选框；点行 → 左侧滚动定位该段；勾选复选框 → 参与文件级批量操作 |

**批量操作条**：文件树存在勾选项时，底部出现操作条（对勾选文件执行 Keep/Revert，走 `useAgentFileReview`）。

**状态设计**：

- diff 视图设置（双栏/单栏/忽略空白/自动换行）为面板内持久化 state（localStorage）。
- `aiChangesTurnId` 存于 AppMainWorkspace 侧边栏 state 体系，随 view 切换保留。
- 折叠所有文件：一键收全左侧所有文件分段；单段可独立折叠。
- 刷新：重新拉取 `git:diffPreviews` 并重算当前轮聚合。

### 4.3 Editor 页差异

- 共用 `ChangeSummaryBar`；无右侧面板交互，点击文件直接打开 diff tab（编辑器原有 diff tab 能力）。

## 五、旧实现清理

| 清理项 | 位置 | 动作 |
|--------|------|------|
| 旧卡片挂载 | `AgentChatPanel.tsx:2586-2608` 及 `fileChangesDismissed` 等关联 state | 移除 |
| 旧卡片组件 | `components/panel/AgentFileChanges.tsx` | 确认无他处引用后删除 |
| 合并计算 | `utils/agentFileChangesCompute.ts` `computeMergedAgentFileChanges` | 重构为按轮版本（或由 `agentTurnFileChanges.ts` 替代后删除） |
| 审阅 hook | `hooks/useAgentFileReview.ts` | 保留，适配按轮粒度 |

## 六、主题适配

- 新增组件全部使用 styled-components；颜色取 `src/renderer/src/styles/Color.ts`，字号取 `FontSize.ts`，字重取 `FontWeight.ts`；缺失令牌先补齐再使用。
- 禁止硬编码色值/内联样式；状态色（+绿/−红）使用现有语义令牌（若无则新增 `success`/`danger` 对应令牌）。
- 明暗主题下分别走查：折叠条、展开列表、面板 diff 区、文件树、批量操作条。

## 七、预期改动文件清单（开发时按此执行）

| 文件 | 动作 |
|------|------|
| `features/yuna/utils/agentTurnFileChanges.ts` | 新增：按轮聚合 |
| `features/yuna/components/panel/ChangeSummaryBar.tsx` | 新增：折叠条 |
| `features/yuna/components/sidebar/AgentAiChangesPanel.tsx` | 新增：右侧面板内容 |
| `features/yuna/hooks/useAgentAiChanges.ts` | 新增：面板状态 |
| `features/yuna/components/panel/AgentChatPanel.tsx` | 修改：移除旧挂载、消息行接入 `file-changes-bar` |
| `features/yuna/components/sidebar/AgentRightSidebar.tsx` | 修改：view 枚举 + ai-changes 分支 |
| `features/yuna/components/AppMainWorkspace.tsx` | 修改：侧边栏 state 扩展、装配新面板 |
| `features/yuna/hooks/useAgentFileReview.ts` | 修改：按轮粒度 |
| `features/yuna/components/panel/AgentFileChanges.tsx` | 删除 |
| `features/yuna/utils/agentFileChangesCompute.ts` | 重构或删除 |
| `src/renderer/src/styles/Color.ts` 等 | 按需补令牌 |
| 对应 `.test.ts` | 新增按轮聚合与 Keep/Revert 粒度单测（jest 强制） |

## 八、验证计划

1. `pnpm run typecheck` + `pnpm run lint`（仅检查改动文件）+ `pnpm run rules:check`。
2. jest：`agentTurnFileChanges` 按轮分组/去重/增删归因；`useAgentFileReview` 按轮 Keep/Revert。
3. 手工走查（agent 页）：多轮对话产生改动 → 每轮折叠条独立统计 → 展开列表 → 点击文件打开右侧面板定位 → diff 双栏/单栏切换 → 折叠所有 → 刷新 → 隐藏文件树 → 勾选文件批量 Keep/Revert。
4. 手工走查（editor 页）：折叠条展开 → 点击文件打开 diff tab。
5. 明暗主题走查。

## 九、暂缓项（后续整合）

- `Ctrl+Alt+B` 快捷键（隐藏/显示工具面板）——待面板体系整合时统一实现。
