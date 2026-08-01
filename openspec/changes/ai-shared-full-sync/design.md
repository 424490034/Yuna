---
pulse_change: ai-shared-full-sync
role: technical-design
canonical_spec: openspec
---

# AI Shared 全面同步 — 技术设计

## 1. 架构概览

本变更将 Cherry Studio 的 Composer 工具运行时、工具栏系统、输入增强、消息渲染增强、Agent 工具渲染、后端支撑等 48 项功能完整迁移至 yuan-platform。

```
┌─────────────────────────────────────────────────────────────────┐
│ Layer 1: Composer 工具运行时                                      │
│   ComposerToolRuntimeProvider → ComposerToolRuntimeHost           │
│   → ComposerToolDerivedStateProvider → ComposerToolLauncherController│
│   → ComposerTokenReconcile                                       │
├─────────────────────────────────────────────────────────────────┤
│ Layer 2: Composer 表面 + 工具栏                                   │
│   ComposerSurface → ComposerCore → ComposerToolbarShortcuts       │
│   → ComposerToolMenuControls → ComposerBelowControls              │
├─────────────────────────────────────────────────────────────────┤
│ Layer 3: 输入增强                                                 │
│   useInputHistory → useFollowupQueue → chatDraftCache             │
│   → MessageEditingContext → ComposerSpeedControl                  │
├─────────────────────────────────────────────────────────────────┤
│ Layer 4: 消息渲染增强                                             │
│   MessageFrame → MessageTokens → CitationsList → MessageGroup     │
├─────────────────────────────────────────────────────────────────┤
│ Layer 5: Agent 工具渲染增强                                       │
│   AskUserQuestionCard → AgentToolCallCard → AgentToolDisclosure   │
│   → AgentFileDiffRenderer → ReportArtifacts → WorkflowTool        │
│   → StructuredAgentTool → GenericTools → MessageMetaTool          │
├─────────────────────────────────────────────────────────────────┤
│ Layer 6: 后端支撑 (nodeServer)                                    │
│   draftCache → inputHistory → messageEdit → toolbarConfig         │
│   → quickPhrases → 统一错误处理 + 数据校验 + 事务管理              │
└─────────────────────────────────────────────────────────────────┘
```

## 2. 模块详细设计

### 2.1 Composer 工具运行时系统

**迁移源**：`d:\code\cherry-studio\src\renderer\components\composer\ComposerToolRuntime.tsx`

**目标位置**：`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/toolRuntime/`

**核心组件**：

```typescript
// ComposerToolRuntimeProvider — 工具状态管理
interface ComposerToolRuntimeProviderProps {
  children: React.ReactNode;
}

// ComposerToolRuntimeHost — 根据 scope/assistant/model 渲染工具
interface ComposerToolRuntimeHostProps {
  scope: 'composer' | 'agent';
}

// ComposerToolDerivedStateProvider — 派生状态
interface ComposerToolDerivedStateProviderProps {
  children: React.ReactNode;
}

// ComposerToolLauncherController — 工具启动器注册和调度
interface ComposerToolLauncherController {
  register(launcher: ComposerToolLauncher): void;
  unregister(id: string): void;
  getBySource(source: 'popover' | 'root-panel'): ComposerToolLauncher[];
  dispatch(action: ToolLauncherAction): void;
}

// ComposerTokenReconcile — 编辑器 token 与工具状态双向同步
interface ComposerTokenReconcile {
  reconcileTokens(editor: Editor, tokens: ComposerToken[]): void;
  removeDuplicateTokens(tokens: ComposerToken[]): ComposerToken[];
  trimExcessTokens(tokens: ComposerToken[], max: number): ComposerToken[];
}
```

### 2.2 Composer 表面 + 工具栏系统

**迁移源**：`d:\code\cherry-studio\src\renderer\components\composer\ComposerSurface.tsx`

**目标位置**：`src/renderer/src/components/ai/shared/Messages/Inputbar/composer/surface/`

```typescript
// ComposerSurface — 统一表面组件
interface ComposerSurfaceProps {
  children: React.ReactNode;
  toolbarSlot?: React.ReactNode;
  belowSlot?: React.ReactNode;
}

// ComposerCore — 覆盖层和焦点管理
interface ComposerCoreProps {
  editor: Editor;
  onFocusChange?: (focused: boolean) => void;
}

// ComposerToolbarShortcuts — 可固定工具栏
interface ComposerToolbarShortcutsProps {
  pinnedIds: string[];
  onPinnedChange: (ids: string[]) => void;
}

// ComposerToolMenuControls — 溢出菜单
interface ComposerToolMenuControlsProps {
  tools: ComposerToolLauncher[];
}

// useComposerToolbarPinnedTools — 固定工具持久化
function useComposerToolbarPinnedTools(): {
  pinnedIds: string[];
  togglePin: (id: string) => void;
  setPinned: (ids: string[]) => void;
};
```

### 2.3 输入增强

#### 2.3.1 输入历史导航

**迁移源**：`d:\code\cherry-studio\src\renderer\components\composer\useInputHistory.ts`

```typescript
// useInputHistory — 上下箭头浏览已发送消息
function useInputHistory(topicId: string): {
  navigateUp: () => void;      // 上一条消息
  navigateDown: () => void;    // 下一条消息
  restoreCurrent: () => void;  // 恢复到当前编辑内容
  currentIndex: number;
  historyLength: number;
};

// 后端端点
// GET /ai/messages/history?topicId=xxx&limit=50
// Response: { messages: Array<{ id, text, tokens }> }
```

#### 2.3.2 消息排队/Followup

**迁移源**：`d:\code\cherry-studio\src\renderer\components\composer\useFollowupQueue.ts`

```typescript
// useFollowupQueue — 流式输出期间消息排队
function useFollowupQueue(): {
  queue: QueuedMessage[];
  enqueue: (message: SendMessagePayload) => void;
  dequeue: () => QueuedMessage | undefined;
  isStreaming: boolean;
  setStreaming: (v: boolean) => void;
};

// QueuedFollowupsDock — 排队消息 Dock UI
interface QueuedFollowupsDockProps {
  queue: QueuedMessage[];
  onCancel: (id: string) => void;
}
```

#### 2.3.3 草稿持久化

```typescript
// chatDraftCache — 全局草稿缓存
const chatDraftCache = {
  save(topicId: string, draft: ComposerSerializedDraft): Promise<void>,
  load(topicId: string): Promise<ComposerSerializedDraft | null>,
  remove(topicId: string): Promise<void>,
};

// 后端端点
// POST /ai/draft/save { topicId, draft: { text, tokens } }
// GET /ai/draft/load?topicId=xxx
// DELETE /ai/draft/remove?topicId=xxx
```

#### 2.3.4 消息编辑系统

```typescript
// MessageEditingContext — 编辑状态管理
interface MessageEditingContextValue {
  editingMessageId: string | null;
  editingContent: string;
  startEditing: (messageId: string, content: string) => void;
  stopEditing: () => void;
  saveEdit: (newContent: string) => Promise<void>;
  forkAndResend: (messageId: string) => Promise<void>;
}

// 后端端点
// POST /ai/messages/edit { messageId, newContent, topicId }
// POST /ai/messages/fork { messageId, topicId }
```

#### 2.3.5 速度控制

```typescript
// ComposerSpeedControl — 推理力度和快速模式
interface ComposerSpeedControlProps {
  reasoningEffort: 'low' | 'medium' | 'high';
  onReasoningEffortChange: (effort: 'low' | 'medium' | 'high') => void;
  fastMode: boolean;
  onFastModeChange: (enabled: boolean) => void;
  isReasoningModel: boolean;
}
```

### 2.4 消息渲染增强

#### 2.4.1 MessageFrame

```typescript
// 富消息框架（头像+内容+菜单）
interface MessageFrameProps {
  message: Message;
  children: React.ReactNode;
  avatar?: React.ReactNode;
  header?: React.ReactNode;
  footer?: React.ReactNode;
  menuBar?: React.ReactNode;
}
```

#### 2.4.2 MessageTokens

```typescript
// Token 使用详情 hover card
interface MessageTokensProps {
  inputTokens: number;
  outputTokens: number;
  throughput?: number; // tokens/s
}
```

#### 2.4.3 CitationsList

```typescript
// 引用/来源展示
interface CitationsListProps {
  citations: Array<{
    url: string;
    title: string;
    snippet?: string;
  }>;
}
```

#### 2.4.4 MessageGroup

```typescript
// 消息分组
interface MessageGroupProps {
  messages: Message[];
  renderMessage: (msg: Message) => React.ReactNode;
}
```

### 2.5 Agent 工具渲染增强

**迁移源**：`d:\code\cherry-studio\src\renderer\components\chat\messages\tools\agent\`

**目标位置**：`src/renderer/src/components/ai/shared/Messages/components/ToolRenderers/`

新增 10 个组件，注册到 `toolRendererRegistry`：

| 组件 | 功能 |
|------|------|
| `AskUserQuestionCard` | 向用户提问的交互卡片 |
| `AgentToolCallCard` | 工具调用卡片（名称+参数+结果） |
| `AgentToolDisclosure` | 工具详情折叠展开 |
| `AgentFileDiffRenderer` | 文件差异可视化 |
| `ReportArtifacts` | 报告产物渲染 |
| `WorkflowTool` | 工作流工具渲染 |
| `StructuredAgentTool` | 结构化 Agent 工具输出 |
| `GenericTools` | 通用工具渲染回退 |
| `WebSearchToolRenderer` (agent) | Agent 搜索工具渲染 |
| `MessageMetaTool` | 元工具渲染 |

### 2.6 后端设计

#### 2.6.1 统一数据格式

```typescript
// 所有 API 响应统一格式
interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
    details?: unknown;
  };
}

// 所有 API 请求统一校验
interface ValidatedRequest<T> {
  valid: boolean;
  data?: T;
  errors?: Array<{ field: string; message: string }>;
}
```

#### 2.6.2 错误处理 + 事务管理

```typescript
// 统一错误处理装饰器
function withErrorHandler<T>(handler: (req: Request) => Promise<T>) {
  return async (req: Request, res: Response) => {
    try {
      const result = await handler(req);
      res.json({ success: true, data: result });
    } catch (error) {
      aiLogger.error('API Error:', error);
      res.json({
        success: false,
        error: {
          code: error.code || 'INTERNAL_ERROR',
          message: error.message || 'Internal server error',
        },
      });
    }
  };
}

// 数据校验
function validateRequest<T>(body: unknown, schema: z.ZodSchema<T>): ValidatedRequest<T> {
  const result = schema.safeParse(body);
  if (result.success) {
    return { valid: true, data: result.data };
  }
  return {
    valid: false,
    errors: result.error.errors.map(e => ({
      field: e.path.join('.'),
      message: e.message,
    })),
  };
}
```

#### 2.6.3 端点设计

**草稿缓存**：
```typescript
// POST /ai/draft/save
// Request: { topicId: string, draft: { text: string, tokens: ComposerSerializedToken[] } }
// Response: { success: true }

// GET /ai/draft/load?topicId=xxx
// Response: { success: true, data: { text: string, tokens: ComposerSerializedToken[] } | null }
```

**输入历史**：
```typescript
// GET /ai/messages/history?topicId=xxx&limit=50
// Response: { success: true, data: Array<{ id, text, tokens, createdAt }> }
```

**消息编辑**：
```typescript
// POST /ai/messages/edit
// Request: { messageId: string, newContent: string, topicId: string }
// Response: { success: true, data: { id: string, content: string } }

// POST /ai/messages/fork
// Request: { messageId: string, topicId: string }
// Response: { success: true, data: { newMessageId: string } }
```

**工具栏配置**：
```typescript
// POST /ai/toolbar/config
// Request: { topicId: string, pinnedIds: string[] }
// Response: { success: true }

// GET /ai/toolbar/config?topicId=xxx
// Response: { success: true, data: { pinnedIds: string[] } }
```

**快捷短语**：
```typescript
// GET /ai/quick-phrases
// Response: { success: true, data: Array<{ id, label, text }> }

// POST /ai/quick-phrases
// Request: { label: string, text: string }
// Response: { success: true, data: { id, label, text } }
```

## 3. 文件变更清单

### 新增文件（前端）

| 文件 | 说明 |
|------|------|
| `composer/toolRuntime/ComposerToolRuntimeProvider.tsx` | 工具状态管理 Provider |
| `composer/toolRuntime/ComposerToolRuntimeHost.tsx` | 工具运行时渲染宿主 |
| `composer/toolRuntime/ComposerToolDerivedStateProvider.tsx` | 派生状态 Provider |
| `composer/toolRuntime/ComposerToolLauncherController.ts` | 工具启动器注册和调度 |
| `composer/toolRuntime/ComposerTokenReconcile.ts` | Token 双向同步 |
| `composer/toolRuntime/types.ts` | 工具运行时类型 |
| `composer/surface/ComposerSurface.tsx` | 统一表面组件 |
| `composer/surface/ComposerCore.tsx` | 覆盖层和焦点管理 |
| `composer/toolbar/ComposerToolbarShortcuts.tsx` | 可固定工具栏 |
| `composer/toolbar/ComposerToolMenuControls.tsx` | 溢出菜单 |
| `composer/toolbar/ComposerBelowControls.tsx` | 下方控制区域 |
| `composer/toolbar/useComposerToolbarPinnedTools.ts` | 固定工具 hook |
| `composer/tools/quickPhrasesTool.tsx` | 快捷短语工具 |
| `composer/tools/slashCommandsTool.tsx` | 斜杠命令工具 |
| `composer/tools/ComposerToolProvider.tsx` | 工具 Provider |
| `composer/plugins/useInputHistory.ts` | 输入历史导航 |
| `composer/plugins/useFollowupQueue.ts` | 消息排队 |
| `composer/plugins/QueuedFollowupsDock.tsx` | 排队 Dock |
| `composer/plugins/chatDraftCache.ts` | 草稿缓存 |
| `composer/plugins/MessageEditingContext.tsx` | 编辑上下文 |
| `composer/plugins/ComposerSpeedControl.tsx` | 速度控制 |
| `composer/plugins/useComposerQuoteInsertion.ts` | 引用插入 |
| `composer/plugins/useComposerFileCapabilities.ts` | 文件能力检测 |
| `composer/plugins/useComposerKnowledgeBaseScope.ts` | 知识库作用域 |
| `components/MessageFrame/MessageFrame.tsx` | 消息框架 |
| `components/MessageTokens/MessageTokens.tsx` | Token 显示 |
| `components/CitationsList/CitationsList.tsx` | 引用列表 |
| `components/MessageGroup/MessageGroup.tsx` | 消息分组 |
| `components/ToolRenderers/AskUserQuestionCard.tsx` | 提问卡片 |
| `components/ToolRenderers/AgentToolCallCard.tsx` | 工具调用卡片 |
| `components/ToolRenderers/AgentToolDisclosure.tsx` | 工具详情折叠 |
| `components/ToolRenderers/AgentFileDiffRenderer.tsx` | 文件差异 |
| `components/ToolRenderers/ReportArtifacts.tsx` | 报告产物 |
| `components/ToolRenderers/WorkflowToolRenderer.tsx` | 工作流工具 |
| `components/ToolRenderers/StructuredAgentToolRenderer.tsx` | 结构化工具 |
| `components/ToolRenderers/GenericToolsRenderer.tsx` | 通用工具 |
| `components/ToolRenderers/WebSearchToolRenderer.tsx` | Agent 搜索 |
| `components/ToolRenderers/MessageMetaToolRenderer.tsx` | 元工具 |

### 新增文件（后端）

| 文件 | 说明 |
|------|------|
| `server/ai/draftCache.ts` | 草稿缓存端点 |
| `server/ai/inputHistory.ts` | 输入历史端点 |
| `server/ai/messageEdit.ts` | 消息编辑端点 |
| `server/ai/toolbarConfig.ts` | 工具栏配置端点 |
| `server/ai/quickPhrases.ts` | 快捷短语端点 |
| `server/ai/sync/errorHandler.ts` | 统一错误处理器 |
| `server/ai/sync/storage.ts` | 数据存储抽象层 |
| `server/ai/sync/transaction.ts` | 事务管理器 |
| `server/ai/sync/schemas.ts` | 后端 Zod 校验 schemas |

### 新增文件（前端同步基础设施）

| 文件 | 说明 |
|------|------|
| `sync/types.ts` | 同步协议类型定义 |
| `sync/validation.ts` | 前端数据校验框架 |
| `sync/useSyncOperation.ts` | 状态反馈系统 |
| `sync/useBidirectionalSync.ts` | 实时双向同步 hook |

### 新增文件（测试）

| 文件 | 说明 |
|------|------|
| `sync/__tests__/validation.test.ts` | 前端校验单元测试 |
| `sync/__tests__/useSyncOperation.test.ts` | 状态反馈测试 |
| `sync/__tests__/useBidirectionalSync.test.ts` | 双向同步测试 |
| `sync/__tests__/syncIntegration.test.ts` | 端到端集成测试（7 个场景） |
| `server/ai/sync/__tests__/errorHandler.test.ts` | 错误处理测试 |
| `server/ai/sync/__tests__/storage.test.ts` | 存储抽象层测试 |
| `server/ai/sync/__tests__/transaction.test.ts` | 事务管理器测试 |

### 修改文件

| 文件 | 变更 |
|------|------|
| `Inputbar/Inputbar.tsx` | 集成 ComposerSurface、ToolRuntime |
| `Inputbar/composer/useComposerEditor.ts` | 集成输入历史 hook |
| `Messages/components/ToolRenderers/toolRendererRegistry.ts` | 注册 10 个新渲染器 |
| `Messages/components/XMessageList/XMessageList.tsx` | 集成 MessageGroup |
| `Messages/components/XBubble/XBubble.tsx` | 集成 MessageFrame |
| `consts/request.ts` | 添加新端点 URL |
| `nodeServer/router/index.ts` | 注册新路由 |
| `nodeServer/consts/router.ts` | 添加路由常量 |

### 2.7 前后端协同同步机制（核心基础设施）

#### 2.7.1 统一数据格式与交互协议

所有前后端通信遵循统一的 `ApiResponse` 协议，前端通过 `useRequest` hook 调用，后端通过 `withErrorHandler` 装饰器统一处理。

```
┌──────────────────────────────────────────────────────────────────────┐
│                        交互协议层                                      │
│  Request:  { method: 'POST', url: NodeIPCServerUrl.XXX, body: T }    │
│  Response: { success: boolean, data?: R, error?: ApiError }          │
│  Error:    { code: string, message: string, details?: unknown }      │
├──────────────────────────────────────────────────────────────────────┤
│                        数据校验层                                      │
│  Frontend: Zod schema → validateBeforeSubmit() → 阻断非法数据         │
│  Backend:  Zod schema → validateRequest() → 400 拒绝非法数据          │
├──────────────────────────────────────────────────────────────────────┤
│                        状态反馈层                                      │
│  Frontend: loading → success/error → toast/notification               │
│  Backend:  requestId → timing log → error trace                      │
└──────────────────────────────────────────────────────────────────────┘
```

#### 2.7.2 前端数据收集与校验

```typescript
// 统一校验框架 — 所有提交数据必经此层
// 文件: src/renderer/src/components/ai/shared/sync/validation.ts

import { z } from 'zod';

// 草稿数据校验
const draftSchema = z.object({
  topicId: z.string().min(1, '话题ID不能为空'),
  draft: z.object({
    text: z.string().max(100000, '文本过长'),
    tokens: z.array(z.object({
      id: z.string(),
      kind: z.enum(['file', 'model', 'knowledge', 'command', 'reference']),
      label: z.string().max(200),
      promptText: z.string().max(50000),
      payload: z.record(z.unknown()).optional(),
    })).max(100, 'Token数量超限'),
  }),
});

// 消息编辑校验
const messageEditSchema = z.object({
  messageId: z.string().min(1),
  newContent: z.string().min(1, '内容不能为空').max(100000),
  topicId: z.string().min(1),
});

// 工具栏配置校验
const toolbarConfigSchema = z.object({
  topicId: z.string().min(1),
  pinnedIds: z.array(z.string()).max(20, '固定工具数量超限'),
});

// 快捷短语校验
const quickPhraseSchema = z.object({
  label: z.string().min(1).max(50),
  text: z.string().min(1).max(5000),
});

// 前端校验 Hook
function useValidatedSubmit<T>(
  schema: z.ZodSchema<T>,
  onSubmit: (data: T) => Promise<void>,
): {
  submit: (data: unknown) => Promise<void>;
  errors: Array<{ field: string; message: string }>;
  isValidating: boolean;
  validationError: string | null;
};
```

#### 2.7.3 前端状态反馈系统

```typescript
// 统一状态反馈 — 所有异步操作必经此层
// 文件: src/renderer/src/components/ai/shared/sync/useSyncOperation.ts

interface SyncOperationState<T> {
  status: 'idle' | 'loading' | 'success' | 'error';
  data: T | null;
  error: string | null;
  progress?: number; // 0-100
}

function useSyncOperation<T, Args extends unknown[]>(
  operation: (...args: Args) => Promise<T>,
  options?: {
    onSuccess?: (data: T) => void;
    onError?: (error: Error) => void;
    successMessage?: string;
    errorMessage?: string;
    showToast?: boolean;
  },
): {
  execute: (...args: Args) => Promise<T | null>;
  state: SyncOperationState<T>;
  reset: () => void;
};

// 使用示例
const draftSync = useSyncOperation(
  (topicId: string, draft: Draft) => chatDraftCache.save(topicId, draft),
  {
    successMessage: '草稿已保存',
    errorMessage: '草稿保存失败',
    showToast: false, // 草稿静默保存
  },
);
```

#### 2.7.4 后端统一错误处理与事务管理

```typescript
// 文件: src/main/utils/nodeServer/server/ai/sync/errorHandler.ts

// 错误码枚举
enum SyncErrorCode {
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  NOT_FOUND = 'NOT_FOUND',
  CONFLICT = 'CONFLICT',
  STORAGE_ERROR = 'STORAGE_ERROR',
  TIMEOUT = 'TIMEOUT',
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}

// 统一错误处理器
class SyncErrorHandler {
  // 包装 handler，自动捕获异常
  static wrap<T>(handler: (req: Request) => Promise<T>) {
    return async (req: Request, res: Response) => {
      const requestId = this.generateRequestId();
      const startTime = Date.now();
      try {
        const result = await handler(req);
        aiLogger.debug(`[${requestId}] Request completed in ${Date.now() - startTime}ms`);
        res.json({ success: true, data: result, requestId });
      } catch (error) {
        aiLogger.error(`[${requestId}] Request failed:`, error);
        res.json({
          success: false,
          requestId,
          error: {
            code: error.code || SyncErrorCode.INTERNAL_ERROR,
            message: error.message || '服务器内部错误',
            details: process.env.NODE_ENV === 'development' ? error.stack : undefined,
          },
        });
      }
    };
  }

  // 数据校验中间件
  static validate<T>(schema: z.ZodSchema<T>, body: unknown): T {
    const result = schema.safeParse(body);
    if (!result.success) {
      const error = new Error('数据校验失败');
      (error as any).code = SyncErrorCode.VALIDATION_ERROR;
      (error as any).details = result.error.errors.map(e => ({
        field: e.path.join('.'),
        message: e.message,
      }));
      throw error;
    }
    return result.data;
  }

  private static generateRequestId(): string {
    return `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
}
```

#### 2.7.5 后端数据存储抽象层

```typescript
// 文件: src/main/utils/nodeServer/server/ai/sync/storage.ts

// 统一存储接口 — 支持多种存储后端
interface ISyncStorage {
  get<T>(key: string): Promise<T | null>;
  set<T>(key: string, value: T, ttl?: number): Promise<void>;
  delete(key: string): Promise<void>;
  has(key: string): Promise<boolean>;
  keys(pattern: string): Promise<string[]>;
}

// 内存存储实现（开发环境）
class MemorySyncStorage implements ISyncStorage {
  private store = new Map<string, { value: unknown; expiresAt?: number }>();

  async get<T>(key: string): Promise<T | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttl?: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: ttl ? Date.now() + ttl : undefined,
    });
  }

  async delete(key: string): Promise<void> {
    this.store.delete(key);
  }

  async has(key: string): Promise<boolean> {
    return this.store.has(key);
  }

  async keys(pattern: string): Promise<string[]> {
    const regex = new RegExp(pattern.replace(/\*/g, '.*'));
    return Array.from(this.store.keys()).filter(k => regex.test(k));
  }
}

// 文件存储实现（生产环境）
class FileSyncStorage implements ISyncStorage {
  private basePath: string;

  constructor(basePath: string) {
    this.basePath = basePath;
  }

  async get<T>(key: string): Promise<T | null> {
    const filePath = path.join(this.basePath, `${key}.json`);
    try {
      const data = await fs.readFile(filePath, 'utf-8');
      const entry = JSON.parse(data);
      if (entry.expiresAt && Date.now() > entry.expiresAt) {
        await fs.unlink(filePath).catch(() => {});
        return null;
      }
      return entry.value as T;
    } catch {
      return null;
    }
  }

  async set<T>(key: string, value: T, ttl?: number): Promise<void> {
    const filePath = path.join(this.basePath, `${key}.json`);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, JSON.stringify({
      value,
      expiresAt: ttl ? Date.now() + ttl : undefined,
      updatedAt: new Date().toISOString(),
    }));
  }

  async delete(key: string): Promise<void> {
    const filePath = path.join(this.basePath, `${key}.json`);
    await fs.unlink(filePath).catch(() => {});
  }

  async has(key: string): Promise<boolean> {
    return (await this.get(key)) !== null;
  }

  async keys(pattern: string): Promise<string[]> {
    // 简单实现：glob 匹配
    const files = await fs.readdir(this.basePath, { withFileTypes: true });
    const regex = new RegExp(pattern.replace(/\*/g, '.*'));
    return files
      .filter(f => f.isFile() && f.name.endsWith('.json') && regex.test(f.name))
      .map(f => f.name.replace('.json', ''));
  }
}

// 存储工厂
function createSyncStorage(): ISyncStorage {
  const dataPath = path.join(process.env.APPDATA || '', 'yuan-platform', 'sync-data');
  return new FileSyncStorage(dataPath);
}
```

#### 2.7.6 事务回滚机制

```typescript
// 文件: src/main/utils/nodeServer/server/ai/sync/transaction.ts

// 事务步骤定义
interface TransactionStep<TContext> {
  name: string;
  execute: (ctx: TContext) => Promise<void>;
  rollback: (ctx: TContext) => Promise<void>;
}

// 事务管理器
class TransactionManager<TContext> {
  private steps: TransactionStep<TContext>[] = [];
  private executedSteps: TransactionStep<TContext>[] = [];

  addStep(step: TransactionStep<TContext>): this {
    this.steps.push(step);
    return this;
  }

  async execute(context: TContext): Promise<void> {
    this.executedSteps = [];
    try {
      for (const step of this.steps) {
        await step.execute(context);
        this.executedSteps.push(step);
      }
    } catch (error) {
      // 逆序回滚
      aiLogger.error(`Transaction failed at step "${this.executedSteps[this.executedSteps.length - 1]?.name}", rolling back...`);
      for (const step of this.executedSteps.reverse()) {
        try {
          await step.rollback(context);
        } catch (rollbackError) {
          aiLogger.error(`Rollback failed for step "${step.name}":`, rollbackError);
        }
      }
      throw error;
    }
  }
}

// 使用示例：消息编辑事务
async function editMessageWithTransaction(
  messageId: string,
  newContent: string,
  topicId: string,
): Promise<void> {
  const storage = createSyncStorage();
  const oldContent = await storage.get<string>(`message:${messageId}:content`);

  const transaction = new TransactionManager<{ messageId: string; newContent: string; oldContent: string | null }>()
    .addStep({
      name: 'backup-old-content',
      execute: async (ctx) => {
        ctx.oldContent = await storage.get<string>(`message:${messageId}:content`);
      },
      rollback: async () => {}, // 读取操作无需回滚
    })
    .addStep({
      name: 'save-new-content',
      execute: async (ctx) => {
        await storage.set(`message:${messageId}:content`, ctx.newContent);
      },
      rollback: async (ctx) => {
        if (ctx.oldContent !== null) {
          await storage.set(`message:${messageId}:content`, ctx.oldContent);
        }
      },
    })
    .addStep({
      name: 'update-topic-index',
      execute: async (ctx) => {
        const index = await storage.get<string[]>(`topic:${topicId}:messages`) || [];
        if (!index.includes(messageId)) {
          index.push(messageId);
          await storage.set(`topic:${topicId}:messages`, index);
        }
      },
      rollback: async (ctx) => {
        // 从索引中移除（如果之前不存在）
        const index = await storage.get<string[]>(`topic:${topicId}:messages`) || [];
        await storage.set(`topic:${topicId}:messages`, index.filter(id => id !== messageId));
      },
    });

  await transaction.execute({ messageId, newContent, oldContent: null });
}
```

#### 2.7.7 实时双向同步机制

```typescript
// 文件: src/renderer/src/components/ai/shared/sync/useBidirectionalSync.ts

// 双向同步状态
interface BidirectionalSyncState<T> {
  local: T;
  remote: T | null;
  lastSyncedAt: number | null;
  isDirty: boolean;
  isSyncing: boolean;
  conflict: { local: T; remote: T } | null;
}

// 双向同步 Hook
function useBidirectionalSync<T>(
  key: string,
  initialValue: T,
  options: {
    loadRemote: (key: string) => Promise<T | null>;
    saveRemote: (key: string, value: T) => Promise<void>;
    debounceMs?: number; // 防抖间隔，默认 500ms
    compare?: (a: T, b: T) => boolean; // 自定义比较
    onConflict?: (local: T, remote: T) => T; // 冲突解决
  },
): {
  value: T;
  setValue: (value: T | ((prev: T) => T)) => void;
  state: BidirectionalSyncState<T>;
  forceSync: () => Promise<void>;
  resolveConflict: (resolved: T) => void;
};

// 草稿双向同步示例
const draftSync = useBidirectionalSync(
  `draft:${topicId}`,
  { text: '', tokens: [] },
  {
    loadRemote: (key) => chatDraftCache.load(topicId),
    saveRemote: (key, value) => chatDraftCache.save(topicId, value),
    debounceMs: 1000,
    onConflict: (local, remote) => {
      // 以最后修改时间为准
      return (local as any).updatedAt > (remote as any).updatedAt ? local : remote;
    },
  },
);
```

#### 2.7.8 端到端测试框架

```typescript
// 文件: src/renderer/src/components/ai/shared/sync/__tests__/syncIntegration.test.ts

describe('前后端协同同步集成测试', () => {
  describe('草稿缓存同步', () => {
    it('保存草稿 → 后端存储 → 加载验证', async () => {});
    it('并发保存 → 最后一次写入生效', async () => {});
    it('存储失败 → 返回错误码 → 前端显示错误', async () => {});
    it('TTL 过期 → 自动清理 → 加载返回 null', async () => {});
  });

  describe('输入历史同步', () => {
    it('请求历史 → 返回最近消息列表', async () => {});
    it('空话题 → 返回空列表', async () => {});
    it('超大数据量 → 分页返回', async () => {});
  });

  describe('消息编辑同步', () => {
    it('编辑消息 → 保存 → 验证内容更新', async () => {});
    it('事务回滚 → 保存失败 → 恢复原始内容', async () => {});
    it('Fork 重发 → 创建新消息 → 不修改原始消息', async () => {});
  });

  describe('工具栏配置同步', () => {
    it('保存配置 → 持久化 → 重新加载一致', async () => {});
    it('无效配置 → 校验失败 → 返回错误', async () => {});
  });

  describe('快捷短语同步', () => {
    it('创建短语 → 保存 → 列表包含新短语', async () => {});
    it('重复创建 → 返回冲突错误', async () => {});
    it('删除短语 → 校验 → 列表不再包含', async () => {});
  });

  describe('错误处理', () => {
    it('网络断开 → 请求超时 → 前端显示重试提示', async () => {});
    it('存储满 → 写入失败 → 返回 STORAGE_ERROR', async () => {});
    it('数据校验失败 → 返回 VALIDATION_ERROR → 前端显示字段错误', async () => {});
  });

  describe('状态反馈', () => {
    it('操作进行中 → loading=true → 按钮禁用', async () => {});
    it('操作成功 → success toast → 数据更新', async () => {});
    it('操作失败 → error toast → 数据不变', async () => {});
  });
});
```

## 4. 测试策略

### 前端单元测试
- 每个新组件和 hook 的单元测试
- ToolRuntime 状态管理测试
- TokenReconcile 同步逻辑测试

### 后端单元测试
- 每个端点 handler 的单元测试
- 数据校验逻辑测试
- 错误处理测试

### 集成测试
- 端到端输入流程测试
- 草稿缓存读写测试
- 消息编辑流程测试
- 工具栏配置持久化测试

## 5. 风险与缓解

| 风险 | 缓解 |
|------|------|
| ComposerToolRuntime 架构复杂 | 严格按 cherry-studio 源码迁移，不重新设计 |
| 后端端点与现有数据模型不兼容 | 先分析现有数据模型，设计适配层 |
| 48 项功能量大容易遗漏 | 每个 Phase 完成后对照报告验证 |
| 与现有 Inputbar 集成冲突 | 渐进式替换，保持向后兼容 |