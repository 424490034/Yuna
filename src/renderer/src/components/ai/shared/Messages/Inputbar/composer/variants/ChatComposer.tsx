// info Chat Composer 主组件
// info 参考 ChatComposer.tsx 适配
// info 集成 ComposerSurface、ComposerToolRuntime、ChatConversationControls、
// info ComposerToolbarControls、ComposerSpeedControl、ComposerToolbarShortcuts 等子组件
// info 提供聊天场景的完整输入体验：草稿缓存、输入历史、引用插入、文件能力、知识库范围等

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Cable, Eraser, ListChecks, MessageSquare, Shield } from 'lucide-react';

// info 现有 yuan-platform 模块
import ComposerSurface, {
  type ComposerSurfaceActions,
} from '../ComposerSurface';
import {
  ComposerPinnedToolsProvider,
  ComposerToolDerivedStateProvider,
  ComposerToolRuntimeHost,
  ComposerToolRuntimeProvider,
  launcherToQuickPanelItem,
  useComposerTokenReconcile,
  useComposerToolDispatch,
  useComposerToolLauncherController,
  useComposerToolLauncherVersion,
  useComposerToolState,
} from '../ComposerToolRuntime';
import type {
  ComposerAttachment as RuntimeComposerAttachment,
  Model as RuntimeModel,
  KnowledgeBase as RuntimeKnowledgeBase,
} from '../toolRuntime/ComposerToolRuntimeProvider';
import { ComposerPanelSymbol, getQuickPanelSearchAliases } from '../quickPanel';
import type {
  QuickPanelListItem,
  QuickPanelInputAdapter,
} from '../quickPanel/types';
import { buildKnowledgeItemsFromOptions } from '../quickPanel/knowledgeBaseSource';
import {
  createDefaultSuggestionSources,
  type ComposerSuggestionSource,
} from '../suggestionExtension';
import type {
  ComposerDraftToken,
  ComposerSerializedDraft,
  ComposerSerializedToken,
} from '../types';
import { getComposerToolConfig } from '../toolRuntime/registry';
import type { ComposerToolScope } from '../toolRuntime/types';
import type { FileUIPart } from '../../types';

// info 共享组件
import {
  ChatConversationControls,
  type AssistantOption,
  type ChatConversationControlsProps,
} from './chat/ChatConversationControls';
import {
  type ChatComposerDraftCache,
  readChatDraftCache,
  writeChatDraftCache,
} from './chat/chatDraftCache';
import {
  type CherryMessagePart,
  createEditableMessageDraft,
  getEditableKnowledgeBases,
} from './chat/messageEditingDraft';
import { useChatMentionedModels } from './chat/useChatMentionedModels';
import {
  chatComposerTokenId,
  fileToComposerToken,
  getComposerTokenIds,
  knowledgeBaseToComposerToken,
} from './chatComposerTokens';
import {
  COMPOSER_TOOLBAR_CLASS,
  ComposerBelowControls,
  ComposerToolbarControls,
  ComposerToolMenuControls,
} from './shared/ComposerControlScaffolding';
import {
  type AddNewTopicPayload,
  emptyActions,
  type ProviderActionHandlers,
} from './shared/composerProviderActions';
import {
  buildComposerQueuedPayload,
  getComposerHistoryText,
  hasUnsyncedComposerAttachments,
} from './shared/composerQueuedPayload';
import { useComposerQuoteInsertion } from './shared/composerQuote';
import {
  ComposerSpeedControl,
  resolveComposerReasoningEffort,
} from './shared/ComposerSpeedControl';
import type { ComposerToolbarCustomTool } from './shared/ComposerToolbarShortcuts';
import { ComposerToolbarShortcuts } from './shared/ComposerToolbarShortcuts';
import { useComposerFileCapabilities } from './shared/useComposerFileCapabilities';
import { useComposerKnowledgeBaseScope } from './shared/useComposerKnowledgeBaseScope';
import { useComposerToolbarPinnedTools } from './shared/useComposerToolbarPinnedTools';
import { useEntityReferenceMentionSource } from './shared/useEntityReferenceMentionSource';
import { useLatest } from './shared/useLatest';

// info 非共享模块
import { type FollowupQueueItem, useFollowupQueue } from '../useFollowupQueue';
import { useInputHistory } from '../useInputHistory';
import type { InputHistoryDirection } from '../inputHistoryNavigation';
import { QueuedFollowupsDock } from '../QueuedFollowupsDock';
import { FileSupportTags } from '../../FileSupportTags';

// info Adapter 模块（yuan-platform 适配层）
import { logger } from '../adapter';
import { toast } from '../adapter';
import { EventEmitter } from '../adapter';
import { useIsActiveTab } from '../adapter';
import { ConversationTopBarPortal } from '../adapter';
import { useConversationTopBarPortalLayout } from '../adapter';
import { NewConversationIcon } from '../adapter';
import { ResourceEditDialogEventHost } from '../adapter';
import { useActiveComposerOverride } from '../ComposerContext';
import { useModels } from '../adapter';
import { useProviders } from '../adapter';
import { useKnowledgeBases } from '../adapter';
import { useCache } from '../adapter';
import { usePreference } from '../adapter';
import { useTopicStreamStatus } from '../adapter';
import { useTopicAwaitingApproval } from '../adapter';
import { useAssistant } from '../adapter';
import { useUpdateAgent } from '../adapter';
import { useCommandHandler } from '../adapter';
import type { AdapterModel } from '../adapter';
import {
  canModelUseAssistantWebSearch,
  isGPT5SeriesReasoningModel,
  isOpenAIWebSearchModel,
  resolveReasoningEffortForModel,
  canEditAssistantMessageParts,
  getKnowledgeBaseIdsFromParts,
  withKnowledgeScopePart,
} from '../adapter';
import {
  buildFilePartsForAttachments,
  withComposerFilePartMeta,
  createComposerUserMessageParts,
  trimComposerDraftBoundaryBlankLines,
} from '../adapter';
import { useChatWrite } from '../ChatWriteContext';
import {
  MessageEditingProvider,
  useMessageEditing,
} from '../MessageEditingContext';
import { useQuickPanel } from '../quickPanel/useQuickPanel';

// =============================================================================
// info 类型定义
// =============================================================================

// info 推理强度选项类型（替代 @shared/types/aiSdk）
type ReasoningEffortOption =
  | 'default'
  | 'none'
  | 'auto'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

// info 模型接口（扩展 RuntimeModel，添加 ChatComposer 特有字段）
interface Model extends RuntimeModel {
  supportsVision?: boolean;
  supportsAudio?: boolean;
  supportsVideo?: boolean;
  supportsFastMode?: boolean;
  reasoning?: {
    effortOptions?: readonly ReasoningEffortOption[];
    defaultEffort?: ReasoningEffortOption;
  };
}

// info 附件接口（扩展 RuntimeComposerAttachment，添加 ChatComposer 特有字段）
interface ComposerAttachment extends RuntimeComposerAttachment {
  fileTokenSourceId?: string;
  origin_name?: string;
  path?: string;
  ext?: string;
}

// info 唯一模型 ID 类型
type UniqueModelId = string;

// info 提供者接口
interface Provider {
  id: string;
  name: string;
}

// info 知识库接口
interface KnowledgeBase {
  id: string;
  name: string;
  description?: string;
}

// info 排队消息载荷
interface ComposerQueuedMessagePayload {
  text: string;
  files?: FileUIPart[];
  userMessageParts: CherryMessagePart[];
  mentionedModels?: UniqueModelId[];
  reasoningEffort?: ReasoningEffortOption;
  fastMode?: boolean;
  webSearch?: boolean;
  permissionMode?: 'default' | 'plan';
  planModelId?: string;
  smallModelId?: string;
  // info 参考项目路径(cwd,来自 $ workspace token,限制运行时执行范围)
  cwd?: string;
}

// info 话题类型
type TopicType = 'chat' | 'agent' | 'quick-assistant' | 'painting';

// info 话题接口
interface Topic {
  id: string;
  assistantId?: string;
  type?: TopicType;
}

// info 编辑消息上下文
interface MessageEditingContextValue {
  editingMessage: {
    message: { id: string; topicId: string; role: string };
    parts: CherryMessagePart[];
    editingSessionId: number;
    lockedMentionedModels?: Model[];
  } | null;
  cancelEditing: () => void;
  stopEditing: () => void;
}

// info 助手上下文
interface AssistantContext {
  assistant: {
    id: string;
    name: string;
    emoji?: string;
    modelId?: string;
    settings: {
      enableWebSearch: boolean;
      reasoning_effort?: ReasoningEffortOption;
      knowledgeBaseIds?: readonly string[];
    };
    knowledgeBaseIds?: readonly string[];
  } | null;
  isLoading: boolean;
  model: Model | undefined;
  models: Model[];
  isModelPending: boolean;
  isModelMissing: boolean;
  setModel: (
    nextModel: Model,
    extraSettings?: Record<string, unknown>,
  ) => Promise<void> | undefined;
  updateAssistantSettings: (settings: Record<string, unknown>) => Promise<void>;
}

// info 事件名称常量
const EVENT_NAMES = {
  FOCUS_CHAT_COMPOSER: 'focus-chat-composer',
  LOCATE_MESSAGE: 'locate-message',
} as const;

// =============================================================================
// info 类型定义
// =============================================================================

// info 已解析的上下文类型
export type ChatComposerResolvedContext = Pick<
  AssistantContext,
  | 'assistant'
  | 'isLoading'
  | 'model'
  | 'models'
  | 'isModelPending'
  | 'isModelMissing'
  | 'setModel'
  | 'updateAssistantSettings'
>;

// info 对话控件快照类型
export interface ChatConversationControlsSnapshot {
  scopeKey: string;
  mentionedModels: Model[];
  mentionedModelSelectorValue: Model[];
  lockedMentionedModels: Model[];
  mentionedModelMultiSelectMode: boolean;
  onModelSelect: (model: Model | undefined) => void;
  onMentionedModelsSelect: (models: Model[]) => void;
  onMentionedModelMultiSelectModeChange: (enabled: boolean) => void;
  onMentionedModelSelectorRestore: () => void;
}

// info 对话控件变更处理器
export type ChatConversationControlsChangeHandler = (
  snapshot: ChatConversationControlsSnapshot | null,
) => void;

// info ChatComposer Props
export interface ChatComposerProps {
  topic?: Topic;
  scopeKey?: string;
  topicId?: string;
  assistantId?: string;
  resolvedContext?: ChatComposerResolvedContext;
  resolvedProviders?: Provider[];
  externalContextControls?: boolean;
  onConversationControlsChange?: ChatConversationControlsChangeHandler;
  onSend: (
    text: string,
    options?: {
      mentionedModels?: UniqueModelId[];
      userMessageParts?: CherryMessagePart[];
      reasoningEffort?: ReasoningEffortOption;
      fastMode?: boolean;
      webSearch?: boolean;
      permissionMode?: 'default' | 'plan';
      planModelId?: string;
      smallModelId?: string;
      // info 参考项目路径(cwd,来自 $ workspace token)
      cwd?: string;
    },
  ) => void | Promise<void>;
  captureLocalSendScrollEligibility?: () => void;
  sendDisabled?: boolean;
  useMentionedModelSelector?: boolean;
  onDraftAssistantChange?: (assistantId: string | null) => void | Promise<void>;
  // info 可切换助手列表（存在时助手选择器弹出可切换列表）
  assistantOptions?: AssistantOption[];
  onNewTopic?: (payload?: AddNewTopicPayload) => void | Promise<void>;
  onCreateEmptyTopic?: (payload?: AddNewTopicPayload) => void | Promise<void>;
  // info 运行时模式：'default' 普通问答 / 'plan' Claude Code Plan 模式（受控，未传时内部管理）
  permissionMode?: 'default' | 'plan';
  // info 是否显示运行时模式切换按钮（Plan 模式/问答模式），默认 true，Edge 等场景传 false 隐藏
  showPermissionModeToggle?: boolean;
  // info Feature 类型（edge/terminal/desktop/wallpaper/app），决定 @ 引用等会话请求的作用域
  featureType?: 'edge' | 'terminal' | 'desktop' | 'wallpaper' | 'app';
  // info P1: Plan 模式专用 — 计划模型 ID
  planModelId?: string;
  // info P1: Plan 模式专用 — 小模型 ID
  smallModelId?: string;
  // info 受控知识库选中 ID 列表（来自外层知识库选择器；未传时 Composer 内部自管理）
  knowledgeBaseIds?: string[];
  // info 受控知识库选中变化回调（外层状态与 Composer 选择双向同步）
  onKnowledgeBaseIdsChange?: (ids: string[]) => void;
}

// info 已保存的草稿接口
export interface SavedComposerDraft {
  text: string;
  draftTokens: ComposerSerializedToken[];
  files: ComposerAttachment[];
  mentionedModels: Model[];
  selectedKnowledgeBases: KnowledgeBase[];
}

// info 输入历史工具快照
export interface InputHistoryToolSnapshot extends Pick<
  SavedComposerDraft,
  'files' | 'selectedKnowledgeBases'
> {
  mentionedModels: Model[];
}

// =============================================================================
// info 常量
// =============================================================================

// info 聊天管理的 Token 种类
const CHAT_MANAGED_TOKEN_KINDS = [
  'file',
  'knowledge',
] as const satisfies readonly ComposerDraftToken['kind'][];

// info 新建对话工具 ID
const CHAT_NEW_CONVERSATION_TOOL_ID = 'composer:new-conversation';

// info 清除上下文工具 ID
const CHAT_CLEAR_CONTEXT_TOOL_ID = 'composer:clear-context';

// info 执行模式工具 ID(与 executionModeTool launcher id 对齐)
const EXECUTION_MODE_TOOL_ID = 'execution-mode';

// info 空模型列表
const EMPTY_MODELS: Model[] = [];

// info 聊天工具栏自定义工具
const CHAT_TOOLBAR_CUSTOM_TOOLS: readonly ComposerToolbarCustomTool[] = [
  {
    id: ComposerPanelSymbol.McpStatus,
    label: 'MCP',
    icon: <Cable size={18} aria-hidden />,
    onSelect: ({ unifiedPanelControl }) =>
      unifiedPanelControl?.open({
        launcherId: ComposerPanelSymbol.McpStatus,
        searchText: 'MCP',
      }),
  },
];

// info 日志实例
const loggerCtx = logger.withContext('ChatComposer');

// =============================================================================
// info 工具函数
// =============================================================================

// info 文件部件类型
type ComposerFilePart = Extract<CherryMessagePart, { type: 'file' }>;

// info 检查是否为可编辑的消息部件
const isComposerEditableMessagePart = (part: CherryMessagePart): boolean =>
  part.type === 'text' || part.type === 'file';

// info 替换可编辑的消息部件
const replaceComposerEditableMessageParts = (
  originalParts: CherryMessagePart[],
  editedParts: CherryMessagePart[],
): CherryMessagePart[] => {
  const firstEditablePartIndex = originalParts.findIndex(
    isComposerEditableMessagePart,
  );
  if (firstEditablePartIndex === -1) return editedParts;

  return originalParts.flatMap((part, index) => {
    if (part.type === 'data-translation') return [];
    if (!isComposerEditableMessagePart(part)) return [part];
    return index === firstEditablePartIndex ? editedParts : [];
  });
};

// =============================================================================
// info 渲染辅助类型和函数
// =============================================================================

// info 聊天控件 Props
type ChatComposerControlProps = Omit<ChatConversationControlsProps, 'side'> & {
  topBarPortalAvailable: boolean;
  topBarPortalIconOnly: boolean;
  leadingControl?: React.ReactNode;
  renderPersistentToolShortcuts?: (args: {
    inputAdapter?: ComposerInputAdapter;
    unifiedPanelControl?: ComposerUnifiedPanelControl;
  }) => React.ReactNode;
};

// info 输入适配器类型
type ComposerInputAdapter = QuickPanelInputAdapter;

// info 统一面板控制类型
interface ComposerUnifiedPanelControl {
  available: boolean;
  open: () => void;
}

// info Composer 表面 Props 类型
type ComposerSurfaceProps = React.ComponentProps<
  typeof import('../ComposerSurface').default
>;

// info 控件插槽类型
type ChatComposerControlSlots = Pick<
  ComposerSurfaceProps,
  'renderLeftControls' | 'renderBelowControls'
>;

// info 控件渲染器类型
type ChatComposerControlsRenderer = (
  props: ChatComposerControlProps,
) => ChatComposerControlSlots;

// info 恢复 Composer 输入焦点
const restoreComposerInputFocus = (
  inputAdapter: ComposerInputAdapter,
): void => {
  window.requestAnimationFrame(() => inputAdapter?.focus());
};

// info 聊天对话控件（带自动聚焦）
const ChatComposerContextControlsWithAutoFocus: React.FC<
  ChatComposerControlProps & {
    side: 'top' | 'bottom';
    iconOnly?: boolean;
    inputAdapter: ComposerInputAdapter;
  }
> = ({ inputAdapter, ...props }) => {
  const onDialogCloseAutoFocus = useCallback(
    () => restoreComposerInputFocus(inputAdapter),
    [inputAdapter],
  );

  return (
    <ChatConversationControls
      {...props}
      onDialogCloseAutoFocus={onDialogCloseAutoFocus}
    />
  );
};

// info 渲染聊天对话上下文控件
const renderChatComposerContextControls = (
  props: ChatComposerControlProps,
  inputAdapter: ComposerInputAdapter,
  { side, iconOnly }: { side: 'top' | 'bottom'; iconOnly: boolean },
): React.ReactNode => {
  const controls = (
    <ChatComposerContextControlsWithAutoFocus
      {...props}
      side={props.topBarPortalAvailable ? 'bottom' : side}
      iconOnly={
        props.topBarPortalAvailable ? props.topBarPortalIconOnly : iconOnly
      }
      inputAdapter={inputAdapter}
    />
  );

  return props.topBarPortalAvailable ? (
    <ConversationTopBarPortal>{controls}</ConversationTopBarPortal>
  ) : (
    controls
  );
};

// info 渲染聊天工具栏控件
const renderChatToolbarControls: ChatComposerControlsRenderer = (props) => ({
  renderLeftControls: (
    inputAdapter: ComposerInputAdapter | undefined,
    unifiedPanelControl: ComposerUnifiedPanelControl | undefined,
  ) => {
    const persistentToolShortcuts = props.renderPersistentToolShortcuts?.({
      inputAdapter,
      unifiedPanelControl,
    });

    return (
      <ComposerToolbarControls
        inputAdapter={inputAdapter}
        leading={
          <>
            {props.leadingControl}
            {persistentToolShortcuts}
          </>
        }
        unifiedPanelControl={unifiedPanelControl}
        renderContextControls={(placement) =>
          renderChatComposerContextControls(
            props,
            inputAdapter as ComposerInputAdapter,
            placement,
          )
        }
      />
    );
  },
});

// info 渲染聊天输入控件
const renderChatInputControls: ChatComposerControlsRenderer = (props) => ({
  renderLeftControls: (
    inputAdapter: ComposerInputAdapter | undefined,
    unifiedPanelControl: ComposerUnifiedPanelControl | undefined,
  ) => (
    <ComposerToolbarControls
      inputAdapter={inputAdapter}
      leading={
        <>
          {props.leadingControl}
          {props.renderPersistentToolShortcuts?.({
            inputAdapter,
            unifiedPanelControl,
          })}
        </>
      }
      unifiedPanelControl={unifiedPanelControl}
      renderContextControls={() => null}
    />
  ),
});

// info 渲染聊天主页控件
const renderChatHomeControls: ChatComposerControlsRenderer = (props) => ({
  renderLeftControls: (
    inputAdapter: ComposerInputAdapter | undefined,
    unifiedPanelControl: ComposerUnifiedPanelControl | undefined,
  ) => {
    const persistentToolShortcuts = props.renderPersistentToolShortcuts?.({
      inputAdapter,
      unifiedPanelControl,
    });

    return (
      <>
        {props.topBarPortalAvailable
          ? renderChatComposerContextControls(
              props,
              inputAdapter as ComposerInputAdapter,
              { side: 'bottom', iconOnly: false },
            )
          : null}
        <div className={COMPOSER_TOOLBAR_CLASS}>
          {props.leadingControl}
          {persistentToolShortcuts}
          <ComposerToolMenuControls
            inputAdapter={inputAdapter}
            unifiedPanelControl={unifiedPanelControl}
          />
        </div>
      </>
    );
  },
  renderBelowControls: props.topBarPortalAvailable
    ? undefined
    : (inputAdapter: ComposerInputAdapter | undefined) => (
        <ComposerBelowControls
          renderContextControls={(placement) =>
            renderChatComposerContextControls(
              { ...props, useMentionedModelSelector: true },
              inputAdapter as ComposerInputAdapter,
              placement,
            )
          }
        />
      ),
});

// info 渲染聊天主页输入控件
const renderChatHomeInputControls: ChatComposerControlsRenderer = (props) => ({
  renderLeftControls: (
    inputAdapter: ComposerInputAdapter | undefined,
    unifiedPanelControl: ComposerUnifiedPanelControl | undefined,
  ) => (
    <div className={COMPOSER_TOOLBAR_CLASS}>
      {props.leadingControl}
      {props.renderPersistentToolShortcuts?.({
        inputAdapter,
        unifiedPanelControl,
      })}
      <ComposerToolMenuControls
        inputAdapter={inputAdapter}
        unifiedPanelControl={unifiedPanelControl}
      />
    </div>
  ),
});

// =============================================================================
// info ChatComposerRoot — 顶层包装器
// =============================================================================

type ChatComposerRootProps = ChatComposerProps & {
  renderControls: ChatComposerControlsRenderer;
  forceNarrowLayout?: boolean;
  deferQuickPanel?: boolean;
};

const ChatComposerRoot: React.FC<ChatComposerRootProps> = ({
  topic,
  scopeKey,
  topicId,
  assistantId,
  resolvedContext,
  resolvedProviders,
  externalContextControls,
  onConversationControlsChange,
  onSend,
  captureLocalSendScrollEligibility,
  sendDisabled,
  useMentionedModelSelector,
  onDraftAssistantChange,
  assistantOptions,
  onNewTopic,
  onCreateEmptyTopic,
  permissionMode: externalPermissionMode,
  showPermissionModeToggle = true,
  featureType,
  planModelId: externalPlanModelId,
  smallModelId: externalSmallModelId,
  knowledgeBaseIds,
  onKnowledgeBaseIdsChange,
  renderControls,
  forceNarrowLayout = false,
  deferQuickPanel = false,
}) => {
  const resolvedScopeKey = scopeKey ?? topic?.id ?? topicId;
  const resolvedTopicId = topicId ?? topic?.id;
  const resolvedAssistantId = assistantId ?? topic?.assistantId;
  const actionsRef = useRef<ProviderActionHandlers>({ ...emptyActions });

  // info 挂载时快照全局草稿缓存：文件同步种子工具 Provider，确保表面管理 Token 同步不会剥离恢复的文件 Token；
  // info 同一个快照同时供给 ChatComposerInner 的 text/draftTokens，确保文件和 Token 一致
  const initialDraftRef = useRef<ChatComposerDraftCache | null>(null);
  if (initialDraftRef.current === null) {
    initialDraftRef.current = readChatDraftCache();
  }
  const initialDraft = initialDraftRef.current;

  const initialState = useMemo(
    () => ({
      files: initialDraft.files as unknown as RuntimeComposerAttachment[],
      mentionedModels: [] as RuntimeModel[],
      selectedKnowledgeBases: [] as RuntimeKnowledgeBase[],
      isExpanded: false,
      couldAddImageFile: false,
      extensions: [] as string[],
      webSearchEnabled: false,
    }),
    [initialDraft],
  );

  return (
    <MessageEditingProvider>
      <ComposerToolRuntimeProvider
        initialState={
          initialState as Partial<
            import('../toolRuntime/ComposerToolRuntimeProvider').ComposerToolState
          >
        }
        actions={{
          addNewTopic: () => actionsRef.current.addNewTopic(),
          onTextChange: (updater) => actionsRef.current.onTextChange(updater),
        }}
      >
        {resolvedScopeKey ? (
          <ChatComposerInner
            scopeKey={resolvedScopeKey}
            topicId={resolvedTopicId}
            assistantId={resolvedAssistantId}
            resolvedContext={resolvedContext}
            resolvedProviders={resolvedProviders}
            externalContextControls={externalContextControls}
            onConversationControlsChange={onConversationControlsChange}
            initialDraft={initialDraft}
            actionsRef={actionsRef}
            onSend={onSend}
            captureLocalSendScrollEligibility={
              captureLocalSendScrollEligibility
            }
            sendDisabled={sendDisabled}
            useMentionedModelSelector={useMentionedModelSelector}
            onDraftAssistantChange={onDraftAssistantChange}
            assistantOptions={assistantOptions}
            onNewTopic={onNewTopic}
            onCreateEmptyTopic={onCreateEmptyTopic}
            permissionMode={externalPermissionMode}
            showPermissionModeToggle={showPermissionModeToggle}
            featureType={featureType}
            planModelId={externalPlanModelId}
            smallModelId={externalSmallModelId}
            knowledgeBaseIds={knowledgeBaseIds}
            onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange}
            renderControls={renderControls}
            forceNarrowLayout={forceNarrowLayout}
            deferQuickPanel={deferQuickPanel}
          />
        ) : null}
      </ComposerToolRuntimeProvider>
    </MessageEditingProvider>
  );
};

// =============================================================================
// info ChatComposerInner — 核心逻辑
// =============================================================================

interface ChatComposerInnerProps extends Omit<ChatComposerProps, 'scopeKey'> {
  scopeKey: string;
  initialDraft: ChatComposerDraftCache;
  actionsRef: React.RefObject<ProviderActionHandlers>;
  renderControls: ChatComposerControlsRenderer;
  forceNarrowLayout?: boolean;
  deferQuickPanel?: boolean;
}

const ChatComposerInner: React.FC<ChatComposerInnerProps> = ({
  scopeKey,
  topicId,
  assistantId,
  resolvedContext,
  resolvedProviders,
  externalContextControls = false,
  onConversationControlsChange,
  initialDraft,
  actionsRef,
  onSend,
  captureLocalSendScrollEligibility,
  sendDisabled = false,
  useMentionedModelSelector,
  onDraftAssistantChange,
  assistantOptions,
  onNewTopic,
  onCreateEmptyTopic,
  permissionMode: externalPermissionMode,
  showPermissionModeToggle,
  featureType,
  planModelId: planModelIdProp,
  smallModelId: smallModelIdProp,
  knowledgeBaseIds,
  onKnowledgeBaseIdsChange,
  renderControls,
  forceNarrowLayout = false,
  deferQuickPanel = false,
}) => {
  // info 运行时模式：受控时用外部值，否则内部管理（默认问答模式）
  const [internalPermissionMode, setInternalPermissionMode] = useState<
    'default' | 'plan'
  >('default');
  const permissionMode = externalPermissionMode ?? internalPermissionMode;
  // info Plan 模式多模型：受控时用外部值，否则回退当前主模型
  const planModelId = planModelIdProp;
  const smallModelId = smallModelIdProp;
  const handlePermissionModeChange = useCallback(
    (nextMode: 'default' | 'plan') => {
      if (externalPermissionMode === undefined) {
        setInternalPermissionMode(nextMode);
      }
      // info 受控模式由外部注入变更回调
    },
    [externalPermissionMode],
  );

  const streamScopeKey = topicId ?? scopeKey;
  // info 审批状态由当前 Composer 实例的覆盖层派生，无需传会话标识
  const awaitingApproval = useTopicAwaitingApproval();
  const scope = 'chat' as ComposerToolScope;
  const config = getComposerToolConfig(scope);
  const { files, mentionedModels, selectedKnowledgeBases, isExpanded, webSearchEnabled } =
    useComposerToolState();
  const {
    setFiles,
    setMentionedModels: setMentionedModelsDispatch,
    setSelectedKnowledgeBases,
    setIsExpanded,
  } = useComposerToolDispatch();
  const setMentionedModels = useCallback(
    (models: Model[]) =>
      setMentionedModelsDispatch(models as unknown as RuntimeModel[]),
    [setMentionedModelsDispatch],
  );
  const { getLaunchers, dispatchLauncher } =
    useComposerToolLauncherController();
  const toolLaunchersVersion = useComposerToolLauncherVersion();
  const loadedContext = useAssistant(
    externalContextControls ? null : (assistantId ?? null),
    {
      loadDefaultModel: !externalContextControls,
    },
  );
  const {
    assistant,
    isLoading: isAssistantLoading,
    model,
    models: assistantModels,
    isModelPending,
    isModelMissing,
    setModel,
    updateAssistantSettings,
  } = resolvedContext ?? loadedContext;
  const { bases: allKnowledgeBases, isLoading: isKnowledgeBasesLoading } =
    useKnowledgeBases();
  const { models: allModels } = useModels({ enabled: true });
  const { providers: loadedProviders } = useProviders();
  const providers = resolvedProviders ?? loadedProviders;
  const [enableSpellCheck] = usePreference<boolean>('app.spell_check.enabled');
  const {
    pinnedIds: pinnedToolIds,
    setPinnedIds: setPinnedToolIds,
    resetPinnedIds: resetPinnedToolIds,
    isDefault: pinnedToolsAtDefault,
    customizeOpen: customizeToolbarOpen,
    setCustomizeOpen: setCustomizeToolbarOpen,
    customizePanelItem,
  } = useComposerToolbarPinnedTools('chat.input.toolbar.pinned_tools');
  const [fontSize] = usePreference<number>('chat.message.font_size');
  const [narrowMode] = usePreference<boolean>('chat.narrow_mode');
  const { available: topBarPortalAvailable, iconOnly: topBarPortalIconOnly } =
    useConversationTopBarPortalLayout();
  const composerOverridden = useActiveComposerOverride() !== null;
  const [searching, setSearching] = useCache<boolean>(
    'chat.web_search.searching',
  );
  const [isMultiSelectMode] = useCache<boolean>('chat.multi_select_mode');
  const chatWrite = useChatWrite();
  const quickPanel = useQuickPanel();
  const { editingMessage, cancelEditing, stopEditing } = useMessageEditing();
  const editingMessageForCurrentTopic =
    topicId && editingMessage?.message.topicId === topicId
      ? editingMessage
      : null;
  const staleEditingMessage = editingMessage && !editingMessageForCurrentTopic;
  const { isPending, isFulfilled, markSeen } =
    useTopicStreamStatus(streamScopeKey);
  const [isSending, setIsSending] = useState(false);
  const [isStartingNewContext, setIsStartingNewContext] = useState(false);
  const [savingEditingSessionId, setSavingEditingSessionId] = useState<
    number | null
  >(null);
  const [text, setText] = useState(() => initialDraft.text);
  const [draftTokens, setDraftTokens] = useState<
    ComposerSerializedToken[] | undefined
  >(() => (initialDraft.tokens.length ? initialDraft.tokens : undefined));
  const [draftTokenRevision, setDraftTokenRevision] = useState(0);
  const filesRef = useLatest(files);
  const selectedKnowledgeBasesRef = useLatest(selectedKnowledgeBases);
  const mentionedModelsRef = useLatest(mentionedModels);
  const editingMessageForCurrentTopicRef = useLatest(
    editingMessageForCurrentTopic,
  );
  const inputHistoryToolsRef = useRef<InputHistoryToolSnapshot | null>(null);
  const skipDraftCacheWriteForHistoryPreviewRef = useRef(false);

  // info 应用历史草稿
  const applyHistoryDraft = useCallback(
    (
      historyDraft: ComposerSerializedDraft,
      options: { source: 'history' | 'draft' },
    ) => {
      skipDraftCacheWriteForHistoryPreviewRef.current =
        options.source === 'history';
      actionsRef.current.replaceDraft(historyDraft);
      setText(historyDraft.text);
      setDraftTokens(
        historyDraft.tokens.length ? historyDraft.tokens : undefined,
      );

      if (options.source === 'history') {
        inputHistoryToolsRef.current ??= {
          files: filesRef.current,
          mentionedModels: mentionedModelsRef.current,
          selectedKnowledgeBases: selectedKnowledgeBasesRef.current,
        };
        setFiles([] as unknown as RuntimeComposerAttachment[]);
        setSelectedKnowledgeBases([]);
        return;
      }

      const savedTools = inputHistoryToolsRef.current;
      inputHistoryToolsRef.current = null;
      if (!savedTools) return;
      setFiles(savedTools.files as unknown as RuntimeComposerAttachment[]);
      setMentionedModels(savedTools.mentionedModels);
      setSelectedKnowledgeBases(savedTools.selectedKnowledgeBases);
    },
    [
      actionsRef,
      filesRef,
      mentionedModelsRef,
      selectedKnowledgeBasesRef,
      setFiles,
      setMentionedModels,
      setSelectedKnowledgeBases,
    ],
  );

  // info 输入历史管理
  const {
    isInputHistoryActive,
    navigateHistory,
    resetHistoryIndex,
    takeDraftBeforeHistory,
    saveHistory,
  } = useInputHistory({
    applyDraft: applyHistoryDraft,
  });

  const handleInputHistoryNavigate = useCallback(
    (direction: InputHistoryDirection) =>
      navigateHistory(direction, actionsRef.current.getDraft()),
    [actionsRef, navigateHistory],
  );

  const handleTextChange = useCallback(
    (nextText: string) => {
      resetHistoryIndex();
      inputHistoryToolsRef.current = null;
      skipDraftCacheWriteForHistoryPreviewRef.current = false;
      setText(nextText);
    },
    [resetHistoryIndex],
  );

  const savedDraftBeforeEditingRef = useRef<SavedComposerDraft | null>(null);
  const editSaveInFlightSessionIdRef = useRef<number | null>(null);
  const editingOriginalFilePartsByTokenIdRef = useRef(
    new Map<string, ComposerFilePart>(),
  );
  const restoredEditingSessionIdRef = useRef<number | null>(null);
  const isSavingEdit =
    savingEditingSessionId === editingMessageForCurrentTopic?.editingSessionId;
  const selectAssistantMessage = '选择助手';
  const displayAssistant = assistant;
  const hasMissingPersistedAssistant =
    !!assistantId && !isAssistantLoading && !assistant;
  const runtimeModel = assistant || !assistantId ? model : undefined;
  const runtimeModelPending = isAssistantLoading || isModelPending;
  const selectedAssistantId = assistant?.id ?? null;
  const canonicalReasoningEffort = (assistant?.settings.reasoning_effort ??
    'default') as ReasoningEffortOption;
  const [reasoningOverride, setReasoningOverride] = useState<{
    assistantId: string;
    value: ReasoningEffortOption;
    version: number;
  } | null>(null);
  const reasoningMutationVersionRef = useRef(0);
  const reasoningEffort =
    reasoningOverride?.assistantId === selectedAssistantId
      ? reasoningOverride.value
      : canonicalReasoningEffort;
  const [fastMode, setFastMode] = useState(false);

  // info 仅当最新的 PATCH/revalidation 窗口已完成时才退休本地覆盖
  // info 不因旧变更的中间刷新而退休
  useEffect(() => {
    setReasoningOverride((current) => {
      if (!current) return current;
      if (current.assistantId !== selectedAssistantId) return null;
      return current;
    });
  }, [selectedAssistantId]);

  // info 模型选择处理
  const handleModelSelect = useCallback(
    (nextModel: Model | undefined) => {
      if (!nextModel) return;

      // info 无助手时仅切换模型并持久化缓存（reasoning 相关为助手专属能力）
      if (!assistant) {
        setModel(nextModel, undefined);
        return;
      }

      const enabledWebSearch = canModelUseAssistantWebSearch(nextModel);
      const nextReasoningEffort = resolveReasoningEffortForModel(
        nextModel,
        reasoningEffort,
      );
      const version = ++reasoningMutationVersionRef.current;
      setReasoningOverride({
        assistantId: assistant.id,
        value: nextReasoningEffort ?? 'default',
        version,
      });
      const extraSettings: {
        enableWebSearch: boolean;
        reasoning_effort?: ReasoningEffortOption;
      } = {
        enableWebSearch: enabledWebSearch && assistant.settings.enableWebSearch,
      };
      if (reasoningOverride?.assistantId === assistant.id) {
        extraSettings.reasoning_effort = nextReasoningEffort;
      }
      const update = setModel(nextModel, extraSettings);
      return update
        ?.then(() => {
          setReasoningOverride((current) =>
            current?.version === version ? null : current,
          );
        })
        .catch((error) => {
          setReasoningOverride((current) =>
            current?.version === version ? null : current,
          );
          throw error;
        });
    },
    [assistant, reasoningEffort, reasoningOverride, setModel],
  );

  // info 聊天提及模型管理
  const {
    mentionedModelSelectorValue,
    mentionedModelMultiSelectMode,
    handleMentionedModelsSelect: selectMentionedModels,
    handleMentionedModelMultiSelectModeChange:
      changeMentionedModelMultiSelectMode,
    handleMentionedModelSelectorRestore: restoreMentionedModelSelector,
  } = useChatMentionedModels({
    enabled: useMentionedModelSelector,
    runtimeModel: runtimeModel as { id: string; name: string } | undefined,
    runtimeModelPending,
    selectedAssistantId,
    topicId: scopeKey,
    mentionedModels: mentionedModels as unknown as {
      id: string;
      name: string;
    }[],
    setMentionedModels: setMentionedModels as unknown as (
      models: { id: string; name: string }[],
    ) => void,
    preserveExplicitSelectionOnRuntimeChange: !assistant && !assistantId,
    onModelSelect: handleModelSelect as unknown as (
      model: { id: string; name: string } | undefined,
    ) => void,
  });

  // info 退出输入历史预览
  const exitInputHistoryPreview = useCallback(() => {
    const draft = takeDraftBeforeHistory();
    const tools = inputHistoryToolsRef.current;
    inputHistoryToolsRef.current = null;
    skipDraftCacheWriteForHistoryPreviewRef.current = false;
    return { draft, tools };
  }, [takeDraftBeforeHistory]);

  // info 退出输入历史预览（模型变更专用）
  const exitInputHistoryPreviewForModelChange = useCallback(() => {
    const historyPreview = exitInputHistoryPreview();
    if (!historyPreview.draft) return;

    const visibleDraft = actionsRef.current.getDraft();
    writeChatDraftCache(
      visibleDraft.text,
      visibleDraft.tokens,
      filesRef.current as unknown as readonly import('./chat/chatDraftCache').DraftCacheAttachment[],
    );
  }, [actionsRef, exitInputHistoryPreview, filesRef]);

  const handleMentionedModelsSelect = useCallback(
    (nextModels: Model[]) => {
      exitInputHistoryPreviewForModelChange();
      selectMentionedModels(nextModels);
    },
    [exitInputHistoryPreviewForModelChange, selectMentionedModels],
  );

  const handleMentionedModelMultiSelectModeChange = useCallback(
    (enabled: boolean) => {
      changeMentionedModelMultiSelectMode(enabled);
    },
    [changeMentionedModelMultiSelectMode],
  );

  const handleMentionedModelSelectorRestore = useCallback(() => {
    exitInputHistoryPreviewForModelChange();
    restoreMentionedModelSelector();
  }, [exitInputHistoryPreviewForModelChange, restoreMentionedModelSelector]);

  const selectedModelForMissingAssistantDefault =
    assistant && !assistant.modelId
      ? mentionedModelSelectorValue[0]
      : undefined;
  const selectedModelForUnlinkedHome =
    !assistant && !assistantId && useMentionedModelSelector
      ? mentionedModelSelectorValue[0]
      : undefined;
  const lockedMentionedModels =
    editingMessageForCurrentTopic?.lockedMentionedModels &&
    editingMessageForCurrentTopic.lockedMentionedModels.length > 1
      ? editingMessageForCurrentTopic.lockedMentionedModels
      : EMPTY_MODELS;
  const effectiveSubmittedModels =
    lockedMentionedModels.length > 1
      ? (lockedMentionedModels as Model[])
      : useMentionedModelSelector
        ? (mentionedModelSelectorValue as unknown as Model[])
        : mentionedModels.length > 0
          ? (mentionedModels as unknown as Model[])
          : runtimeModel
            ? [runtimeModel]
            : EMPTY_MODELS;
  const effectiveSubmittedModel =
    effectiveSubmittedModels.length === 1
      ? effectiveSubmittedModels[0]
      : undefined;

  // info 速度控件模型：无助手时隐藏推理强度控件，仅保留快速模式
  const speedControlModel = useMemo(
    () =>
      (effectiveSubmittedModel && !selectedAssistantId
        ? { ...effectiveSubmittedModel, reasoning: undefined }
        : effectiveSubmittedModel) as Model | undefined,
    [effectiveSubmittedModel, selectedAssistantId],
  );

  useEffect(() => {
    if (speedControlModel?.supportsFastMode !== true) setFastMode(false);
  }, [speedControlModel?.supportsFastMode]);

  // info 推理强度变更处理
  const handleReasoningEffortChange = useCallback(
    (option: ReasoningEffortOption) => {
      if (!selectedAssistantId) return;
      if (
        option === 'minimal' &&
        effectiveSubmittedModel &&
        isOpenAIWebSearchModel(
          effectiveSubmittedModel as Parameters<
            typeof isOpenAIWebSearchModel
          >[0],
        ) &&
        isGPT5SeriesReasoningModel(
          effectiveSubmittedModel as Parameters<
            typeof isGPT5SeriesReasoningModel
          >[0],
        ) &&
        assistant?.settings.enableWebSearch
      ) {
        toast.warning('GPT5 模型 minimal 思考强度不支持网络搜索');
        return;
      }
      const version = ++reasoningMutationVersionRef.current;
      setReasoningOverride({
        assistantId: selectedAssistantId,
        value: option,
        version,
      });
      void updateAssistantSettings({ reasoning_effort: option })
        .then(() => {
          setReasoningOverride((current) =>
            current?.version === version ? null : current,
          );
        })
        .catch((error) => {
          setReasoningOverride((current) =>
            current?.version === version ? null : current,
          );
          loggerCtx.warn('Failed to persist reasoning effort', { error });
        });
    },
    [
      assistant?.settings.enableWebSearch,
      effectiveSubmittedModel,
      selectedAssistantId,
      updateAssistantSettings,
    ],
  );

  // info 对话控件快照
  const conversationControlsSnapshot =
    useMemo<ChatConversationControlsSnapshot>(
      () => ({
        scopeKey,
        mentionedModels: mentionedModels as unknown as Model[],
        mentionedModelSelectorValue:
          mentionedModelSelectorValue as unknown as Model[],
        lockedMentionedModels: lockedMentionedModels as Model[],
        mentionedModelMultiSelectMode,
        onModelSelect: handleModelSelect,
        onMentionedModelsSelect: handleMentionedModelsSelect,
        onMentionedModelMultiSelectModeChange:
          handleMentionedModelMultiSelectModeChange,
        onMentionedModelSelectorRestore: handleMentionedModelSelectorRestore,
      }),
      [
        handleMentionedModelMultiSelectModeChange,
        handleMentionedModelSelectorRestore,
        handleMentionedModelsSelect,
        handleModelSelect,
        lockedMentionedModels,
        mentionedModelMultiSelectMode,
        mentionedModelSelectorValue,
        mentionedModels,
        scopeKey,
      ],
    );

  useLayoutEffect(() => {
    onConversationControlsChange?.(
      composerOverridden ? null : conversationControlsSnapshot,
    );
  }, [
    composerOverridden,
    conversationControlsSnapshot,
    onConversationControlsChange,
  ]);

  useLayoutEffect(() => {
    if (!onConversationControlsChange) return;
    return () => onConversationControlsChange?.(null);
  }, [onConversationControlsChange]);

  const isMentionedModelSelectorLocked = lockedMentionedModels.length > 1;
  const missingAssistantMessage = hasMissingPersistedAssistant
    ? selectAssistantMessage
    : undefined;
  const missingModelMessage =
    assistant &&
    isModelMissing &&
    !selectedModelForMissingAssistantDefault &&
    !isMentionedModelSelectorLocked
      ? '请选择模型'
      : undefined;
  const missingSelectedModelMessage =
    useMentionedModelSelector &&
    !isMentionedModelSelectorLocked &&
    mentionedModelSelectorValue.length === 0
      ? '请选择模型'
      : undefined;
  const isModelUnavailable =
    !missingAssistantMessage &&
    !runtimeModelPending &&
    !runtimeModel &&
    !selectedModelForMissingAssistantDefault &&
    !selectedModelForUnlinkedHome;

  useEffect(() => {
    if (isPending) setIsSending(false);
  }, [isPending]);

  useEffect(() => {
    setIsSending(false);
  }, [scopeKey]);

  const loading = isPending || isSending || awaitingApproval;
  const clearContextDisabled =
    loading ||
    Boolean(editingMessageForCurrentTopic) ||
    isSavingEdit ||
    isStartingNewContext ||
    chatWrite?.canStartNewContext === false;

  // info 操控模式：流式输出中（非等待审批）时，新消息作为跟进消息排队而非阻塞
  const canSteer = isPending && !awaitingApproval;
  const selectedKnowledgeBasesScopeKey = `${scopeKey}:${selectedAssistantId ?? 'no-assistant'}`;
  // info 助手显示名：优先取助手列表友好名（如「通用任务代理」），回退 useAssistant 返回的原始 agentId
  const selectedAssistantDisplayName = assistantOptions?.find(
    (option) => option.id === selectedAssistantId,
  )?.name;
  const assistantName =
    selectedAssistantDisplayName ??
    displayAssistant?.name ??
    (isAssistantLoading ? '加载中...' : selectAssistantMessage);

  const { canAddImageFile, supportedExts } = useComposerFileCapabilities({
    models: mentionedModels,
    fallbackModel: runtimeModel,
  });

  const {
    selectableKnowledgeBases,
    selectedKnowledgeBasesInScope,
    resolveKnowledgeBaseMarker,
    restoreKnowledgeBaseSelection,
  } = useComposerKnowledgeBaseScope({
    configuredKnowledgeBaseIds: assistant?.knowledgeBaseIds,
    allKnowledgeBases,
    isKnowledgeBasesLoading,
    scopeKey: selectedKnowledgeBasesScopeKey,
    selectedKnowledgeBases,
    setSelectedKnowledgeBases,
  });

  // info 受控知识库选中：外层状态 → Composer 选择（仅受控模式生效，保证外层选择器与 Composer 一致）
  const externalKnowledgeBaseIdsKey = (knowledgeBaseIds ?? []).join(
    '\u0000',
  );
  useEffect(() => {
    if (!knowledgeBaseIds) return;
    restoreKnowledgeBaseSelection(knowledgeBaseIds);
  }, [externalKnowledgeBaseIdsKey, restoreKnowledgeBaseSelection, knowledgeBaseIds]);

  // info 受控知识库选中：Composer 选择 → 外层状态（仅在实际变化时上报，避免双向同步死循环）
  const inScopeKnowledgeBaseIdsKey = selectedKnowledgeBasesInScope
    .map((base) => base.id)
    .join('\u0000');
  useEffect(() => {
    if (!onKnowledgeBaseIdsChange) return;
    if (inScopeKnowledgeBaseIdsKey === externalKnowledgeBaseIdsKey) return;
    onKnowledgeBaseIdsChange(
      selectedKnowledgeBasesInScope.map((base) => base.id),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inScopeKnowledgeBaseIdsKey]);

  // info 全局草稿缓存唯一写入者
  // info 在 ComposerSurface 的 effects 同步编辑器到当前文本后运行
  const persistedOnceRef = useRef(false);
  useEffect(() => {
    if (!persistedOnceRef.current) {
      persistedOnceRef.current = true;
      return;
    }
    if (skipDraftCacheWriteForHistoryPreviewRef.current) {
      skipDraftCacheWriteForHistoryPreviewRef.current = false;
      return;
    }
    if (editingMessage) return;
    writeChatDraftCache(
      text,
      actionsRef.current.getDraft().tokens,
      files as unknown as readonly import('./chat/chatDraftCache').DraftCacheAttachment[],
    );
  }, [actionsRef, draftTokenRevision, editingMessage, files, text]);

  // info 恢复已保存的草稿
  const restoreSavedDraft = useCallback(() => {
    const savedDraft = savedDraftBeforeEditingRef.current;
    savedDraftBeforeEditingRef.current = null;

    if (!savedDraft) return;

    exitInputHistoryPreview();
    actionsRef.current.replaceDraft({
      text: savedDraft.text,
      tokens: savedDraft.draftTokens,
    });
    setText(savedDraft.text);
    setDraftTokens(savedDraft.draftTokens);
    setFiles(savedDraft.files as unknown as RuntimeComposerAttachment[]);
    setMentionedModels(savedDraft.mentionedModels);
    setSelectedKnowledgeBases(savedDraft.selectedKnowledgeBases);
  }, [
    actionsRef,
    exitInputHistoryPreview,
    setFiles,
    setMentionedModels,
    setSelectedKnowledgeBases,
  ]);

  // info 取消编辑
  const handleCancelEditing = useCallback(() => {
    restoreSavedDraft();
    cancelEditing();
  }, [cancelEditing, restoreSavedDraft]);

  const editingMessageId = editingMessageForCurrentTopic?.message.id;

  const handleLocateEditingMessage = useCallback(() => {
    if (!editingMessageId) return;
    void EventEmitter.emit(
      EVENT_NAMES.LOCATE_MESSAGE + ':' + editingMessageId,
      true,
    );
  }, [editingMessageId]);

  // info 恢复可编辑消息草稿（替代 useEffectEvent + ref 模式）
  const restoreEditableMessageDraftRef = useRef<
    (
      nextEditingMessage: NonNullable<
        MessageEditingContextValue['editingMessage']
      >,
    ) => void
  >(() => undefined);

  restoreEditableMessageDraftRef.current = (nextEditingMessage) => {
    const editableDraft = createEditableMessageDraft(
      nextEditingMessage.parts as unknown as Parameters<
        typeof createEditableMessageDraft
      >[0],
    );
    const originalFilePartsByTokenId = new Map<string, ComposerFilePart>();
    const originalFileParts = nextEditingMessage.parts.filter(
      (part): part is ComposerFilePart => part.type === 'file' && !!part.url,
    );
    originalFileParts.forEach((part, index) => {
      const file = editableDraft.files[index];
      if (file)
        originalFilePartsByTokenId.set(
          chatComposerTokenId.file(file as unknown as { id: string }),
          part,
        );
    });
    editingOriginalFilePartsByTokenIdRef.current = originalFilePartsByTokenId;
    actionsRef.current.replaceDraft({
      text: editableDraft.text,
      tokens: editableDraft.draftTokens,
    });
    setText(editableDraft.text);
    setDraftTokens(editableDraft.draftTokens);
    setFiles(editableDraft.files as unknown as RuntimeComposerAttachment[]);
    setSelectedKnowledgeBases(
      getEditableKnowledgeBases(
        editableDraft.draftTokens,
        selectableKnowledgeBases,
      ),
    );
  };

  const restoreEditableMessageDraft = useCallback(
    (
      nextEditingMessage: NonNullable<
        MessageEditingContextValue['editingMessage']
      >,
    ) => {
      restoreEditableMessageDraftRef.current(nextEditingMessage);
    },
    [],
  );

  useEffect(() => {
    if (!editingMessageForCurrentTopic) {
      restoredEditingSessionIdRef.current = null;
      editingOriginalFilePartsByTokenIdRef.current = new Map();
      return;
    }
    if (
      restoredEditingSessionIdRef.current ===
      editingMessageForCurrentTopic.editingSessionId
    )
      return;
    restoredEditingSessionIdRef.current =
      editingMessageForCurrentTopic.editingSessionId;

    if (savedDraftBeforeEditingRef.current?.text === undefined) {
      const historyPreview = exitInputHistoryPreview();
      const currentDraft =
        historyPreview.draft ?? actionsRef.current.getDraft();
      const currentTools = historyPreview.tools;
      savedDraftBeforeEditingRef.current = {
        text: currentDraft.text,
        draftTokens: currentDraft.tokens,
        files: currentTools?.files ?? filesRef.current,
        mentionedModels:
          currentTools?.mentionedModels ?? mentionedModelsRef.current,
        selectedKnowledgeBases:
          currentTools?.selectedKnowledgeBases ??
          selectedKnowledgeBasesRef.current,
      };
    } else {
      exitInputHistoryPreview();
    }

    restoreEditableMessageDraft(editingMessageForCurrentTopic);
  }, [
    actionsRef,
    editingMessageForCurrentTopic,
    exitInputHistoryPreview,
    filesRef,
    mentionedModelsRef,
    selectedKnowledgeBasesRef,
    restoreEditableMessageDraft,
  ]);

  useEffect(() => {
    if (!staleEditingMessage) return;
    restoreSavedDraft();
    stopEditing();
  }, [restoreSavedDraft, staleEditingMessage, stopEditing]);

  const placeholderText =
    '输入消息，按 Enter 发送，输入 / 选择工具或操作，输入 @ 引用话题';

  // info 构建 Token 列表
  const tokens = useMemo(
    () => [
      ...files.map(fileToComposerToken),
      ...selectedKnowledgeBasesInScope.map(knowledgeBaseToComposerToken),
    ],
    [files, selectedKnowledgeBasesInScope],
  );

  // info 编辑器→状态调和：由工具负责
  const reconcileTokens = useComposerTokenReconcile({
    scope,
    model: runtimeModel as unknown as
      { id: string; providerId: string; name: string } | undefined,
  });
  const handleTokensChange = useCallback(
    (nextDraftTokens: readonly ComposerSerializedToken[]) => {
      reconcileTokens(nextDraftTokens);
      setDraftTokenRevision((revision) => revision + 1);
    },
    [reconcileTokens],
  );

  const { sources: entityReferenceSources, hasPendingReference } =
    useEntityReferenceMentionSource({
      featureType,
      excludeId: topicId,
    });

  // info 完整建议源：/ 命令、@ 实体引用、# 知识库、$ 项目工作区
  // info @ 使用本会话专属的实体引用源（排除当前话题），其余采用默认源
  const suggestionSources = useMemo<ComposerSuggestionSource[]>(() => {
    const defaults = createDefaultSuggestionSources(
      undefined,
      undefined,
      undefined,
      featureType,
    );
    const atSource = entityReferenceSources[0];
    if (atSource) {
      defaults[1] = atSource;
    }
    return defaults;
  }, [entityReferenceSources, featureType]);

  // info 知识库加载完成后填充 # 面板缓存（buildKnowledgeItemsFromOptions 会写入缓存）
  useEffect(() => {
    if (!selectableKnowledgeBases?.length) return;
    buildKnowledgeItemsFromOptions(
      selectableKnowledgeBases.map((base) => ({
        id: Number(base.id),
        name: base.name,
      })),
    );
  }, [selectableKnowledgeBases]);

  // info 暂停处理
  const onPause = useCallback(() => {
    chatWrite?.pause();
  }, [chatWrite]);

  // info 助手变更处理
  const handleAssistantChange = useCallback(
    async (nextId: string | null) => {
      if (!nextId || nextId === selectedAssistantId) return;
      if (onDraftAssistantChange) {
        await onDraftAssistantChange(nextId);
      }
    },
    [onDraftAssistantChange, selectedAssistantId],
  );

  // info 创建空话题
  const createEmptyTopic = useCallback(
    (payload?: AddNewTopicPayload) => {
      if (isAssistantLoading || hasMissingPersistedAssistant) return;
      void onCreateEmptyTopic?.(
        payload ??
          (selectedAssistantId
            ? { assistantId: selectedAssistantId }
            : undefined),
      );
    },
    [
      hasMissingPersistedAssistant,
      isAssistantLoading,
      onCreateEmptyTopic,
      selectedAssistantId,
    ],
  );

  // info 新增话题
  const addNewTopic = useCallback(
    (payload?: AddNewTopicPayload) => {
      if (onCreateEmptyTopic) {
        createEmptyTopic(payload);
        return;
      }
      void onNewTopic?.(payload);
    },
    [createEmptyTopic, onCreateEmptyTopic, onNewTopic],
  );

  const handleNewTopicShortcut = useCallback(() => {
    addNewTopic();
  }, [addNewTopic]);

  const hasNewTopicAction = Boolean(onCreateEmptyTopic || onNewTopic);
  const newTopicDisabled =
    Boolean(onCreateEmptyTopic) &&
    (isAssistantLoading || hasMissingPersistedAssistant);

  // info 开始新上下文
  const handleStartNewContext = useCallback(async () => {
    if (!chatWrite || clearContextDisabled) return;

    setIsStartingNewContext(true);
    try {
      await chatWrite.startNewContext();
      actionsRef.current.focus('end');
    } catch (error) {
      loggerCtx.warn('Failed to update context boundary', { error });
      toast.error('当前消息操作不可用，请重试。');
    } finally {
      setIsStartingNewContext(false);
    }
  }, [actionsRef, chatWrite, clearContextDisabled]);

  // info 根面板引导项
  const rootPanelLeadingItems = useMemo<QuickPanelListItem[]>(() => {
    const items: QuickPanelListItem[] = [];

    if (hasNewTopicAction) {
      const label = '新对话';
      items.push({
        id: CHAT_NEW_CONVERSATION_TOOL_ID,
        label,
        icon: <NewConversationIcon size={16} />,
        disabled: newTopicDisabled,
        filterText: label,
        searchAliases: getQuickPanelSearchAliases(label, ['new chat']),
        action: () => {
          addNewTopic();
        },
      });
    }

    return items;
  }, [addNewTopic, hasNewTopicAction, newTopicDisabled]);

  // info Claude 执行模式持久化（Claude SDK 执行模式），由 executionModeTool 弹框提供选择
  const { updateAgent: updateExecutionMode } = useUpdateAgent();

  // info 工具栏自定义工具
  const toolbarCustomTools = useMemo<ComposerToolbarCustomTool[]>(
    () => [
      ...(hasNewTopicAction
        ? [
            {
              id: CHAT_NEW_CONVERSATION_TOOL_ID,
              label: '新对话',
              icon: <NewConversationIcon size={18} aria-hidden />,
              disabled: newTopicDisabled,
              customizePlacement: 'leading' as const,
              requiresPanel: false,
              onSelect: () => addNewTopic(),
            },
          ]
        : []),
      ...(chatWrite
        ? [
            {
              id: CHAT_CLEAR_CONTEXT_TOOL_ID,
              label: '清除上下文',
              icon: <Eraser size={18} aria-hidden />,
              disabled: clearContextDisabled,
              customizePlacement: 'leading' as const,
              requiresPanel: false,
              availableWithoutModel: true,
              onSelect: () => void handleStartNewContext(),
            },
          ]
        : []),
      // info P1: Plan 模式切换（默认问答 ↔ Claude Code Plan 模式），showPermissionModeToggle 为 false 时隐藏
      // info 问答模式使用 MessageSquare 图标，Plan 模式使用 ListChecks 图标，便于区分
      ...(showPermissionModeToggle
        ? [
            {
              id: 'composer:plan-mode-toggle',
              label: permissionMode === 'plan' ? 'Plan 模式' : '问答模式',
              icon: permissionMode === 'plan' ? <ListChecks size={18} aria-hidden /> : <MessageSquare size={18} aria-hidden />,
              customizePlacement: 'leading' as const,
              requiresPanel: false,
              availableWithoutModel: true,
              onSelect: () => {
                const nextMode = permissionMode === 'plan' ? 'default' : 'plan';
                handlePermissionModeChange(nextMode);
                // info 切换到 plan 模式时，自动设置 Claude SDK 执行模式为自动（auto）
                // info 目标 Agent 优先 featureType（独立体系内置 Agent），回退到选中的子智能体
                const executionTargetId = featureType ?? selectedAssistantId;
                if (nextMode === 'plan' && executionTargetId) {
                  void updateExecutionMode({
                    agentId: executionTargetId,
                    permission_mode: 'auto',
                  });
                }
              },
            },
          ]
        : []),
      // info P2: Claude SDK 执行模式选择（5 档：默认/接受编辑/计划模式/绕过权限/自动）
      // info 仅 Plan 模式且存在执行模式目标 Agent（featureType 内置 Agent 或选中子智能体）时可用
      ...(showPermissionModeToggle
        ? ([
            {
              id: EXECUTION_MODE_TOOL_ID,
              label: '执行模式',
              icon: <Shield size={18} aria-hidden />,
              customizePlacement: 'leading' as const,
              requiresPanel: false,
              availableWithoutModel: true,
              disabled: !(
                permissionMode === 'plan' &&
                (featureType || selectedAssistantId)
              ),
              onSelect: (args) =>
                args.unifiedPanelControl?.open({
                  launcherId: EXECUTION_MODE_TOOL_ID,
                  searchText: '执行模式',
                }),
            },
          ] as const satisfies readonly ComposerToolbarCustomTool[])
        : []),
      ...CHAT_TOOLBAR_CUSTOM_TOOLS,
    ],
    [
      addNewTopic,
      chatWrite,
      clearContextDisabled,
      featureType,
      handlePermissionModeChange,
      handleStartNewContext,
      hasNewTopicAction,
      newTopicDisabled,
      permissionMode,
      selectedAssistantId,
      showPermissionModeToggle,
      updateExecutionMode,
    ],
  );

  // info 根面板附加项
  const rootPanelAdditionalItems = useMemo<QuickPanelListItem[]>(() => {
    const items = [customizePanelItem];
    if (!chatWrite || pinnedToolIds.includes(CHAT_CLEAR_CONTEXT_TOOL_ID))
      return items;

    const label = '清除上下文';
    items.push({
      id: CHAT_CLEAR_CONTEXT_TOOL_ID,
      label,
      icon: <Eraser size={16} />,
      disabled: clearContextDisabled,
      filterText: label,
      searchAliases: getQuickPanelSearchAliases(label, ['clear context']),
      action: () => void handleStartNewContext(),
    });
    return items;
  }, [
    chatWrite,
    clearContextDisabled,
    customizePanelItem,
    handleStartNewContext,
    pinnedToolIds,
  ]);

  // info 表面动作变更
  const handleSurfaceActionsChange = useCallback(
    (actions: ComposerSurfaceActions) => {
      Object.assign(actionsRef.current, actions);
    },
    [actionsRef],
  );

  useEffect(() => {
    return EventEmitter.on(EVENT_NAMES.FOCUS_CHAT_COMPOSER, (payload) => {
      const topicId =
        typeof payload === 'object' && payload
          ? (payload as { topicId?: string }).topicId
          : undefined;
      if (topicId !== streamScopeKey) return;
      actionsRef.current.focus('end');
    });
  }, [actionsRef, streamScopeKey]);

  useEffect(() => {
    Object.assign(actionsRef.current, { addNewTopic });
  }, [actionsRef, addNewTopic]);

  useComposerQuoteInsertion(
    actionsRef as unknown as React.RefObject<
      import('./shared/composerQuote').QuoteInsertionActions
    >,
  );

  const isActiveTab = useIsActiveTab();
  useCommandHandler('topic.create', handleNewTopicShortcut, {
    enabled: isActiveTab,
  });
  useCommandHandler(
    'chat.context.toggle_new',
    () => void handleStartNewContext(),
    {
      enabled: isActiveTab && Boolean(chatWrite) && !clearContextDisabled,
    },
  );

  // info 构建排队消息载荷
  const buildQueuedPayload = useCallback(
    (draft: ComposerSerializedDraft): ComposerQueuedMessagePayload | null => {
      const payload = buildComposerQueuedPayload(draft, {
        files: files as unknown as FileUIPart[],
        fileTokenId: (file: FileUIPart) =>
          chatComposerTokenId.file({ id: file.uid }),
        requireText: false,
        extra: (_tokenIds: Set<string>, _attachedFiles: FileUIPart[]) => ({
          mentionedModels: mentionedModels.length
            ? mentionedModels.map((currentModel) => currentModel.id)
            : undefined,
          reasoningEffort:
            assistantId && speedControlModel
              ? resolveComposerReasoningEffort(
                  speedControlModel,
                  reasoningEffort,
                )
              : assistantId
                ? reasoningEffort
                : 'default',
          ...(fastMode && speedControlModel?.supportsFastMode === true
            ? { fastMode: true }
            : {}),
          ...(webSearchEnabled ? { webSearch: true } : {}),
          // info P1: Plan 模式运行时切换（默认/Plan）
          ...(permissionMode === 'plan' ? { permissionMode: 'plan' as const } : {}),
          ...(permissionMode === 'plan' && planModelId
            ? { planModelId }
            : {}),
          ...(permissionMode === 'plan' && smallModelId
            ? { smallModelId }
            : {}),
        }),
      });
      if (!payload) return null;

      const tokenIds = getComposerTokenIds(draft.tokens);
      const knowledgeBaseIds = selectedKnowledgeBasesInScope
        .filter((base) => tokenIds.has(chatComposerTokenId.knowledge(base)))
        .map((base) => base.id);
      return {
        ...payload,
        userMessageParts: withKnowledgeScopePart(
          [] as CherryMessagePart[],
          knowledgeBaseIds,
        ),
      };
    },
    [
      assistantId,
      fastMode,
      files,
      mentionedModels,
      permissionMode,
      planModelId,
      reasoningEffort,
      selectedKnowledgeBasesInScope,
      smallModelId,
      speedControlModel,
      webSearchEnabled,
    ],
  );

  // info 发送排队载荷

  // info 发送排队载荷
  const sendQueuedPayload = useCallback(
    async (
      payload: ComposerQueuedMessagePayload,
      scrollEligibilityCaptured = false,
    ) => {
      if (!scrollEligibilityCaptured) captureLocalSendScrollEligibility?.();
      setIsSending(true);

      try {
        const attachments =
          (payload.files as unknown as ComposerAttachment[] | undefined) ?? [];
        const fileParts = await buildFilePartsForAttachments(attachments);
        await onSend(payload.text, {
          mentionedModels: payload.mentionedModels,
          userMessageParts: [...payload.userMessageParts, ...fileParts],
          reasoningEffort: payload.reasoningEffort,
          ...(payload.fastMode ? { fastMode: true } : {}),
          ...(payload.webSearch ? { webSearch: true } : {}),
          ...(payload.permissionMode ? { permissionMode: payload.permissionMode } : {}),
          ...(payload.planModelId ? { planModelId: payload.planModelId } : {}),
          ...(payload.smallModelId ? { smallModelId: payload.smallModelId } : {}),
          // info 透传参考项目路径(cwd,限制运行时执行范围)
          ...(payload.cwd ? { cwd: payload.cwd } : {}),
        });
        saveHistory(getComposerHistoryText(payload.userMessageParts));
        return true;
      } catch (error) {
        loggerCtx.warn('send failed', { error });
        return false;
      } finally {
        setIsSending(false);
      }
    },
    [captureLocalSendScrollEligibility, onSend, saveHistory],
  );

  // info 清除当前草稿
  const clearCurrentDraft = useCallback(() => {
    setText('');
    setDraftTokens(undefined);
    setFiles([]);
    // info 知识库选择属于对话范围，不随草稿清除
    resetHistoryIndex();
    inputHistoryToolsRef.current = null;
  }, [resetHistoryIndex, setFiles, setText]);

  // info 跟进消息队列
  const {
    items: queuedFollowups,
    enqueue: enqueueFollowup,
    removeId: removeFollowup,
    reorder: reorderFollowups,
    paused: followupPaused,
    setPaused: setFollowupPaused,
  } = useFollowupQueue({
    scopeKey: selectedKnowledgeBasesScopeKey,
    isFulfilled,
    markSeen,
    onDrain: sendQueuedPayload as unknown as (
      payload: import('../useFollowupQueue').ComposerQueuedMessagePayload,
    ) => Promise<boolean>,
    onDrainFailed: () => toast.error('消息发送失败'),
  });

  // info 恢复跟进消息草稿
  const restoreFollowupDraft = useCallback(
    (item: FollowupQueueItem) => {
      resetHistoryIndex();
      inputHistoryToolsRef.current = null;
      skipDraftCacheWriteForHistoryPreviewRef.current = false;
      actionsRef.current.replaceDraft(item.draft);
      setText(item.draft.text);
      setDraftTokens(
        item.draft.tokens.length ? [...item.draft.tokens] : undefined,
      );
      setFiles(
        (item.payload.attachments as ComposerAttachment[] | undefined) ?? [],
      );
      restoreKnowledgeBaseSelection(
        (getKnowledgeBaseIdsFromParts(
          item.payload.userMessageParts as CherryMessagePart[],
        ) ?? []) as string[],
      );
      const queuedModels = (
        (item.payload.mentionedModels as string[] | undefined) ?? []
      )
        .map((modelId: string) =>
          allModels.find((candidate: AdapterModel) => candidate.id === modelId),
        )
        .filter(
          (candidate): candidate is AdapterModel => candidate !== undefined,
        );
      if (queuedModels.length > 0) {
        changeMentionedModelMultiSelectMode(queuedModels.length > 1);
        selectMentionedModels(queuedModels as unknown as Model[]);
      } else {
        restoreMentionedModelSelector();
      }
      handleReasoningEffortChange(
        (item.payload.reasoningEffort as ReasoningEffortOption) ?? 'default',
      );
      setFastMode(item.payload.fastMode === true);
    },
    [
      actionsRef,
      allModels,
      changeMentionedModelMultiSelectMode,
      handleReasoningEffortChange,
      resetHistoryIndex,
      restoreKnowledgeBaseSelection,
      restoreMentionedModelSelector,
      selectMentionedModels,
      setFiles,
      setText,
    ],
  );

  // info 构建编辑后的消息部件
  const buildEditedMessageParts = useCallback(
    async (draft: ComposerSerializedDraft) => {
      const normalizedDraft = trimComposerDraftBoundaryBlankLines(draft);
      const tokenIds = getComposerTokenIds(normalizedDraft.tokens);
      const payloadFiles = files.filter((file) =>
        tokenIds.has(chatComposerTokenId.file(file)),
      );
      if (hasUnsyncedComposerAttachments(files, payloadFiles)) return null;

      const originalFilePartsByTokenId =
        editingOriginalFilePartsByTokenIdRef.current;

      const newFiles = payloadFiles.filter(
        (file) =>
          !originalFilePartsByTokenId.has(chatComposerTokenId.file(file)),
      );
      const [textPart] = createComposerUserMessageParts(normalizedDraft);
      const newFileParts = await buildFilePartsForAttachments(newFiles);
      const rebuiltFileParts = new Map<string, CherryMessagePart>();

      newFileParts.forEach((part, index) => {
        const file = newFiles[index];
        if (file) rebuiltFileParts.set(chatComposerTokenId.file(file), part);
      });

      const messageParts = [
        textPart,
        ...payloadFiles.flatMap((file) => {
          const tokenId = chatComposerTokenId.file(file);
          const originalFilePart = originalFilePartsByTokenId.get(tokenId);
          const filePart = originalFilePart
            ? withComposerFilePartMeta(originalFilePart, file)
            : rebuiltFileParts.get(tokenId);
          return filePart ? [filePart] : [];
        }),
      ];
      const knowledgeBaseIds = selectedKnowledgeBasesInScope
        .filter((base) => tokenIds.has(chatComposerTokenId.knowledge(base)))
        .map((base) => base.id);
      return withKnowledgeScopePart(messageParts, knowledgeBaseIds);
    },
    [files, selectedKnowledgeBasesInScope],
  );

  // info 发送草稿处理
  const handleSendDraft = useCallback(
    async (draft: ComposerSerializedDraft) => {
      if (staleEditingMessage) {
        restoreSavedDraft();
        stopEditing();
        return;
      }

      if (editingMessageForCurrentTopic) {
        const editingSessionId = editingMessageForCurrentTopic.editingSessionId;
        if (editSaveInFlightSessionIdRef.current === editingSessionId) return;

        const isAssistantReply =
          editingMessageForCurrentTopic.message.role === 'assistant';
        if (!chatWrite) {
          toast.error('当前消息操作不可用，请重试。');
          return;
        }

        if (
          isAssistantReply &&
          !canEditAssistantMessageParts(editingMessageForCurrentTopic.parts)
        ) {
          toast.error('当前消息操作不可用，请重试。');
          return;
        }

        editSaveInFlightSessionIdRef.current = editingSessionId;
        setSavingEditingSessionId(editingSessionId);
        try {
          const editedParts = await buildEditedMessageParts(draft);
          if (!editedParts) return;

          const savedParts = isAssistantReply
            ? replaceComposerEditableMessageParts(
                editingMessageForCurrentTopic.parts,
                editedParts,
              )
            : editedParts;
          if (isAssistantReply) {
            await chatWrite.editMessage(
              editingMessageForCurrentTopic.message.id,
              savedParts,
            );
          } else {
            const editedTurnOptions = isMentionedModelSelectorLocked
              ? undefined
              : {
                  reasoningEffort:
                    assistantId && speedControlModel
                      ? resolveComposerReasoningEffort(
                          speedControlModel,
                          reasoningEffort,
                        )
                      : assistantId
                        ? reasoningEffort
                        : 'default',
                  fastMode:
                    fastMode && speedControlModel?.supportsFastMode === true,
                };
            await chatWrite.forkAndResend(
              editingMessageForCurrentTopic.message.id,
              savedParts,
              editedTurnOptions,
            );
          }
          if (
            editingMessageForCurrentTopicRef.current?.editingSessionId ===
            editingSessionId
          ) {
            restoreSavedDraft();
            stopEditing();
          }
        } catch (error) {
          loggerCtx.warn('edited message save failed', {
            error,
            role: editingMessageForCurrentTopic.message.role,
          });
          toast.error('当前消息操作不可用，请重试。');
        } finally {
          if (editSaveInFlightSessionIdRef.current === editingSessionId) {
            editSaveInFlightSessionIdRef.current = null;
            setSavingEditingSessionId((currentSessionId) =>
              currentSessionId === editingSessionId ? null : currentSessionId,
            );
          }
        }
        return;
      }

      if (missingAssistantMessage) {
        toast.error(selectAssistantMessage);
        return;
      }

      if (
        !runtimeModel &&
        !selectedModelForMissingAssistantDefault &&
        !selectedModelForUnlinkedHome
      ) {
        toast.error('请选择模型');
        return;
      }

      if (missingSelectedModelMessage) {
        toast.error(missingSelectedModelMessage);
        return;
      }

      if (sendDisabled) return;
      if (runtimeModelPending) return;
      if (loading && !canSteer) return;

      const payload = buildQueuedPayload(draft);
      if (!payload) return;

      if (canSteer) {
        enqueueFollowup(draft, payload);
        clearCurrentDraft();
        return;
      }

      captureLocalSendScrollEligibility?.();
      if (selectedModelForMissingAssistantDefault) {
        await handleModelSelect(
          selectedModelForMissingAssistantDefault as Model,
        );
      }

      // info 乐观清除草稿作为重入保护，但先快照当前内容
      const previousText = text;
      const previousFiles = files;
      const previousKnowledgeBases = selectedKnowledgeBases;

      clearCurrentDraft();
      const sent = await sendQueuedPayload(payload, true);
      if (!sent) {
        setText(previousText);
        setFiles(previousFiles);
        setSelectedKnowledgeBases(previousKnowledgeBases);
        toast.error('消息发送失败');
      }
    },
    [
      assistantId,
      buildQueuedPayload,
      buildEditedMessageParts,
      canSteer,
      captureLocalSendScrollEligibility,
      chatWrite,
      clearCurrentDraft,
      editingMessageForCurrentTopic,
      editingMessageForCurrentTopicRef,
      enqueueFollowup,
      fastMode,
      files,
      handleModelSelect,
      isMentionedModelSelectorLocked,
      loading,
      missingAssistantMessage,
      missingSelectedModelMessage,
      runtimeModel,
      runtimeModelPending,
      reasoningEffort,
      selectedKnowledgeBases,
      selectedModelForMissingAssistantDefault,
      selectedModelForUnlinkedHome,
      sendDisabled,
      selectAssistantMessage,
      sendQueuedPayload,
      speedControlModel,
      setFiles,
      setSelectedKnowledgeBases,
      setText,
      staleEditingMessage,
      stopEditing,
      restoreSavedDraft,
      text,
    ],
  );

  // info 渲染持久化工具快捷方式
  const renderPersistentToolShortcuts = useCallback(
    ({
      inputAdapter,
      unifiedPanelControl,
    }: {
      inputAdapter?: ComposerInputAdapter;
      unifiedPanelControl?: ComposerUnifiedPanelControl;
    }) => (
      <ComposerToolbarShortcuts
        scope={'chat'}
        pinnedIds={pinnedToolIds}
        onPinnedIdsChange={setPinnedToolIds}
        onResetPinnedIds={resetPinnedToolIds}
        isDefault={pinnedToolsAtDefault}
        customTools={toolbarCustomTools}
        customizeOpen={customizeToolbarOpen}
        onCustomizeOpenChange={setCustomizeToolbarOpen}
        isModelUnavailable={isModelUnavailable}
        inputAdapter={inputAdapter}
        unifiedPanelControl={unifiedPanelControl}
      />
    ),
    [
      customizeToolbarOpen,
      isModelUnavailable,
      pinnedToolIds,
      pinnedToolsAtDefault,
      resetPinnedToolIds,
      setCustomizeToolbarOpen,
      setPinnedToolIds,
      toolbarCustomTools,
    ],
  );

  const controlSlots = renderControls({
    assistantId: selectedAssistantId,
    assistantName,
    assistantEmoji: displayAssistant?.emoji,
    assistantOptions: assistantOptions,
    model: runtimeModel,
    modelPending: runtimeModelPending,
    modelOptions: assistantModels as unknown as Model[],
    providers,
    mentionedModels,
    mentionedModelSelectorValue,
    lockedMentionedModels,
    mentionedModelMultiSelectMode,
    useMentionedModelSelector,
    shouldAutoSelectCreatedAssistant: Boolean(onDraftAssistantChange),
    selectModelLabel: runtimeModelPending ? '加载中...' : '选择模型',
    topBarPortalAvailable,
    topBarPortalIconOnly,
    renderPersistentToolShortcuts,
    onAssistantChange: handleAssistantChange,
    onModelSelect: handleModelSelect as unknown as (
      model: { id: string; name: string } | undefined,
    ) => void,
    onMentionedModelsSelect: handleMentionedModelsSelect as unknown as (
      models: { id: string; name: string }[],
    ) => void,
    onMentionedModelMultiSelectModeChange:
      handleMentionedModelMultiSelectModeChange,
    onMentionedModelSelectorRestore: handleMentionedModelSelectorRestore,
  });

  const sendAccessory = speedControlModel ? (
    <ComposerSpeedControl
      model={speedControlModel}
      reasoningEffort={reasoningEffort}
      fastMode={fastMode}
      onReasoningEffortChange={handleReasoningEffortChange}
      onFastModeChange={setFastMode}
    />
  ) : null;

  const handleQuickPanelOpen = useCallback(() => {
    // info 根面板：引导项 + 全部启动器（root-panel 来源）+ 附加项（自定义工具栏等）
    const launcherItems = getLaunchers('root-panel').map((launcher) =>
      launcherToQuickPanelItem(
        launcher,
        (target, options) => dispatchLauncher(target, options),
        undefined,
        'root-panel',
      ),
    );
    quickPanel.open({
      symbol: '+',
      list: [...rootPanelLeadingItems, ...launcherItems, ...rootPanelAdditionalItems],
    });
  }, [dispatchLauncher, getLaunchers, quickPanel, rootPanelAdditionalItems, rootPanelLeadingItems]);

  if (isMultiSelectMode) return null;

  return (
    <ComposerToolDerivedStateProvider
      couldAddImageFile={canAddImageFile}
      extensions={supportedExts}
      selectableKnowledgeBases={selectableKnowledgeBases}
    >
      <ComposerToolRuntimeHost
        scope={scope}
        model={
          /* info 运行时模型（优先使用实际模型，未指定时用 assistant 信息兜底） */
          (runtimeModel ??
            displayAssistant) as unknown as {
              id: string;
              providerId: string;
              name: string;
            }
        }
        session={{
          agentId: selectedAssistantId ?? undefined,
          sessionId: scopeKey,
          featureType,
        }}
      />
      <ResourceEditDialogEventHost />
      <ComposerPinnedToolsProvider value={pinnedToolIds}>
        <ComposerSurface
          text={text}
          onTextChange={handleTextChange}
          tokens={tokens}
          draftTokens={draftTokens}
          managedTokenKinds={CHAT_MANAGED_TOKEN_KINDS}
          onTokensChange={handleTokensChange}
          suggestionSources={suggestionSources}
          resolveKnowledgeBaseMarker={resolveKnowledgeBaseMarker}
          placeholder={searching ? '翻译中...' : placeholderText}
          sendDisabled={
            (text.trim().length === 0 && files.length === 0) ||
            (loading && !canSteer) ||
            isSavingEdit ||
            sendDisabled ||
            searching ||
            runtimeModelPending ||
            hasPendingReference ||
            !!missingAssistantMessage ||
            !!missingModelMessage ||
            !!missingSelectedModelMessage
          }
          sendBlockedReason={
            isSavingEdit || sendDisabled || hasPendingReference
              ? '加载中...'
              : (missingAssistantMessage ??
                missingModelMessage ??
                missingSelectedModelMessage)
          }
          isLoading={loading}
          onSendDraft={handleSendDraft}
          editingState={
            editingMessageForCurrentTopic
              ? {
                  messageId: editingMessageForCurrentTopic.message.id,
                  highlightKey: editingMessageForCurrentTopic.editingSessionId,
                  onLocate: handleLocateEditingMessage,
                  onCancel: handleCancelEditing,
                }
              : undefined
          }
          onPause={onPause}
          queueContent={
            queuedFollowups.length > 0 ? (
              <QueuedFollowupsDock
                items={queuedFollowups}
                paused={followupPaused}
                onTogglePause={() => setFollowupPaused(!followupPaused)}
                onSteer={async (id) => {
                  const item = queuedFollowups.find((entry) => entry.id === id);
                  if (!item) return;
                  const sent = await sendQueuedPayload(
                    item.payload as unknown as ComposerQueuedMessagePayload,
                  );
                  if (sent) removeFollowup(id);
                  else toast.error('消息发送失败');
                }}
                onEdit={(id) => {
                  const item = queuedFollowups.find((entry) => entry.id === id);
                  if (!item) return;
                  restoreFollowupDraft(item);
                  removeFollowup(id);
                }}
                onRemove={removeFollowup}
                onReorder={reorderFollowups}
              />
            ) : undefined
          }
          supportedExts={supportedExts}
          setFiles={
            setFiles as unknown as React.Dispatch<
              React.SetStateAction<unknown[]>
            >
          }
          filesCount={files.length}
          isExpanded={isExpanded}
          onExpandedChange={setIsExpanded}
          quickPanelEnabled={config.enableQuickPanel ?? true}
          enableDragDrop={config.enableDragDrop ?? true}
          enableSpellCheck={enableSpellCheck ?? false}
          editable={!searching}
          fontSize={fontSize ?? 14}
          narrowMode={forceNarrowLayout || (narrowMode ?? false)}
          onFocus={() => setSearching(false)}
          onActionsChange={handleSurfaceActionsChange}
          isInputHistoryActive={isInputHistoryActive}
          onInputHistoryNavigate={handleInputHistoryNavigate}
          getToolLaunchers={() => getLaunchers()}
          toolLaunchersVersion={toolLaunchersVersion}
          rootPanelLeadingItems={rootPanelLeadingItems}
          rootPanelAdditionalItems={rootPanelAdditionalItems}
          onToolLauncherSelect={(launcher: unknown, options: unknown) =>
            dispatchLauncher(
              launcher as import('../toolLauncher').ComposerToolLauncher,
              options as import('../toolLauncher').ComposerToolLauncherActionOptions,
            )
          }
          deferQuickPanel={deferQuickPanel}
          sendAccessory={sendAccessory}
          onQuickPanelOpen={handleQuickPanelOpen}
          {...controlSlots}
        />
        {/* info 智能文件操作标签（按附件类型生成可点击操作提示，点击插入范本到输入框） */}
        {files.length > 0 && (
          <FileSupportTags
            files={files as unknown as import('../../FileSupportTags').FileSupportTagsProps['files']}
            onInsertText={(text) => {
              actionsRef.current.insertText(text);
            }}
            onRemoveFile={(uid) => {
              setFiles((prev) =>
                (prev as ComposerAttachment[]).filter(
                  (file) => String(file.uid) !== uid,
                ),
              );
            }}
          />
        )}
      </ComposerPinnedToolsProvider>
    </ComposerToolDerivedStateProvider>
  );
};

// =============================================================================
// info ChatComposer — 默认导出
// =============================================================================

const ChatComposer: React.FC<ChatComposerProps> = (props) => {
  return (
    <ChatComposerRoot
      {...props}
      renderControls={
        props.externalContextControls
          ? renderChatInputControls
          : renderChatToolbarControls
      }
    />
  );
};

// info 主场 Composer
export const ChatHomeComposer: React.FC<ChatComposerProps> = (props) => {
  return (
    <ChatComposerRoot
      {...props}
      useMentionedModelSelector
      forceNarrowLayout
      renderControls={
        props.externalContextControls
          ? renderChatHomeInputControls
          : renderChatHomeControls
      }
    />
  );
};

// =============================================================================
// info 导出
// =============================================================================

export default ChatComposer;
