---
archived-with: 2026-08-03-add-workspace-suggestion
pulse_change: add-workspace-suggestion
role: technical-design
canonical_spec: openspec
---

# Design: Add Workspace Suggestion ($)

## 架构决策

复用现有 `/`、`@`、`#` 的 Tiptap Suggestion + QuickPanel 架构，新增 `$` 触发源。采用方案 A：API 直调 + 内存缓存。

## 数据流

```
用户输入 $ → Tiptap Suggestion 插件检测触发字符
  → QuickPanel 弹窗立即显示 Loading 占位项
  → createDefaultSuggestionSources 中 dollar source
    → items: 调用 ProjectList API → 转换为 QuickPanelItem[]
    → 缓存结果，后续过滤直接从内存读取
  → API 返回后替换 Loading 为项目列表
  → 用户选中
  → command: handleSuggestionCommand → 插入 composerToken(kind: 'workspace')
  → editor.chain().deleteRange().insertContent(composerToken).run()
  → Inputbar 从 token payload 中读取 projectLocalPath
  → 发送消息时传递 cwd=projectLocalPath
```

## 方案选型

| 决策点 | 方案 | 原因 |
|--------|------|------|
| 触发字符 | `$` | 用户指定，语义上暗示"工作区/目录" |
| 数据源 | `useProjectList` API | 已有完整的项目列表接口 |
| 缓存策略 | 首次调用后内存缓存 | 避免每次过滤都请求 API |
| Loading 状态 | QuickPanel 占位项 | 首次 API 请求期间展示 Loading |
| token kind | `'workspace'` | 与 `'reference'`、`'knowledge'` 等区分 |
| cwd 传递 | sessionSettings.cwd | 与 Plan 模式的 cwd 传递机制一致 |

## 涉及文件

```
src/renderer/src/components/ai/shared/Messages/Inputbar/
├── composer/
│   ├── suggestionExtension.ts          ← 新增 $ source
│   └── quickPanel/
│       └── projectListSource.ts        ← 新增：项目列表数据源（含缓存 + loading 项）
├── Inputbar.tsx                        ← 读取 workspace token，传递 cwd
└── composer/quickPanel/QuickPanel.tsx  ← QuickPanelItem kind 新增 'workspace'
```

## Loading 处理

`getProjectListItems` 返回 Promise。在 API 请求期间，QuickPanel 展示一个 disabled 的 Loading 占位项：

```typescript
// projectListSource.ts
const LOADING_ITEM: QuickPanelItem = {
  id: 'workspace-loading',
  kind: 'workspace',
  label: '加载项目中...',
  disabled: true,
};

export async function getProjectListItems(query: string): Promise<QuickPanelItem[]> {
  if (!cachedProjects) {
    // info 首次调用时，items 回调返回 loading 占位项
    // info Suggestion 插件会在 Promise resolve 后重新渲染
    const response = await fetchProjectList();
    cachedProjects = response.list.map(projectToItem);
  }
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return cachedProjects;
  return cachedProjects.filter(...);
}
```

**注意**：Tiptap Suggestion 的 `items` 回调支持 `Promise`。首次请求期间 Promise 未 resolve 时，QuickPanel 为空。为展示 Loading，需要在 Inputbar 的 suggestion 桥接层处理：`onActiveChange` 触发时立即 setItems([LOADING_ITEM])，Promise resolve 后替换为真实数据。

## QuickPanelItem 扩展

```typescript
// QuickPanel.tsx 中 kind 联合类型新增 'workspace'
kind: 'command' | 'model' | 'knowledge' | 'file' | 'reference' | 'action' | 'workspace';

// projectListSource.ts 返回的 item 结构
{
  id: `workspace-${project.id}`,
  kind: 'workspace',
  label: project.projectName,
  description: project.projectLocalPath,
  icon: <FolderOpenOutlined />,
  promptText: project.projectName,
  payload: { projectLocalPath: project.projectLocalPath },
}
```

## Inputbar 读取 workspace token

`getSerializedDraft` 已返回 tokens 数组。Inputbar 在发送消息时，从 tokens 中查找 `kind === 'workspace'` 的 token，取其 `payload.projectLocalPath` 作为 cwd 传递给后端。

## 集成策略

本功能必须实际接入 AI 对话业务流程，而非独立实现。

### 集成点

| 集成点 | 目标组件 | 验证方式 |
|--------|---------|---------|
| `$` 触发源注册 | `suggestionExtension.ts` 的 `createDefaultSuggestionSources` | grep 确认 `composer-dollar-suggestion` 存在于 sources 数组中 |
| QuickPanelItem kind 扩展 | `QuickPanel.tsx` 的 `kind` 联合类型 | typecheck 通过，`'workspace'` 在类型定义中 |
| cwd 传递 | `Inputbar.tsx` 的 `onSend` 回调 | 审查确认 `payload.projectLocalPath` 被传递给 `sessionSettings.cwd` |
| 后端接收 | 消息发送接口 | 端到端测试：选中项目 → 发送消息 → 后端日志确认 cwd 正确 |

### 集成验证步骤

1. 实现完成后，执行 `rg 'composer-dollar-suggestion' src/renderer/src/` 确认注册存在
2. 执行 `rg 'workspace' src/renderer/src/components/ai/shared/Messages/Inputbar/composer/quickPanel/QuickPanel.tsx` 确认 kind 扩展
3. 手动测试：输入 `$` → 弹出项目列表 → 选中 → chip 显示 → 发送消息 → 后端 cwd 正确