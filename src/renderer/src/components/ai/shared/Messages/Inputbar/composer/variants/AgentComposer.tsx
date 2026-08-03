// info Agent Composer 主组件
// info Agent 场景的 Composer 包装器，集成了编辑器、工具运行时、对话控件、速度控件等
// info 参考 AgentComposer.tsx 适配

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip, message } from 'antd';
import { Cable, Settings2, Terminal, ToolCase } from 'lucide-react';
import { Storage } from '../../../../../../../utils/storage';

// info 现有 composer 基础设施导入
import ComposerSurface, {
  type ComposerSurfaceActions,
} from '../ComposerSurface';
import {
  ComposerPinnedToolsProvider,
  ComposerToolDerivedStateProvider,
  ComposerToolRuntimeHost,
  ComposerToolRuntimeProvider,
  useComposerTokenReconcile,
  useComposerToolDispatch,
  useComposerToolLauncherActions,
  useComposerToolLauncherVersion,
  useComposerToolState,
} from '../ComposerToolRuntime';
import { ComposerPanelSymbol } from '../quickPanel/symbols';
import type {
  ComposerToolLauncher,
  ComposerToolLauncherActionOptions,
} from '../toolLauncher';
import { getComposerToolConfig } from '../tools/registry';
import type { ToolContext } from '../tools/types';
import type {
  QuickPanelInputAdapter,
  QuickPanelListItem,
} from '../quickPanel/types';
import { useOptionalQuickPanel } from '../quickPanel/useQuickPanel';
import type { InputHistoryDirection } from '../inputHistoryNavigation';
import { QueuedFollowupsDock } from '../QueuedFollowupsDock';
import type {
  ComposerDraftToken,
  ComposerSerializedDraft,
  ComposerSerializedToken,
} from '../types';
import { type FollowupQueueItem, useFollowupQueue } from '../useFollowupQueue';
import { useInputHistory } from '../useInputHistory';

// info 共享类型（与 composerQueuedPayload 对齐）
import type { FileUIPart } from '../../types';

// info agent 变体专属导入
import { isPathWithinAccessiblePath } from './agent/accessiblePath';
import {
  AgentConversationControls,
  type AgentConversationControlsProps,
  type AgentConversationWorkspace,
} from './agent/AgentConversationControls';
import {
  type AgentComposerDraftCache,
  getAgentDraftCacheKey,
  getAgentDraftTokens,
  getCachedSkillTokens,
  getSkillFromCachedToken,
  readAgentDraftCache,
  writeAgentDraftCache,
} from './agent/agentDraftCache';
import { useAgentResourceMentionSource } from './agent/useAgentResourceMentionSource';
import {
  agentComposerTokenId,
  agentFileToComposerToken,
  agentKnowledgeBaseToComposerToken,
  agentSkillToComposerToken,
  getAgentComposerTokenIds,
} from './agentComposerTokens';

// info 共享控件导入
import {
  COMPOSER_TOOLBAR_CLASS,
  ComposerBelowControls,
  ComposerToolbarControls,
  ComposerToolMenuControls,
} from './shared/ComposerControlScaffolding';
import {
  emptyActions,
  type ProviderActionHandlers,
} from './shared/composerProviderActions';
import {
  buildComposerQueuedPayload,
  getComposerHistoryText,
} from './shared/composerQueuedPayload';
import { useComposerQuoteInsertion } from './shared/composerQuote';
import {
  ComposerSpeedControl,
  resolveComposerReasoningEffort,
} from './shared/ComposerSpeedControl';
import {
  type ComposerToolbarCustomTool,
  ComposerToolbarShortcuts,
} from './shared/ComposerToolbarShortcuts';
import { useComposerFileCapabilities } from './shared/useComposerFileCapabilities';
import { useComposerKnowledgeBaseScope } from './shared/useComposerKnowledgeBaseScope';
import { useComposerToolbarPinnedTools } from './shared/useComposerToolbarPinnedTools';
import { useEntityReferenceMentionItems } from './shared/useEntityReferenceMentionSource';
import { useLatest } from './shared/useLatest';

// ============================================================
// info 本地 stub 类型和工具函数
// info 这些是导入的模块，在 yuan-platform 中暂以本地 stub 替代
// info 后续与后端集成后替换为真实实现
// ============================================================

// info 推理选项类型
type ThinkingOption =
  | 'default'
  | 'none'
  | 'auto'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

// info 对话类型枚举
const TopicType = {
  Session: 'session',
} as const;

// info Agent 实体类型
interface AgentEntity {
  id: string;
  name?: string;
  type?: string;
  model?: string;
  knowledgeBaseIds?: readonly string[];
  configuration?: {
    reasoning_effort?: ThinkingOption;
    icon?: string;
    avatar?: string;
    name?: string;
  } | null;
  workspace?: AgentConversationWorkspace | null;
  workspaceId?: string | null;
}

// info 模型类型
interface Model {
  id: string;
  name: string;
  modelId?: string;
  providerId?: string;
  apiModelId?: string;
  supportsFastMode?: boolean;
  reasoning?: {
    effortOptions?: readonly ThinkingOption[];
    defaultEffort?: ThinkingOption;
  };
}

// info 知识库类型
interface KnowledgeBase {
  id: string;
  name: string;
  description?: string;
}

// info 排队消息载荷类型
interface ComposerQueuedMessagePayload {
  text: string;
  attachments?: unknown[];
  userMessageParts: unknown[];
  reasoningEffort?: ThinkingOption;
  fastMode?: boolean;
}

// info Agent 文件 Part（与 shared FileUIPart 不同，专用于 accessible path 引用）
interface AgentFilePart {
  type: 'file';
  url: string;
  mediaType: string;
  filename: string;
}

// info 本地技能类型
interface LocalSkill {
  name: string;
  description?: string;
  filename: string;
}

// info 对话类型
interface Session {
  id?: string;
  agentId?: string;
  workspace?: AgentConversationWorkspace | null;
  workspaceId?: string | null;
}

// info IPC 输出类型
type OutputFor<T extends string> = T extends 'file.batch_get_metadata'
  ? Record<string, { kind: string; mime: string }>
  : never;

// info Composer 附件类型
interface ComposerAttachment {
  uid: string;
  id: string;
  name: string;
  origin_name?: string;
  path?: string;
  size: number;
  ext?: string;
  type: string;
  fileTokenSourceId?: string;
}

// info 规范文件路径类型
type CanonicalFilePath = string;

// info 简易 class 名拼接工具
const cn = (...classes: (string | false | null | undefined)[]): string =>
  classes.filter(Boolean).join(' ');

// ============================================================
// info 本地 stub — 外部依赖服务
// ============================================================

// info 日志服务 stub
const logger = {
  info: (msg: string, ...args: unknown[]) =>
    console.info(`[AgentComposer] ${msg}`, ...args),
  warn: (msg: string, ...args: unknown[]) =>
    console.warn(`[AgentComposer] ${msg}`, ...args),
};

// info Toast 通知 stub
const toast = {
  error: (msg: string) => message.error(msg),
};

// info 事件服务 stub
const EVENT_NAMES = {
  FOCUS_CHAT_COMPOSER: 'focus:chat:composer',
  SEND_MESSAGE: 'send:message',
} as const;

const EventEmitter = {
  on: (event: string, handler: (payload: unknown) => void) => {
    const wrappedHandler = (e: Event) => {
      const customEvent = e as CustomEvent;
      handler(customEvent.detail);
    };
    window.addEventListener(event, wrappedHandler);
    return () => window.removeEventListener(event, wrappedHandler);
  },
  emit: (event: string, payload: unknown) => {
    window.dispatchEvent(new CustomEvent(event, { detail: payload }));
  },
};

// info IPC API stub
const ipcApi = {
  request: async (channel: string, _payload: unknown): Promise<unknown> => {
    logger.warn(`ipcApi.request not implemented: ${channel}`, _payload);
    return {};
  },
};

// ============================================================
// info 本地 stub — 偏好设置
// ============================================================

// info usePreference stub
const usePreference = <T,>(
  key: string,
): [T | undefined, (value: T) => void] => {
  const [value, setValue] = useState<T | undefined>(() => {
    try {
      return Storage.get(`pref:${key}`) as T | undefined;
    } catch {
      return undefined;
    }
  });

  const setter = useCallback(
    (newValue: T) => {
      setValue(newValue);
      try {
        Storage.set(`pref:${key}`, newValue);
      } catch {
        // info 静默忽略
      }
    },
    [key],
  );

  return [value, setter] as [T | undefined, (value: T) => void];
};

// ============================================================
// info 本地 stub — Agent / Session Hooks
// ============================================================

// info useSession stub
const useSession = (_sessionId: string | null): { session: Session | null } => {
  return { session: null };
};

// info useUpdateSession stub
const useUpdateSession = (): {
  updateSession: (
    params: { id: string; agentId: string },
    opts?: { showSuccessToast?: boolean },
  ) => Promise<void>;
} => {
  const updateSession = useCallback(
    async (
      _params: { id: string; agentId: string },
      _opts?: { showSuccessToast?: boolean },
    ) => {
      logger.warn('updateSession not implemented', _params);
    },
    [],
  );
  return { updateSession };
};

// info useAgent stub
const useAgent = (_agentId: string | null): { agent: AgentEntity | null } => {
  return { agent: null };
};

// info useUpdateAgent stub
const useUpdateAgent = (): {
  updateAgent: (
    params: {
      id: string;
      configuration?: { reasoning_effort?: ThinkingOption };
    },
    opts?: { showSuccessToast?: boolean },
  ) => Promise<AgentEntity | null>;
  updateModel: (
    params: {
      agentId: string;
      modelId: string;
      reasoningEffort?: ThinkingOption;
    },
    opts?: { showSuccessToast?: boolean },
  ) => Promise<AgentEntity | null>;
} => {
  const updateAgent = useCallback(
    async (
      _params: {
        id: string;
        configuration?: { reasoning_effort?: ThinkingOption };
      },
      _opts?: { showSuccessToast?: boolean },
    ) => {
      logger.warn('updateAgent not implemented', _params);
      return null;
    },
    [],
  );
  const updateModel = useCallback(
    async (
      _params: {
        agentId: string;
        modelId: string;
        reasoningEffort?: ThinkingOption;
      },
      _opts?: { showSuccessToast?: boolean },
    ) => {
      logger.warn('updateModel not implemented', _params);
      return null;
    },
    [],
  );
  return { updateAgent, updateModel };
};

// info useModelById stub
const useModelById = (
  _modelId: string | null | undefined,
): { model: Model | null; isLoading: boolean } => {
  return { model: null, isLoading: false };
};

// info useAgentModelFilter stub
const useAgentModelFilter = (
  _agentType?: string,
): ((model: Model) => boolean) | undefined => {
  return undefined;
};

// info useAgentSessionSlashCommands stub
const useAgentSessionSlashCommands = (_sessionId: string): string[] => {
  return [];
};

// info useAgentSessionContextUsage stub
const useAgentSessionContextUsage = (
  _sessionId: string,
  _expectedModels?: string[],
): { percentage: number | null; usage: unknown } => {
  return { percentage: null, usage: null };
};

// info useAgentSessionCompaction stub
const useAgentSessionCompaction = (_sessionId: string): { status: string } => {
  return { status: 'idle' };
};

// info useAgentWorkspaceWarning stub
const useAgentWorkspaceWarning = (
  _workspacePath?: string,
  _enabled?: boolean,
): string | null => {
  return null;
};

// info useAvailableSkills stub
const useAvailableSkills = (
  _agentId: string,
  _workspacePath?: string,
): { skills: LocalSkill[]; refresh: () => Promise<void> } => {
  const refresh = useCallback(async () => {
    logger.warn('refreshAvailableSkills not implemented');
  }, []);
  return { skills: [], refresh };
};

// info useKnowledgeBases stub
const useKnowledgeBases = (): {
  bases: KnowledgeBase[];
  isLoading: boolean;
} => {
  return { bases: [], isLoading: false };
};

// info useTimer stub
const useTimer = (): {
  setTimeoutTimer: (key: string, fn: () => void, delay: number) => void;
  clearTimeoutTimer: (key: string) => void;
} => {
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );

  const setTimeoutTimer = useCallback(
    (key: string, fn: () => void, delay: number) => {
      const existing = timersRef.current.get(key);
      if (existing) clearTimeout(existing);
      timersRef.current.set(key, setTimeout(fn, delay));
    },
    [],
  );

  const clearTimeoutTimer = useCallback((key: string) => {
    const existing = timersRef.current.get(key);
    if (existing) {
      clearTimeout(existing);
      timersRef.current.delete(key);
    }
  }, []);

  return { setTimeoutTimer, clearTimeoutTimer };
};

// info useTopicStreamStatus stub
const useTopicStreamStatus = (
  _topicId: string,
): { isFulfilled: boolean; markSeen: () => void } => {
  const markSeen = useCallback(() => undefined, []);
  return { isFulfilled: false, markSeen };
};

// info useIsActiveTab stub
const useIsActiveTab = (): boolean => {
  return true;
};

// info useCommandHandler stub
const useCommandHandler = (
  _command: string,
  _handler: () => void,
  _options: { enabled: boolean },
): void => {
  // info 预留：后续接入真实命令系统
};

// ============================================================
// info 本地 stub — 上下文使用摘要
// ============================================================

// info 上下文使用颜色
const getAgentContextUsageColor = (_percentage: number): string => '#3b82f6';

// info 上下文使用摘要组件 stub
const ContextUsageSummary: React.FC<{
  usage: unknown;
  percentage: number;
  color: string;
  isCompacting: boolean;
  showCategories: boolean;
}> = () => null;

// ============================================================
// info 本地 stub — 对话顶栏 Portal
// ============================================================

// info 对话顶栏 Portal stub
const ConversationTopBarPortal: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => <>{children}</>;

// info 对话顶栏 Portal 布局 stub
const useConversationTopBarPortalLayout = (): {
  available: boolean;
  iconOnly: boolean;
} => {
  return { available: false, iconOnly: false };
};

// ============================================================
// info 本地 stub — 资源编辑对话框
// ============================================================

// info 资源编辑对话框 stub
const openResourceEditDialog = (_options: {
  kind: string;
  id: string;
  initialTab?: string;
}): void => {
  logger.warn('openResourceEditDialog not implemented', _options);
};

// info 资源编辑对话框事件宿主 stub
const ResourceEditDialogEventHost: React.FC = () => null;

// ============================================================
// info 本地 stub — 工具函数
// ============================================================

// info 构建 Agent 会话主题 ID
const buildAgentSessionTopicId = (sessionId: string): string =>
  `agent-session:${sessionId}`;

// info 获取发送消息快捷键标签
const getSendMessageShortcutLabel = (_shortcut: unknown): string => 'Enter';

// info 推导模型推理强度
const resolveReasoningEffortForModel = (
  model: Model,
  effort: ThinkingOption,
): ThinkingOption | undefined => {
  const options = model?.reasoning?.effortOptions;
  if (options && options.includes(effort)) return effort;
  return 'default';
};

// info 构建文件部分
const buildFilePartsForAttachments = async (
  _attachments: ComposerAttachment[],
): Promise<AgentFilePart[]> => {
  return [];
};

// info 附加 Composer 文件部分元数据
const withComposerFilePartMeta = (
  part: AgentFilePart,
  _attachment: ComposerAttachment,
): AgentFilePart => part;

// info 获取知识库 ID 从部分
const getKnowledgeBaseIdsFromParts = (
  _parts: unknown[],
): string[] | undefined => {
  return undefined;
};

// info 附加知识库作用域部分
const withKnowledgeScopePart = (
  parts: unknown[],
  _knowledgeBaseIds: string[],
): unknown[] => parts;

// info 规范文件路径
const canonicalizeFilePath = (path: string): CanonicalFilePath =>
  path.replace(/\\/g, '/');

// info 创建文件路径句柄
const createFilePathHandle = (path: CanonicalFilePath): string => path;

// info 转换为文件 URL
const toFileUrl = (path: CanonicalFilePath): string => `file://${path}`;

// info 解析唯一模型 ID
const parseUniqueModelId = (modelId: string): { modelId: string } => {
  const parts = modelId.split(':');
  return { modelId: parts[parts.length - 1] ?? modelId };
};

// info 获取快捷面板搜索别名
const getQuickPanelSearchAliases = (
  t: (key: string) => string,
  key: string,
): string[] => {
  return [t(key)];
};

// info 获取 Sketch 图标
const SketchIcon: React.FC<{ size?: number; 'aria-hidden'?: boolean }> = ({
  size = 16,
}) => (
  <span
    style={{ display: 'inline-flex', width: size, height: size }}
    aria-hidden
  >
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      width={size}
      height={size}
    >
      <path d="M12 2L2 7l2 12 8 3 8-3 2-12z" />
      <path d="M2 7l10 5" />
      <path d="M12 22V12" />
      <path d="M22 7l-10 5" />
      <path d="M4 19l8-3" />
      <path d="M12 16l8 3" />
    </svg>
  </span>
);

// ============================================================
// info 常量
// ============================================================

const AGENT_MANAGED_TOKEN_KINDS = [
  'file',
  'knowledge',
  'skill',
] as const satisfies readonly ComposerDraftToken['kind'][];

const AGENT_SKILLS_LAUNCHER_ID = 'agent-skills';
const AGENT_NEW_SESSION_TOOL_ID = 'composer:new-session';
const EMPTY_ACCESSIBLE_PATHS: readonly string[] = [];
const FILE_IPC_BATCH_SIZE = 500;

// ============================================================
// info 类型定义
// ============================================================

type AccessibleAttachment = {
  attachment: ComposerAttachment;
  filePath: CanonicalFilePath;
  index: number;
};

type AgentComposerSessionSnapshot = {
  workspace?: AgentConversationWorkspace | null;
  workspaceId?: string | null;
};

export interface AgentComposerSendBody {
  agentId: string;
  sessionId: string;
  userMessageParts: ComposerQueuedMessagePayload['userMessageParts'];
  reasoningEffort?: ThinkingOption;
  fastMode?: boolean;
}

export type AgentComposerSendOptions = { body?: AgentComposerSendBody };

type Props = {
  agentId: string;
  sessionId: string;
  sessionOverride?: AgentComposerSessionSnapshot;
  resolvedAgent?: AgentEntity;
  resolvedModel?: Model;
  resolvedWorkspaceWarning?: string | null;
  externalContextControls?: boolean;
  sendMessage: (
    message?: { text: string },
    options?: AgentComposerSendOptions,
  ) => Promise<void>;
  captureLocalSendScrollEligibility?: () => void;
  stop: () => Promise<void>;
  onCreateEmptySession?: () => void | Promise<unknown>;
  onAgentChange?: (agentId: string | null) => void | Promise<void>;
  agentChanging?: boolean;
  canChangeAgent?: boolean;
  workspaceId?: string | null;
  onWorkspaceChange?: (workspaceId: string | null) => void | Promise<void>;
  workspaceChanging?: boolean;
  canChangeModel?: boolean;
  isStreaming: boolean;
  sendDisabled?: boolean;
  compactWhenSingleLine?: boolean;
};

type AgentComposerRootProps = Props & {
  renderControls: AgentComposerControlsRenderer;
  forceNarrowLayout?: boolean;
  deferQuickPanel?: boolean;
};

// ============================================================
// info 文件处理工具函数
// ============================================================

const requestAccessiblePathMetadata = async (
  attachments: readonly AccessibleAttachment[],
): Promise<OutputFor<'file.batch_get_metadata'>> => {
  if (attachments.length === 0) return {};

  const chunks: AccessibleAttachment[][] = [];
  for (let i = 0; i < attachments.length; i += FILE_IPC_BATCH_SIZE) {
    chunks.push(attachments.slice(i, i + FILE_IPC_BATCH_SIZE));
  }

  const results = await Promise.all(
    chunks.map((chunk) =>
      ipcApi.request('file.batch_get_metadata', {
        items: chunk.map(({ filePath }) => ({
          key: filePath,
          handle: createFilePathHandle(filePath),
        })),
      }),
    ),
  );

  return Object.assign({}, ...results) as OutputFor<'file.batch_get_metadata'>;
};

const buildAccessiblePathFilePart = (
  attachment: ComposerAttachment,
  filePath: CanonicalFilePath,
  metadataByPath: OutputFor<'file.batch_get_metadata'>,
): AgentFilePart => {
  const metadata = metadataByPath[filePath];
  if (!metadata || metadata.kind !== 'file') {
    throw new Error(
      `Agent workspace reference is not a file: ${attachment.path}`,
    );
  }

  return withComposerFilePartMeta(
    {
      type: 'file',
      url: toFileUrl(filePath),
      mediaType: metadata.mime,
      filename: attachment.origin_name || attachment.name,
    },
    attachment,
  );
};

const buildAgentFilePartsForAttachments = async (
  attachments: ComposerAttachment[],
  accessiblePaths: readonly string[],
): Promise<AgentFilePart[]> => {
  const accessibleAttachments: AccessibleAttachment[] = [];
  const internalizedAttachments: ComposerAttachment[] = [];
  const internalizedIndexes: number[] = [];

  attachments.forEach((attachment, index) => {
    if (
      attachment.path &&
      isPathWithinAccessiblePath(attachment.path, accessiblePaths)
    ) {
      accessibleAttachments.push({
        attachment,
        filePath: canonicalizeFilePath(attachment.path),
        index,
      });
      return;
    }

    internalizedAttachments.push(attachment);
    internalizedIndexes.push(index);
  });

  const [metadataByPath, internalizedFileParts] = await Promise.all([
    requestAccessiblePathMetadata(accessibleAttachments),
    buildFilePartsForAttachments(internalizedAttachments),
  ]);

  const fileParts = new Array<AgentFilePart>(attachments.length);

  accessibleAttachments.forEach(({ attachment, filePath, index }) => {
    fileParts[index] = buildAccessiblePathFilePart(
      attachment,
      filePath,
      metadataByPath,
    );
  });

  internalizedFileParts.forEach((filePart, offset) => {
    const originalIndex = internalizedIndexes[offset];
    if (originalIndex === undefined || !filePart) {
      throw new Error(
        `Failed to build file part for attachment: ${internalizedAttachments[offset]?.path ?? ''}`,
      );
    }
    fileParts[originalIndex] = filePart;
  });

  return fileParts;
};

// ============================================================
// info 技能快捷面板项构建
// ============================================================

const createSkillQuickPanelItems = (
  skills: readonly LocalSkill[],
  options: {
    skillLabel: string;
    onInsertSkill: (
      skill: LocalSkill,
      inputAdapter?: QuickPanelInputAdapter,
    ) => void;
  },
): QuickPanelListItem[] => {
  return skills.map((skill) => ({
    id: agentComposerTokenId.skill(skill),
    label: skill.name,
    description: skill.description ?? undefined,
    icon: <ToolCase size={16} />,
    suffix: options.skillLabel,
    filterText: skill.name,
    searchAliases: [options.skillLabel],
    action: ({ inputAdapter }: { inputAdapter?: QuickPanelInputAdapter }) => {
      options.onInsertSkill(skill, inputAdapter);
    },
  }));
};

// ============================================================
// info 上下文使用量组件
// ============================================================

function getContextUsageModelCandidates(
  model: Model | undefined,
): string[] | undefined {
  if (!model) return undefined;
  return [model.apiModelId, parseUniqueModelId(model.id).modelId].filter(
    (value): value is string => Boolean(value),
  );
}

function AgentComposerContextUsage({
  model,
  sessionId,
}: {
  model?: Model;
  sessionId: string;
}) {
  const { t } = useTranslation();
  const expectedModels = useMemo(
    () => getContextUsageModelCandidates(model),
    [model],
  );
  const { percentage, usage } = useAgentSessionContextUsage(
    sessionId,
    expectedModels,
  );
  const compaction = useAgentSessionCompaction(sessionId);
  if (percentage === null || !usage) return null;

  const isCompacting = compaction.status === 'compacting';
  const ringColor = getAgentContextUsageColor(percentage);

  return (
    <Tooltip
      placement="top"
      title={
        <ContextUsageSummary
          usage={usage}
          percentage={percentage}
          color={ringColor}
          isCompacting={isCompacting}
          showCategories={false}
        />
      }
    >
      <span
        aria-label={`${t('agent.right_pane.info.context_usage')} ${percentage}%`}
        aria-busy={isCompacting || undefined}
        onPointerEnter={() => {
          void ipcApi.request('ai.agent.session.refresh_context_usage', {
            sessionId,
          });
        }}
        className={cn(
          'relative inline-grid size-5 shrink-0 place-items-center rounded-full',
          isCompacting && 'animate-pulse',
        )}
        style={
          {
            '--context-usage-color': ringColor,
            '--context-usage-progress': `${percentage}%`,
            background: `conic-gradient(var(--context-usage-color) var(--context-usage-progress),var(--border-subtle, #e5e7eb) 0)`,
          } as React.CSSProperties
        }
      >
        <span
          aria-hidden
          style={{
            position: 'absolute',
            inset: '2px',
            borderRadius: '50%',
            background: 'var(--card-bg, #fff)',
          }}
        />
      </span>
    </Tooltip>
  );
}

// ============================================================
// info 控件渲染器类型
// ============================================================

type AgentComposerControlProps = Omit<
  AgentConversationControlsProps,
  'side' | 'iconOnly' | 'onAgentDialogCloseAutoFocus'
> & {
  topBarPortalAvailable: boolean;
  topBarPortalIconOnly: boolean;
  leadingControl?: React.ReactNode;
  renderQuickPanelShortcuts?: (args: {
    inputAdapter?: AgentComposerInputAdapter;
    unifiedPanelControl?: AgentComposerUnifiedPanelControl;
  }) => React.ReactNode;
};

type ComposerSurfaceProps = React.ComponentProps<typeof ComposerSurface>;
type AgentComposerControlSlots = Pick<
  ComposerSurfaceProps,
  'renderLeftControls' | 'renderBelowControls' | 'renderCompactControls'
>;
type AgentComposerControlsRenderer = (
  props: AgentComposerControlProps,
) => AgentComposerControlSlots;

type AgentComposerInputAdapter = Parameters<
  NonNullable<ComposerSurfaceProps['renderLeftControls']>
>[0];
type AgentComposerUnifiedPanelControl = Parameters<
  NonNullable<ComposerSurfaceProps['renderLeftControls']>
>[1];

// ============================================================
// info 控件渲染辅助函数
// ============================================================

const restoreAgentComposerInputFocus = (
  inputAdapter: AgentComposerInputAdapter,
) => {
  window.requestAnimationFrame(() => inputAdapter?.focus());
};

const AgentConversationControlsWithAutoFocus = ({
  inputAdapter,
  ...props
}: AgentConversationControlsProps & {
  inputAdapter: AgentComposerInputAdapter;
}) => {
  const onAgentDialogCloseAutoFocus = useCallback(
    () => restoreAgentComposerInputFocus(inputAdapter),
    [inputAdapter],
  );

  return (
    <AgentConversationControls
      {...props}
      onAgentDialogCloseAutoFocus={onAgentDialogCloseAutoFocus}
    />
  );
};

const renderAgentComposerContextControls = (
  props: AgentComposerControlProps,
  inputAdapter: AgentComposerInputAdapter,
  { side, iconOnly }: { side: 'top' | 'bottom'; iconOnly: boolean },
) => {
  const resolvedSide = props.topBarPortalAvailable ? 'bottom' : side;
  const resolvedIconOnly = props.topBarPortalAvailable
    ? props.topBarPortalIconOnly
    : iconOnly;
  const controls = (
    <AgentConversationControlsWithAutoFocus
      {...props}
      side={resolvedSide}
      iconOnly={resolvedIconOnly}
      inputAdapter={inputAdapter}
    />
  );

  return props.topBarPortalAvailable ? (
    <ConversationTopBarPortal>{controls}</ConversationTopBarPortal>
  ) : (
    controls
  );
};

const renderAgentToolbarControls: AgentComposerControlsRenderer = (props) => {
  return {
    renderLeftControls: (inputAdapter, unifiedPanelControl) => {
      const quickPanelShortcuts = props.renderQuickPanelShortcuts?.({
        inputAdapter,
        unifiedPanelControl,
      });

      return (
        <ComposerToolbarControls
          inputAdapter={inputAdapter}
          leading={
            <>
              {props.leadingControl}
              {quickPanelShortcuts}
            </>
          }
          unifiedPanelControl={unifiedPanelControl}
          renderContextControls={({ side, iconOnly }) =>
            renderAgentComposerContextControls(props, inputAdapter, {
              side,
              iconOnly,
            })
          }
        />
      );
    },
    renderCompactControls: (
      inputAdapter: QuickPanelInputAdapter | undefined,
    ) => (
      <>
        {props.topBarPortalAvailable
          ? renderAgentComposerContextControls(props, inputAdapter, {
              side: 'bottom',
              iconOnly: props.topBarPortalIconOnly,
            })
          : null}
        {props.renderQuickPanelShortcuts?.({ inputAdapter })}
      </>
    ),
  };
};

const renderAgentInputControls: AgentComposerControlsRenderer = (props) => {
  return {
    renderLeftControls: (inputAdapter, unifiedPanelControl) => (
      <ComposerToolbarControls
        inputAdapter={inputAdapter}
        leading={
          <>
            {props.leadingControl}
            {props.renderQuickPanelShortcuts?.({
              inputAdapter,
              unifiedPanelControl,
            })}
          </>
        }
        unifiedPanelControl={unifiedPanelControl}
        renderContextControls={() => null}
      />
    ),
    renderCompactControls: (inputAdapter: QuickPanelInputAdapter | undefined) =>
      props.renderQuickPanelShortcuts?.({ inputAdapter }),
  };
};

const renderAgentHomeControls: AgentComposerControlsRenderer = (props) => {
  return {
    renderLeftControls: (inputAdapter, unifiedPanelControl) => {
      const quickPanelShortcuts = props.renderQuickPanelShortcuts?.({
        inputAdapter,
        unifiedPanelControl,
      });

      return (
        <>
          {props.topBarPortalAvailable
            ? renderAgentComposerContextControls(props, inputAdapter, {
                side: 'bottom',
                iconOnly: false,
              })
            : null}
          <div className={COMPOSER_TOOLBAR_CLASS}>
            {props.leadingControl}
            {quickPanelShortcuts}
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
      : (inputAdapter) => (
          <ComposerBelowControls
            renderContextControls={({ side, iconOnly }) =>
              renderAgentComposerContextControls(props, inputAdapter, {
                side,
                iconOnly,
              })
            }
          />
        ),
  };
};

// ============================================================
// info 输入历史工具快照
// ============================================================

interface InputHistoryToolSnapshot {
  files: ComposerAttachment[];
  selectedKnowledgeBases: KnowledgeBase[];
}

// ============================================================
// info AgentComposerInner 组件
// ============================================================

interface InnerProps {
  agent?: AgentEntity;
  model?: Model;
  modelPending?: boolean;
  agentId: string;
  sessionId: string;
  sessionData?: ToolContext['session'];
  workspace?: AgentConversationWorkspace | null;
  workspaceId?: string | null;
  actionsRef: React.MutableRefObject<ProviderActionHandlers>;
  chatSendMessage: Props['sendMessage'];
  captureLocalSendScrollEligibility?: Props['captureLocalSendScrollEligibility'];
  chatStop: Props['stop'];
  onCreateEmptySession?: Props['onCreateEmptySession'];
  onAgentChange?: Props['onAgentChange'];
  agentChanging?: boolean;
  canChangeAgent: boolean;
  onWorkspaceChange?: Props['onWorkspaceChange'];
  workspaceChanging?: boolean;
  canChangeModel: boolean;
  isStreaming: boolean;
  sendDisabled: boolean;
  compactWhenSingleLine: boolean;
  renderControls: AgentComposerControlsRenderer;
  forceNarrowLayout?: boolean;
  deferQuickPanel?: boolean;
  resolvedWorkspaceWarning?: string | null;
}

const AgentComposerInner = ({
  agent,
  model,
  modelPending,
  agentId,
  sessionId,
  sessionData,
  workspace,
  workspaceId,
  actionsRef,
  chatSendMessage,
  captureLocalSendScrollEligibility,
  chatStop,
  onCreateEmptySession,
  onAgentChange,
  agentChanging,
  canChangeAgent,
  onWorkspaceChange,
  workspaceChanging,
  canChangeModel,
  isStreaming,
  sendDisabled,
  compactWhenSingleLine,
  renderControls,
  forceNarrowLayout = false,
  deferQuickPanel = false,
  resolvedWorkspaceWarning,
}: InnerProps) => {
  const { updateAgent, updateModel } = useUpdateAgent();
  const { updateSession } = useUpdateSession();
  const scope = 'agent' as const;
  const config = getComposerToolConfig(scope);
  const { files, isExpanded, selectedKnowledgeBases } = useComposerToolState();
  const { setFiles, setIsExpanded, setSelectedKnowledgeBases, toolsRegistry } =
    useComposerToolDispatch();
  const { getLaunchers, dispatchLauncher } = useComposerToolLauncherActions();
  const toolLaunchersVersion = useComposerToolLauncherVersion();
  const [enableSpellCheck] = usePreference<boolean>('app.spell_check.enabled');
  const [fontSize] = usePreference<number>('chat.message.font_size');
  const [narrowMode] = usePreference<boolean>('chat.narrow_mode');
  const [sendMessageShortcut] = usePreference<string>(
    'chat.input.send_message_shortcut',
  );
  const { available: topBarPortalAvailable, iconOnly: topBarPortalIconOnly } =
    useConversationTopBarPortalLayout();
  const {
    pinnedIds: pinnedToolIds,
    setPinnedIds: setPinnedToolIds,
    resetPinnedIds: resetPinnedToolIds,
    isDefault: pinnedToolsAtDefault,
    customizeOpen: customizeToolbarOpen,
    setCustomizeOpen: setCustomizeToolbarOpen,
    customizePanelItem,
  } = useComposerToolbarPinnedTools('agent.input.toolbar.pinned_tools');
  const { t } = useTranslation();
  const agentModelFilter = useAgentModelFilter(agent?.type);
  const isModelUnavailable = Boolean(agent) && !model && !modelPending;
  const missingModelMessage = isModelUnavailable
    ? t('code.model_required')
    : undefined;
  const { setTimeoutTimer, clearTimeoutTimer } = useTimer();
  const pinnedLauncherIds = useMemo(
    () =>
      pinnedToolIds.map((id) =>
        id === 'skills' ? AGENT_SKILLS_LAUNCHER_ID : id,
      ),
    [pinnedToolIds],
  );
  const initialDraftRef = useRef<AgentComposerDraftCache | null>(null);
  if (initialDraftRef.current === null) {
    initialDraftRef.current = readAgentDraftCache(
      getAgentDraftCacheKey(agentId, sessionId),
    );
  }

  const configuredReasoningEffort =
    agent?.configuration?.reasoning_effort ?? 'default';
  const canonicalReasoningEffort = model
    ? (resolveReasoningEffortForModel(model, configuredReasoningEffort) ??
      'default')
    : configuredReasoningEffort;
  const [reasoningOverride, setReasoningOverride] = useState<{
    agentId: string;
    value: ThinkingOption;
    version: number;
    canonicalAtMutationStart?: ThinkingOption;
  } | null>(null);
  const reasoningMutationVersionRef = useRef(0);
  const pendingReasoningEditRef = useRef<{
    agentId: string;
    version: number;
    effort: ThinkingOption;
  } | null>(null);
  const activeReasoningOverride =
    reasoningOverride &&
    reasoningOverride.agentId === agent?.id &&
    (reasoningOverride.canonicalAtMutationStart === undefined ||
      reasoningOverride.canonicalAtMutationStart === canonicalReasoningEffort)
      ? reasoningOverride
      : null;
  useEffect(() => {
    if (
      !reasoningOverride ||
      reasoningOverride.agentId !== agent?.id ||
      reasoningOverride.canonicalAtMutationStart === undefined ||
      reasoningOverride.canonicalAtMutationStart === canonicalReasoningEffort
    ) {
      return;
    }
    setReasoningOverride((current) =>
      current === reasoningOverride ? null : current,
    );
  }, [agent?.id, canonicalReasoningEffort, reasoningOverride]);
  const reasoningEffort =
    activeReasoningOverride?.value ?? canonicalReasoningEffort;
  const [fastMode, setFastMode] = useState(false);
  const [selectedSkills, setSelectedSkills] = useState<LocalSkill[]>(() =>
    getCachedSkillTokens(initialDraftRef.current?.tokens ?? []).map(
      getSkillFromCachedToken,
    ),
  );
  const draftCacheKey = getAgentDraftCacheKey(agentId, sessionId);
  const [text, setTextState] = useState(
    () => initialDraftRef.current?.text ?? '',
  );
  const [draftTokens, setDraftTokens] = useState<ComposerSerializedToken[]>(
    () => initialDraftRef.current?.tokens ?? [],
  );
  const textRef = useRef(text);
  const draftTokensRef = useRef(draftTokens);
  const sessionTopicId = buildAgentSessionTopicId(sessionId);
  const accessiblePaths =
    (sessionData as { accessiblePaths?: readonly string[] } | undefined)
      ?.accessiblePaths ?? EMPTY_ACCESSIBLE_PATHS;
  const enableResourceMention = accessiblePaths.length > 0;
  const userWorkspacePath =
    workspace?.type === 'user' ? workspace.path : undefined;
  const detectedWorkspaceWarning = useAgentWorkspaceWarning(
    userWorkspacePath,
    resolvedWorkspaceWarning === undefined,
  );
  const workspaceWarning =
    resolvedWorkspaceWarning === null
      ? undefined
      : (resolvedWorkspaceWarning ?? detectedWorkspaceWarning);
  const { skills: availableSkills, refresh: refreshAvailableSkills } =
    useAvailableSkills(agentId, userWorkspacePath);
  const { bases: allKnowledgeBases, isLoading: isKnowledgeBasesLoading } =
    useKnowledgeBases();

  const { canAddImageFile, supportedExts } = useComposerFileCapabilities(model);

  useEffect(() => {
    if (model?.supportsFastMode !== true) setFastMode(false);
  }, [model?.supportsFastMode]);

  const setText = useCallback(
    (
      nextText: string,
      options: {
        persist?: boolean;
        tokens?: readonly ComposerSerializedToken[];
      } = {},
    ) => {
      clearTimeoutTimer('agentComposerSendMessage');
      textRef.current = nextText;
      setTextState(nextText);
      if (options.persist ?? true) {
        writeAgentDraftCache(draftCacheKey, {
          text: nextText,
          tokens: (options.tokens ??
            draftTokensRef.current) as ComposerSerializedToken[],
        });
      }
    },
    [clearTimeoutTimer, draftCacheKey],
  );
  const filesRef = useLatest(files);
  const selectedKnowledgeBasesRef = useLatest(selectedKnowledgeBases);
  const inputHistoryToolsRef = useRef<InputHistoryToolSnapshot | null>(null);
  const applyHistoryDraft = useCallback(
    (
      historyDraft: ComposerSerializedDraft,
      options: { source: 'history' | 'draft' },
    ) => {
      const nextDraftTokens = getAgentDraftTokens(historyDraft.tokens);
      const persistDraft = options.source === 'draft';
      actionsRef.current.replaceDraft?.(historyDraft);
      setText(historyDraft.text, { persist: false });
      setDraftTokens(nextDraftTokens);
      draftTokensRef.current = nextDraftTokens;
      if (persistDraft) {
        writeAgentDraftCache(draftCacheKey, {
          text: historyDraft.text,
          tokens: nextDraftTokens,
        });
      }
      setSelectedSkills(
        getCachedSkillTokens(nextDraftTokens).map(getSkillFromCachedToken),
      );

      if (options.source === 'history') {
        inputHistoryToolsRef.current ??= {
          files: filesRef.current,
          selectedKnowledgeBases: selectedKnowledgeBasesRef.current,
        };
        setFiles([]);
        setSelectedKnowledgeBases([]);
        return;
      }

      const savedTools = inputHistoryToolsRef.current;
      inputHistoryToolsRef.current = null;
      if (!savedTools) return;
      setFiles(savedTools.files);
      setSelectedKnowledgeBases(savedTools.selectedKnowledgeBases);
    },
    [
      actionsRef,
      draftCacheKey,
      filesRef,
      selectedKnowledgeBasesRef,
      setFiles,
      setSelectedKnowledgeBases,
      setText,
    ],
  );
  const {
    isInputHistoryActive,
    navigateHistory,
    resetHistoryIndex,
    saveHistory,
  } = useInputHistory({
    applyDraft: applyHistoryDraft,
  });
  const handleTextChange = useCallback(
    (nextText: string) => {
      resetHistoryIndex();
      inputHistoryToolsRef.current = null;
      setText(nextText, { tokens: actionsRef.current.getDraft?.().tokens });
    },
    [actionsRef, resetHistoryIndex, setText],
  );
  const handleInputHistoryNavigate = useCallback(
    (direction: InputHistoryDirection) =>
      navigateHistory(
        direction,
        actionsRef.current.getDraft?.() ?? { text: '', tokens: [] },
      ),
    [actionsRef, navigateHistory],
  );

  useEffect(() => {
    textRef.current = text;
  }, [text]);

  useEffect(() => {
    draftTokensRef.current = draftTokens;
  }, [draftTokens]);

  const selectedKnowledgeBasesScopeKey = `${sessionTopicId}:${agentId}`;
  const {
    selectableKnowledgeBases,
    selectedKnowledgeBasesInScope,
    resolveKnowledgeBaseMarker,
    restoreKnowledgeBaseSelection,
  } = useComposerKnowledgeBaseScope({
    configuredKnowledgeBaseIds: agent?.knowledgeBaseIds,
    allKnowledgeBases,
    isKnowledgeBasesLoading,
    scopeKey: selectedKnowledgeBasesScopeKey,
    selectedKnowledgeBases,
    setSelectedKnowledgeBases,
    remountsOnScopeChange: true,
  });
  const tokens = useMemo(
    () => [
      ...files.map(agentFileToComposerToken),
      ...selectedKnowledgeBasesInScope.map(agentKnowledgeBaseToComposerToken),
      ...selectedSkills.map(agentSkillToComposerToken),
    ],
    [files, selectedKnowledgeBasesInScope, selectedSkills],
  );
  const skillByFilename = useMemo(
    () => new Map(availableSkills.map((skill) => [skill.filename, skill])),
    [availableSkills],
  );
  const _resolveSkillMarker2 = useCallback(
    (marker: string): ComposerDraftToken | null => {
      const skill = skillByFilename.get(marker);
      return skill ? agentSkillToComposerToken(skill) : null;
    },
    [skillByFilename],
  );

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
      if (topicId !== sessionTopicId) return;
      actionsRef.current.focus?.('end');
    });
  }, [actionsRef, sessionTopicId]);

  const insertSkillToken = useCallback(
    (skill: LocalSkill, inputAdapter?: QuickPanelInputAdapter) => {
      if (!inputAdapter?.insertToken) return;

      const token = agentSkillToComposerToken(skill);
      const exists = selectedSkills.some(
        (selectedSkill) =>
          agentComposerTokenId.skill(selectedSkill) === token.id,
      );
      if (!exists) {
        inputAdapter.insertToken(token);
        setSelectedSkills((prev) =>
          prev.some(
            (selectedSkill) =>
              agentComposerTokenId.skill(selectedSkill) === token.id,
          )
            ? prev
            : [...prev, skill],
        );
      }
      inputAdapter.focus();
    },
    [selectedSkills],
  );

  const skillManageFooterItem = useMemo<QuickPanelListItem>(
    () => ({
      id: 'agent-skills:manage',
      label: t('plugins.manage_skills'),
      icon: <Settings2 size={16} />,
      fixedToBottom: true,
      action: () =>
        openResourceEditDialog({
          kind: 'agent',
          id: agentId,
          initialTab: 'tools.skills',
        }),
    }),
    [agentId, t],
  );

  const skillItems = useMemo<QuickPanelListItem[]>(
    () =>
      createSkillQuickPanelItems(availableSkills, {
        skillLabel: t('plugins.skills'),
        onInsertSkill: insertSkillToken,
      }),
    [availableSkills, insertSkillToken, t],
  );
  const skillPanelItems = useMemo(
    () => [...skillItems, skillManageFooterItem],
    [skillItems, skillManageFooterItem],
  );

  const skillsLauncher = useMemo<ComposerToolLauncher>(() => {
    const skillLabel = t('plugins.skills');
    return {
      id: AGENT_SKILLS_LAUNCHER_ID,
      kind: 'panel',
      sources: ['root-panel'],
      order: 40,
      label: skillLabel,
      icon: <ToolCase />,
      searchAliases: [skillLabel],
      panelSymbol: AGENT_SKILLS_LAUNCHER_ID,
      rootSearchItems: skillItems,
      action: ({ parentPanel, queryAnchor, quickPanel, triggerInfo }) => {
        void refreshAvailableSkills().catch((error) => {
          logger.warn(
            'Failed to refresh available skills when opening the skills panel',
            { error },
          );
        });
        quickPanel.open({
          title: skillLabel,
          list: skillPanelItems,
          symbol: AGENT_SKILLS_LAUNCHER_ID,
          parentPanel,
          queryAnchor,
          triggerInfo: triggerInfo ?? { type: 'button' },
        });
      },
    };
  }, [refreshAvailableSkills, skillItems, skillPanelItems, t]);

  useEffect(
    () =>
      void toolsRegistry.registerLaunchers(AGENT_SKILLS_LAUNCHER_ID, [
        skillsLauncher,
      ]),
    [skillsLauncher, toolsRegistry],
  );

  const quickPanel = useOptionalQuickPanel();
  const skillsPanelVisible =
    quickPanel?.isVisible && quickPanel.symbol === AGENT_SKILLS_LAUNCHER_ID;
  const updateQuickPanelList = quickPanel?.updateList;
  useEffect(() => {
    if (!skillsPanelVisible || !updateQuickPanelList) return;
    updateQuickPanelList(skillPanelItems);
  }, [skillsPanelVisible, skillPanelItems, updateQuickPanelList]);

  const rootPanelTrailingItems = useMemo(
    () => [customizePanelItem],
    [customizePanelItem],
  );

  const _handleRootPanelOpen = useCallback(() => {
    void refreshAvailableSkills().catch((error) => {
      logger.warn(
        'Failed to refresh available skills when opening root panel',
        { error },
      );
    });
  }, [refreshAvailableSkills]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  useComposerQuoteInsertion(actionsRef as any);

  const abortAgentSession = useCallback(async () => {
    logger.info('Aborting agent session', { sessionTopicId });
    await chatStop();
  }, [chatStop, sessionTopicId]);

  const handleAgentChange = useCallback(
    async (nextAgentId: string | null) => {
      if (!nextAgentId || nextAgentId === agentId) return;
      if (onAgentChange) {
        await onAgentChange(nextAgentId);
        return;
      }
      await updateSession(
        { id: sessionId, agentId: nextAgentId },
        { showSuccessToast: false },
      );
    },
    [agentId, onAgentChange, sessionId, updateSession],
  );

  const handleModelSelect = useCallback(
    async (nextModel?: Model) => {
      if (!agent || !canChangeModel || !nextModel || nextModel.id === model?.id)
        return;

      const nextReasoningEffort =
        resolveReasoningEffortForModel(nextModel, reasoningEffort) ?? 'default';
      const pendingReasoningEdit =
        pendingReasoningEditRef.current?.agentId === agent.id
          ? pendingReasoningEditRef.current
          : null;
      const pendingReasoningEffort = pendingReasoningEdit
        ? { reasoningEffort: pendingReasoningEdit.effort }
        : {};
      const previousReasoningOverride = activeReasoningOverride;
      const version = ++reasoningMutationVersionRef.current;
      setReasoningOverride({
        agentId: agent.id,
        value: nextReasoningEffort,
        version,
      });

      const updatedAgent = await updateModel(
        { agentId: agent.id, modelId: nextModel.id, ...pendingReasoningEffort },
        { showSuccessToast: false },
      );
      if (!updatedAgent) {
        setReasoningOverride((current) => {
          if (current?.agentId !== agent.id || current.version !== version)
            return current;
          if (!previousReasoningOverride) return null;

          const previousEditStillPending =
            pendingReasoningEditRef.current?.agentId ===
              previousReasoningOverride.agentId &&
            pendingReasoningEditRef.current.version ===
              previousReasoningOverride.version;
          return previousEditStillPending ||
            previousReasoningOverride.canonicalAtMutationStart !== undefined
            ? previousReasoningOverride
            : {
                ...previousReasoningOverride,
                canonicalAtMutationStart: canonicalReasoningEffort,
              };
        });
        return;
      }
      if (
        pendingReasoningEdit &&
        pendingReasoningEditRef.current?.agentId ===
          pendingReasoningEdit.agentId &&
        pendingReasoningEditRef.current?.version ===
          pendingReasoningEdit.version
      ) {
        pendingReasoningEditRef.current = null;
      }
      setReasoningOverride((current) =>
        current?.agentId === agent.id && current.version === version
          ? null
          : current,
      );
    },
    [
      activeReasoningOverride,
      agent,
      canChangeModel,
      canonicalReasoningEffort,
      model?.id,
      reasoningEffort,
      updateModel,
    ],
  );

  const handleCreateEmptySession = useCallback(() => {
    void onCreateEmptySession?.();
  }, [onCreateEmptySession]);
  const hasNewSessionAction = Boolean(onCreateEmptySession);

  const rootPanelNewSessionItems = useMemo<QuickPanelListItem[]>(() => {
    if (!hasNewSessionAction) return [];

    const label = t('agent.session.new');

    return [
      {
        id: AGENT_NEW_SESSION_TOOL_ID,
        label,
        icon: <SketchIcon size={16} />,
        filterText: label,
        searchAliases: getQuickPanelSearchAliases(t, 'agent.session.new'),
        action: () => {
          handleCreateEmptySession();
        },
      },
    ];
  }, [handleCreateEmptySession, hasNewSessionAction, t]);

  const toolsSession = sessionData;
  const handleReasoningEffortChange = useCallback(
    (option: ThinkingOption) => {
      if (!agent) return;

      const canonicalAtMutationStart = canonicalReasoningEffort;
      const version = ++reasoningMutationVersionRef.current;
      pendingReasoningEditRef.current = {
        agentId: agent.id,
        version,
        effort: option,
      };
      setReasoningOverride({
        agentId: agent.id,
        value: option,
        version,
      });

      void updateAgent(
        {
          id: agent.id,
          configuration: { reasoning_effort: option },
        },
        { showSuccessToast: false },
      ).then((updatedAgent) => {
        if (!updatedAgent) return;

        if (
          pendingReasoningEditRef.current?.agentId === agent.id &&
          pendingReasoningEditRef.current.version === version
        ) {
          pendingReasoningEditRef.current = null;
        }
        setReasoningOverride((current) =>
          current?.agentId === agent.id && current.version === version
            ? {
                ...current,
                value:
                  updatedAgent.configuration?.reasoning_effort ?? 'default',
                canonicalAtMutationStart,
              }
            : current,
        );
      });
    },
    [agent, canonicalReasoningEffort, updateAgent],
  );

  const reconcileTokens = useComposerTokenReconcile({
    scope: scope as 'agent',
    model: model as
      { id: string; providerId: string; name: string } | undefined,
    session: toolsSession,
  });
  const handleTokensChange = useCallback(
    (nextDraftTokens: readonly ComposerSerializedToken[]) => {
      const filteredDraftTokens = getAgentDraftTokens(nextDraftTokens);
      setDraftTokens(filteredDraftTokens);
      draftTokensRef.current = filteredDraftTokens;
      writeAgentDraftCache(draftCacheKey, {
        text: textRef.current,
        tokens: filteredDraftTokens,
      });
      reconcileTokens(nextDraftTokens);

      const skillTokenIds = getAgentComposerTokenIds(nextDraftTokens, 'skill');
      const skillTokens = nextDraftTokens.filter(
        (token) => token.kind === 'skill',
      );
      setSelectedSkills((prev) => {
        const next = prev.filter((skill) =>
          skillTokenIds.has(agentComposerTokenId.skill(skill)),
        );
        const nextIds = new Set(next.map(agentComposerTokenId.skill));
        let changed = next.length !== prev.length;

        for (const token of skillTokens) {
          const skill = availableSkills.find((candidate) => {
            const candidateId = agentComposerTokenId.skill(candidate);
            return (
              candidateId === token.id ||
              candidate.name === token.label ||
              candidate.filename === token.label
            );
          });
          if (!skill) continue;

          const skillId = agentComposerTokenId.skill(skill);
          if (nextIds.has(skillId)) continue;
          next.push(skill);
          nextIds.add(skillId);
          changed = true;
        }

        return changed ? next : prev;
      });
    },
    [availableSkills, draftCacheKey, reconcileTokens],
  );

  const placeholderText = useMemo(
    () =>
      t('agent.input.placeholder', {
        key: getSendMessageShortcutLabel(sendMessageShortcut),
      }),
    [sendMessageShortcut, t],
  );

  const buildQueuedPayload = useCallback(
    (draft: ComposerSerializedDraft): ComposerQueuedMessagePayload | null => {
      const payload = buildComposerQueuedPayload(draft, {
        files: files as FileUIPart[],
        fileTokenId: (file: FileUIPart) => agentComposerTokenId.file({ id: file.uid }),
        extra: () => ({}),
      });
      if (!payload) return null;

      const tokenIds = getAgentComposerTokenIds(draft.tokens);
      const knowledgeBaseIds = selectedKnowledgeBasesInScope
        .filter((base) => tokenIds.has(agentComposerTokenId.knowledge(base)))
        .map((base) => base.id);
      return {
        ...payload,
        userMessageParts: withKnowledgeScopePart(
          [] as unknown[],
          knowledgeBaseIds,
        ),
        reasoningEffort: model
          ? resolveComposerReasoningEffort(model, reasoningEffort)
          : reasoningEffort,
        ...(fastMode && model?.supportsFastMode === true
          ? { fastMode: true }
          : {}),
      } as ComposerQueuedMessagePayload;
    },
    [fastMode, files, model, reasoningEffort, selectedKnowledgeBasesInScope],
  );

  const sendQueuedPayload = useCallback(
    async (
      payload: ComposerQueuedMessagePayload,
      scrollEligibilityCaptured = false,
    ) => {
      if (!scrollEligibilityCaptured) captureLocalSendScrollEligibility?.();
      try {
        const attachments =
          (payload.attachments as ComposerAttachment[] | undefined) ?? [];
        const fileParts = await buildAgentFilePartsForAttachments(
          attachments,
          accessiblePaths,
        );
        await chatSendMessage(
          { text: payload.text },
          {
            body: {
              agentId,
              sessionId,
              userMessageParts: [...payload.userMessageParts, ...fileParts],
              reasoningEffort: payload.reasoningEffort,
              ...(payload.fastMode ? { fastMode: true } : {}),
            },
          },
        );
        void EventEmitter.emit(EVENT_NAMES.SEND_MESSAGE, {
          topicId: sessionTopicId,
        });
        saveHistory(getComposerHistoryText(payload.userMessageParts));
        return true;
      } catch (error: unknown) {
        logger.warn('Failed to send message:', error as Error);
        return false;
      }
    },
    [
      accessiblePaths,
      agentId,
      captureLocalSendScrollEligibility,
      chatSendMessage,
      saveHistory,
      sessionId,
      sessionTopicId,
    ],
  );

  const clearCurrentDraft = useCallback(() => {
    setText('');
    setFiles([]);
    setSelectedSkills([]);
    setDraftTokens([]);
    draftTokensRef.current = [];
    writeAgentDraftCache(draftCacheKey, { text: '', tokens: [] });
    setTimeoutTimer('agentComposerSendMessage', () => setText(''), 500);
    resetHistoryIndex();
    inputHistoryToolsRef.current = null;
  }, [draftCacheKey, resetHistoryIndex, setFiles, setText, setTimeoutTimer]);

  const { isFulfilled: sessionFulfilled, markSeen: markSessionSeen } =
    useTopicStreamStatus(sessionTopicId);
  const {
    items: queuedFollowups,
    enqueue: enqueueFollowup,
    removeId: removeFollowup,
    reorder: reorderFollowups,
    paused: followupPaused,
    setPaused: setFollowupPaused,
  } = useFollowupQueue({
    scopeKey: sessionTopicId,
    isFulfilled: sessionFulfilled,
    markSeen: markSessionSeen,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    onDrain: sendQueuedPayload as any,
    onDrainFailed: () => toast.error(t('chat.input.send_failed')),
  });

  const restoreFollowupDraft = useCallback(
    (item: FollowupQueueItem) => {
      const nextDraftTokens = getAgentDraftTokens(item.draft.tokens);
      resetHistoryIndex();
      inputHistoryToolsRef.current = null;
      actionsRef.current.replaceDraft?.(item.draft);
      setDraftTokens(nextDraftTokens);
      draftTokensRef.current = nextDraftTokens;
      setText(item.draft.text);
      setFiles(
        (item.payload.attachments as ComposerAttachment[] | undefined) ?? [],
      );
      setSelectedSkills(
        getCachedSkillTokens(nextDraftTokens).map(getSkillFromCachedToken),
      );
      restoreKnowledgeBaseSelection(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        getKnowledgeBaseIdsFromParts(item.payload.userMessageParts as any) ??
          [],
      );
      handleReasoningEffortChange(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (item.payload.reasoningEffort as any) ?? 'default',
      );
      setFastMode(item.payload.fastMode === true);
    },
    [
      actionsRef,
      handleReasoningEffortChange,
      resetHistoryIndex,
      restoreKnowledgeBaseSelection,
      setFiles,
      setText,
    ],
  );

  const handleSendDraft = useCallback(
    async (draft: ComposerSerializedDraft) => {
      if (sendDisabled) return;
      if (!model) {
        toast.error(t('code.model_required'));
        return;
      }
      if (workspaceWarning) {
        toast.error(workspaceWarning);
        return;
      }
      const payload = buildQueuedPayload(draft);
      if (!payload) return;

      if (isStreaming) {
        enqueueFollowup(draft, payload);
        clearCurrentDraft();
        return;
      }

      const previousText = draft.text;
      const previousFiles = files;
      const previousSkills = selectedSkills;
      const previousDraftTokens = draftTokensRef.current;

      captureLocalSendScrollEligibility?.();
      clearCurrentDraft();
      const sent = await sendQueuedPayload(payload, true);
      if (!sent) {
        clearTimeoutTimer('agentComposerSendMessage');
        setText(previousText);
        setFiles(previousFiles);
        setSelectedSkills(previousSkills);
        setDraftTokens(previousDraftTokens);
        draftTokensRef.current = previousDraftTokens;
        writeAgentDraftCache(draftCacheKey, {
          text: previousText,
          tokens: previousDraftTokens,
        });
        toast.error(t('chat.input.send_failed'));
      }
    },
    [
      buildQueuedPayload,
      captureLocalSendScrollEligibility,
      clearTimeoutTimer,
      clearCurrentDraft,
      draftCacheKey,
      enqueueFollowup,
      files,
      isStreaming,
      model,
      sendDisabled,
      sendQueuedPayload,
      setFiles,
      setText,
      selectedSkills,
      t,
      workspaceWarning,
    ],
  );

  const { getItems: getEntityReferenceItems, hasPendingReference } =
    useEntityReferenceMentionItems({
      entityType: 'session',
      excludeId: sessionId,
    });
  const resourceMentionSources = useAgentResourceMentionSource({
    accessiblePaths,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    files: files as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setFiles: setFiles as any,
    enabled: enableResourceMention,
    getAdditionalItems: getEntityReferenceItems,
  });

  const toolbarCustomTools = useMemo<ComposerToolbarCustomTool[]>(() => {
    const newSessionLabel = t('agent.session.new');
    const skillLabel = t('plugins.skills');
    const slashCommandsLabel = t('chat.input.slash_commands.title');
    return [
      ...(hasNewSessionAction
        ? [
            {
              id: AGENT_NEW_SESSION_TOOL_ID,
              label: newSessionLabel,
              icon: <SketchIcon size={18} />,
              customizePlacement: 'leading' as const,
              requiresPanel: false,
              onSelect: () => handleCreateEmptySession(),
            },
          ]
        : []),
      {
        id: 'skills',
        label: skillLabel,
        icon: <ToolCase size={18} />,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onSelect: (args: any) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          args?.unifiedPanelControl?.open?.({} as any);
        },
      },
      {
        id: 'slash-commands',
        label: slashCommandsLabel,
        icon: <Terminal size={18} />,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onSelect: (args: any) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          args?.unifiedPanelControl?.open?.({} as any);
        },
      },
      {
        id: ComposerPanelSymbol.McpStatus,
        label: 'MCP',
        icon: <Cable size={18} />,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        onSelect: (args: any) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          args?.unifiedPanelControl?.open?.({} as any);
        },
      },
    ];
  }, [handleCreateEmptySession, hasNewSessionAction, t]);

  const renderQuickPanelShortcuts = useCallback(
    ({
      inputAdapter,
      unifiedPanelControl,
    }: {
      inputAdapter?: AgentComposerInputAdapter;
      unifiedPanelControl?: AgentComposerUnifiedPanelControl;
    }) => (
      <ComposerToolbarShortcuts
        scope={scope as unknown as 'agent'}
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
      scope,
      setCustomizeToolbarOpen,
      setPinnedToolIds,
      toolbarCustomTools,
    ],
  );

  const controlSlots = renderControls({
    agent,
    model,
    workspace,
    workspaceId,
    workspaceWarning: workspaceWarning ?? undefined,
    selectAgentLabel: t('chat.alerts.select_agent'),
    selectModelLabel: t('button.select_model'),
    selectWorkspaceLabel: t('agent.session.workspace_selector.placeholder'),
    agentChanging,
    agentTriggerMode: canChangeAgent ? 'selector' : 'edit',
    shouldAutoSelectCreatedAgent: true,
    topBarPortalAvailable,
    topBarPortalIconOnly,
    canChangeModel,
    onModelSelect: handleModelSelect,
    modelFilter: agentModelFilter,
    renderQuickPanelShortcuts,
    onAgentChange: handleAgentChange,
    onWorkspaceChange,
    workspaceChanging,
  });

  const sendAccessory: ComposerSurfaceProps['sendAccessory'] = (
    <>
      {model ? (
        <ComposerSpeedControl
          model={model}
          reasoningEffort={reasoningEffort}
          fastMode={fastMode}
          onReasoningEffortChange={handleReasoningEffortChange}
          onFastModeChange={setFastMode}
        />
      ) : null}
      <AgentComposerContextUsage model={model} sessionId={sessionId} />
    </>
  );

  return (
    <ComposerToolDerivedStateProvider
      couldAddImageFile={canAddImageFile}
      extensions={supportedExts}
      selectableKnowledgeBases={selectableKnowledgeBases}
    >
      {model && (
        <ComposerToolRuntimeHost
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          scope={scope as any}
          model={
            model as unknown as { id: string; providerId: string; name: string }
          }
          session={toolsSession}
        />
      )}
      <ResourceEditDialogEventHost />
      <ComposerPinnedToolsProvider value={pinnedLauncherIds}>
        <ComposerSurface
          text={text}
          onTextChange={handleTextChange}
          tokens={tokens}
          draftTokens={draftTokens}
          managedTokenKinds={AGENT_MANAGED_TOKEN_KINDS}
          onTokensChange={handleTokensChange}
          resolveKnowledgeBaseMarker={resolveKnowledgeBaseMarker}
          placeholder={placeholderText}
          sendDisabled={
            sendDisabled ||
            hasPendingReference ||
            modelPending ||
            !!missingModelMessage ||
            (text.trim().length === 0 &&
              files.length === 0 &&
              selectedSkills.length === 0)
          }
          sendBlockedReason={
            sendDisabled || hasPendingReference
              ? t('common.loading')
              : missingModelMessage
          }
          isLoading={isStreaming}
          onSendDraft={handleSendDraft}
          onPause={abortAgentSession}
          queueContent={
            <>
              {queuedFollowups.length > 0 ? (
                <QueuedFollowupsDock
                  items={queuedFollowups}
                  paused={followupPaused}
                  onTogglePause={() => setFollowupPaused(!followupPaused)}
                  onSteer={async (id) => {
                    const item = queuedFollowups.find(
                      (entry) => entry.id === id,
                    );
                    if (!item) return;
                    // eslint-disable-next-line @typescript-eslint/no-explicit-any
                    const sent = await sendQueuedPayload(item.payload as any);
                    if (sent) removeFollowup(id);
                    else toast.error(t('chat.input.send_failed'));
                  }}
                  onEdit={(id) => {
                    const item = queuedFollowups.find(
                      (entry) => entry.id === id,
                    );
                    if (!item) return;
                    restoreFollowupDraft(item);
                    removeFollowup(id);
                  }}
                  onRemove={removeFollowup}
                  onReorder={reorderFollowups}
                />
              ) : undefined}
            </>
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
          fontSize={fontSize ?? 14}
          narrowMode={forceNarrowLayout || (narrowMode ?? false)}
          onActionsChange={handleSurfaceActionsChange}
          isInputHistoryActive={isInputHistoryActive}
          onInputHistoryNavigate={handleInputHistoryNavigate}
          getToolLaunchers={() => getLaunchers()}
          toolLaunchersVersion={toolLaunchersVersion}
          suggestionSources={resourceMentionSources}
          rootPanelLeadingItems={rootPanelNewSessionItems}
          rootPanelAdditionalItems={rootPanelTrailingItems}
          onToolLauncherSelect={(launcher, options) =>
            dispatchLauncher(
              launcher as ComposerToolLauncher,
              options as ComposerToolLauncherActionOptions,
            )
          }
          sendAccessory={sendAccessory}
          compactWhenSingleLine={compactWhenSingleLine}
          deferQuickPanel={deferQuickPanel}
          {...controlSlots}
        />
      </ComposerPinnedToolsProvider>
    </ComposerToolDerivedStateProvider>
  );
};

// ============================================================
// info AgentComposerRoot 组件
// ============================================================

const AgentComposerRoot = ({
  agentId,
  sessionId,
  sessionOverride,
  resolvedAgent,
  resolvedModel,
  resolvedWorkspaceWarning,
  externalContextControls = false,
  sendMessage,
  captureLocalSendScrollEligibility,
  stop,
  onCreateEmptySession,
  onAgentChange,
  agentChanging,
  canChangeAgent = false,
  workspaceId,
  onWorkspaceChange,
  workspaceChanging,
  canChangeModel = true,
  isStreaming,
  sendDisabled = false,
  compactWhenSingleLine = false,
  renderControls,
  forceNarrowLayout = false,
  deferQuickPanel = false,
}: AgentComposerRootProps) => {
  const { session: loadedSession } = useSession(
    sessionOverride ? null : sessionId,
  );
  const session = sessionOverride ?? loadedSession;
  const { agent: loadedAgent } = useAgent(
    externalContextControls || resolvedAgent ? null : agentId,
  );
  const agent = resolvedAgent ?? loadedAgent;
  const { model: loadedModel, isLoading: isModelLoading } = useModelById(
    externalContextControls || resolvedModel ? null : agent?.model,
  );
  const sessionModel = resolvedModel ?? loadedModel;
  const actionsRef = useRef<ProviderActionHandlers>({ ...emptyActions });
  const handleNewSessionShortcut = useCallback(() => {
    void onCreateEmptySession?.();
  }, [onCreateEmptySession]);
  const hasNewSessionShortcutAction = Boolean(onCreateEmptySession);

  const isActiveTab = useIsActiveTab();
  useCommandHandler('topic.create', handleNewSessionShortcut, {
    enabled:
      isActiveTab && Boolean(session && agent && hasNewSessionShortcutAction),
  });

  const sessionSlashCommands = useAgentSessionSlashCommands(sessionId);
  const sessionData = useMemo(() => {
    if (!session || !agent) return undefined;
    const accessiblePaths =
      session.workspace?.type === 'user' && session.workspace.path
        ? [session.workspace.path]
        : [];
    return {
      agentId,
      sessionId,
      agentType: agent.type,
      accessiblePaths,
      slashCommands: sessionSlashCommands,
      knowledgeBaseIds: agent.knowledgeBaseIds ?? [],
    };
  }, [session, agent, agentId, sessionId, sessionSlashCommands]);

  const initialState = useMemo(
    () => ({
      mentionedModels: [],
      selectedKnowledgeBases: [],
      files: [] as ComposerAttachment[],
      isExpanded: false,
      couldAddImageFile: false,
      extensions: [] as string[],
    }),
    [],
  );

  if (!session) return null;

  return (
    <ComposerToolRuntimeProvider
      key={`${agentId}:${sessionId}`}
      initialState={initialState}
      actions={{
        onTextChange: (updater: string | ((prev: string) => string)) =>
          actionsRef.current.onTextChange?.(updater),
        addNewTopic: () => {
          void onCreateEmptySession?.();
        },
      }}
    >
      <AgentComposerInner
        agent={agent ?? undefined}
        model={sessionModel ?? undefined}
        modelPending={
          !resolvedModel &&
          (isModelLoading || (externalContextControls && sendDisabled))
        }
        agentId={agentId}
        sessionId={sessionId}
        sessionData={sessionData}
        workspace={session?.workspace ?? null}
        workspaceId={workspaceId ?? session?.workspaceId ?? null}
        actionsRef={actionsRef}
        chatSendMessage={sendMessage}
        captureLocalSendScrollEligibility={captureLocalSendScrollEligibility}
        chatStop={stop}
        onCreateEmptySession={onCreateEmptySession}
        onAgentChange={onAgentChange}
        agentChanging={agentChanging}
        canChangeAgent={canChangeAgent}
        onWorkspaceChange={onWorkspaceChange}
        workspaceChanging={workspaceChanging}
        canChangeModel={canChangeModel}
        isStreaming={isStreaming}
        sendDisabled={sendDisabled}
        compactWhenSingleLine={compactWhenSingleLine}
        renderControls={renderControls}
        forceNarrowLayout={forceNarrowLayout}
        deferQuickPanel={deferQuickPanel}
        resolvedWorkspaceWarning={resolvedWorkspaceWarning}
      />
    </ComposerToolRuntimeProvider>
  );
};

// ============================================================
// info MissingAgentHomeComposer 组件
// ============================================================

type MissingAgentHomeComposerProps = {
  onAgentChange?: (agentId: string | null) => void | Promise<void>;
  agentChanging?: boolean;
};

type MissingAgentHomeComposerInnerProps = MissingAgentHomeComposerProps & {
  actionsRef: React.RefObject<ProviderActionHandlers>;
};

const MissingAgentHomeComposerInner = ({
  onAgentChange,
  agentChanging,
  actionsRef,
}: MissingAgentHomeComposerInnerProps) => {
  const config = getComposerToolConfig(TopicType.Session);
  const { files, isExpanded } = useComposerToolState();
  const { setFiles, setIsExpanded } = useComposerToolDispatch();
  const { getLaunchers, dispatchLauncher } = useComposerToolLauncherActions();
  const toolLaunchersVersion = useComposerToolLauncherVersion();
  const [enableSpellCheck] = usePreference<boolean>('app.spell_check.enabled');
  const [fontSize] = usePreference<number>('chat.message.font_size');
  const [sendMessageShortcut] = usePreference<string>(
    'chat.input.send_message_shortcut',
  );
  const [narrowMode] = usePreference<boolean>('chat.narrow_mode');
  const { available: topBarPortalAvailable, iconOnly: topBarPortalIconOnly } =
    useConversationTopBarPortalLayout();
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const selectAgentMessage = t('chat.alerts.select_agent');
  const handleSurfaceActionsChange = useCallback(
    (actions: ComposerSurfaceActions) => {
      Object.assign(actionsRef.current, actions);
    },
    [actionsRef],
  );
  const handleAgentChange = useCallback(
    async (nextAgentId: string | null) => {
      if (!nextAgentId) return;
      if (text.trim().length > 0) {
        writeAgentDraftCache(getAgentDraftCacheKey(nextAgentId, ''), {
          text,
          tokens: [],
        });
      }
      await onAgentChange?.(nextAgentId);
    },
    [onAgentChange, text],
  );
  const handleBlockedSend = useCallback(() => {
    toast.error(selectAgentMessage);
  }, [selectAgentMessage]);
  const placeholderText = t('agent.input.placeholder', {
    key: getSendMessageShortcutLabel(sendMessageShortcut),
  });
  const controlSlots = renderAgentToolbarControls({
    agent: undefined,
    selectAgentLabel: selectAgentMessage,
    model: undefined,
    selectModelLabel: t('button.select_model'),
    selectWorkspaceLabel: t('agent.session.workspace_selector.placeholder'),
    workspace: undefined,
    workspaceId: null,
    agentChanging,
    agentTriggerMode: 'selector',
    shouldAutoSelectCreatedAgent: true,
    topBarPortalAvailable,
    topBarPortalIconOnly,
    canChangeModel: false,
    onAgentChange: handleAgentChange,
    onModelSelect: () => undefined,
    onWorkspaceChange: undefined,
  });

  return (
    <ComposerToolDerivedStateProvider couldAddImageFile={false} extensions={[]}>
      <ComposerSurface
        text={text}
        onTextChange={setText}
        tokens={[]}
        draftTokens={[]}
        managedTokenKinds={AGENT_MANAGED_TOKEN_KINDS}
        onTokensChange={() => undefined}
        placeholder={placeholderText}
        sendDisabled
        sendBlockedReason={selectAgentMessage}
        isLoading={false}
        onSendDraft={handleBlockedSend}
        onPause={() => undefined}
        supportedExts={[]}
        setFiles={
          setFiles as unknown as React.Dispatch<React.SetStateAction<unknown[]>>
        }
        filesCount={files.length}
        isExpanded={isExpanded}
        onExpandedChange={setIsExpanded}
        quickPanelEnabled={config.enableQuickPanel ?? true}
        enableDragDrop={false}
        enableSpellCheck={enableSpellCheck ?? false}
        fontSize={fontSize ?? 14}
        narrowMode={narrowMode ?? false}
        onActionsChange={handleSurfaceActionsChange}
        getToolLaunchers={() => getLaunchers()}
        toolLaunchersVersion={toolLaunchersVersion}
        onToolLauncherSelect={(launcher, options) =>
          dispatchLauncher(
            launcher as ComposerToolLauncher,
            options as ComposerToolLauncherActionOptions,
          )
        }
        deferQuickPanel
        {...controlSlots}
      />
    </ComposerToolDerivedStateProvider>
  );
};

export const MissingAgentHomeComposer = (
  props: MissingAgentHomeComposerProps,
) => {
  const initialState = useMemo(
    () => ({
      mentionedModels: [],
      selectedKnowledgeBases: [],
      files: [] as ComposerAttachment[],
      isExpanded: false,
      couldAddImageFile: false,
      extensions: [] as string[],
    }),
    [],
  );
  const actionsRef = useRef<ProviderActionHandlers>({ ...emptyActions });

  return (
    <ComposerToolRuntimeProvider
      initialState={initialState}
      actions={{
        onTextChange: (updater: string | ((prev: string) => string)) =>
          actionsRef.current.onTextChange?.(updater),
        addNewTopic: () => undefined,
      }}
    >
      <MissingAgentHomeComposerInner {...props} actionsRef={actionsRef} />
    </ComposerToolRuntimeProvider>
  );
};

// ============================================================
// info AgentComposer 主组件
// ============================================================

// info Composer 状态是 agent 作用域的，切换 agent 时也必须重置草稿和工具运行时
const AgentComposer = (props: Props) => {
  return (
    <AgentComposerRoot
      key={props.agentId}
      {...props}
      deferQuickPanel
      renderControls={
        props.externalContextControls
          ? renderAgentInputControls
          : renderAgentToolbarControls
      }
    />
  );
};

export const AgentHomeComposer = (props: Props) => {
  return (
    <AgentComposerRoot
      key={props.agentId}
      {...props}
      canChangeAgent={props.canChangeAgent ?? true}
      forceNarrowLayout
      renderControls={renderAgentHomeControls}
    />
  );
};

export default AgentComposer;
