// 独立对话组件运行时：内聚线程、流式、审批、模型与输入区状态，外部只需 workspace + surface
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { message } from 'antd';
import type {
  AgentChatColorScheme,
  AgentChatHostAdapter,
  AgentChatSendFn,
  AgentChatRuntimeSnapshot,
  AgentChatSurface,
  AgentChatThreadScope,
  AgentChatVariant,
} from '../types/surface';
import { composerSegmentsStore, useI18n } from '../panelEntry';
import { Theme } from '../vendor/renderer/src/consts/theme';
import { useYunaEmbeddedChat } from './useYunaEmbeddedChat';
import { useEmbeddedChatRail } from './useEmbeddedChatRail';
import { useYunaPanelProps } from './useYunaPanelProps';
import { useYunaModelVision } from './modelBridge';
import { useYunaShellProviders } from './useYunaShellProviders';
import { createAgentChatEnvelopeShell } from './envelopeShell';
import { resolveSurfacePreset } from './surfaces';
import type { YunaPanelProps, YunaShellProviderProps } from './types';
import type { EditorChatRailProps } from '../components/shell/EditorChatRail';
import type { ThreadInfo } from '../types/threadTypes';
import { useAgentChatColorScheme } from '../theme/AgentChatScope';

// 运行时入参
export interface AgentChatRuntimeParams {
  // 工作区根（决定会话归属）
  workspace: string | null;
  // 使用端
  surface: AgentChatSurface;
  // 形态（缺省按 surface 预设）
  variant?: AgentChatVariant;
  // 宿主适配器（可选）
  adapter?: AgentChatHostAdapter;
  // 明暗方案（缺省跟随宿主 data-color-scheme）
  colorScheme?: AgentChatColorScheme;
  // 初始会话 id（缺省取 workspace 最近会话）
  initialThreadId?: string;
  // 面板名称（交互门降级文案用；缺省使用组件内置文案）
  panelLabel?: string;
  // 关闭回调（存在时在顶栏展示关闭按钮）
  onClose?: () => void;
}

// 运行时只读快照
export interface AgentChatRuntimeState {
  // 实际生效的使用端
  surface: AgentChatSurface;
  // 实际生效的形态
  variant: AgentChatVariant;
  // 实际生效的明暗方案
  colorScheme: AgentChatColorScheme;
  // 当前工作区
  workspace: string | null;
  // 当前线程 id
  threadId: string | null;
  // 是否等待回复中
  awaitingReply: boolean;
  // 当前线程消息条数
  messageCount: number;
  // 当前作用域会话列表
  threads: ThreadInfo[];
  // 自动审批是否生效
  autoApproveActive: boolean;
  // 当前发送未支持的 capabilities 字段
  unsupportedCapabilities: readonly string[];
}

// 运行时命令
export interface AgentChatRuntimeActions {
  // 新建会话并切换
  newThread(): Promise<void>;
  // 切换会话
  selectThread(threadId: string): Promise<void>;
  // 刷新会话列表
  refreshThreads(): Promise<void>;
  // 带 capabilities 的发送入口（无会话自动建会）
  send: AgentChatSendFn;
  // 向输入区追加一段文本（元素上下文等注入）
  appendComposerText(text: string): void;
}

// 运行时输出：面板属性可直接喂 AgentChatPanel
export interface AgentChatRuntimeResult {
  // 面板属性
  panelProps: YunaPanelProps;
  // 顶栏（会话 Tab / 历史下拉）属性
  rail: EditorChatRailProps;
  // 壳上下文 Provider 属性
  shellProviders: YunaShellProviderProps;
  // 只读快照
  state: AgentChatRuntimeState;
  // 命令
  actions: AgentChatRuntimeActions;
}

// 解析明暗方案对应的主题枚举
function toTheme(colorScheme: AgentChatColorScheme): Theme {
  return colorScheme === 'dark' ? Theme.Dark : Theme.White;
}

// 组装独立对话运行时；必须在 I18nProvider 内调用
export function useAgentChatRuntime(params: AgentChatRuntimeParams): AgentChatRuntimeResult {
  const { workspace, surface, adapter, colorScheme: explicitColorScheme, initialThreadId, panelLabel, onClose } = params;
  // 实际生效的 surface 预设（含显式 variant 覆盖）
  const preset = useMemo(() => resolveSurfacePreset(surface, params.variant), [surface, params.variant]);
  // 实际生效的明暗方案
  const colorScheme = useAgentChatColorScheme(explicitColorScheme);
  // 翻译函数（由 I18nProvider 提供）
  const { t } = useI18n();
  // 适配器 ref：宿主对象重建不引发订阅/回调失效
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;

  // 本轮联网搜索开关（宿主可通过 Composer 切换；缺省不展示切换行）
  const [webSearch, setWebSearch] = useState<boolean | undefined>(undefined);

  // 轻提示：adapter.notify 优先，缺省走组件内 message
  const notify = useCallback((type: 'info' | 'error', text: string): void => {
    const custom = adapterRef.current?.notify;
    if (custom) {
      custom({ type, text });
      return;
    }
    if (type === 'error') {
      message.error(text);
    } else {
      message.info(text);
    }
  }, []);

  // 解析会话域：adapter 覆写优先，缺省 surface 预设
  const resolveScope = useCallback((): AgentChatThreadScope => {
    const override = adapterRef.current?.threadScope?.();
    if (override && (override.featureType || override.featureContext)) {
      return override;
    }
    return { featureType: preset.featureType };
  }, [preset.featureType]);

  // 信封壳构造器：随 adapter/preset 变化重建
  const createEnvelopeShell = useCallback(
    (baseShell: NonNullable<Window['yunaShell']>) =>
      createAgentChatEnvelopeShell(baseShell, { getScope: resolveScope }),
    [resolveScope],
  );

  // 嵌入会话：线程 / 流式 / 审批 / feature 信封
  const embedded = useYunaEmbeddedChat({
    t,
    threadWorkspaceRoot: workspace ?? undefined,
    cwd: workspace ?? undefined,
    panelLabel,
    webSearch,
    createEnvelopeShell,
  });

  // 当前模型是否支持图片输入
  const imageUploadSupported = useYunaModelVision(embedded.native.currentThreadModelId ?? '');

  // 打开工作区文件：adapter 覆写优先，否则降级为提示
  const handleOpenFile = useCallback(
    (rel: string): void => {
      const openFile = adapterRef.current?.openFile;
      if (openFile) {
        openFile(rel);
        return;
      }
      notify('info', t('agentChat.openFileUnsupported', { path: rel }));
    },
    [notify, t],
  );

  // 面板必填属性（等价 useAgentChatPanelProps 的产物）
  const panelProps = useYunaPanelProps({
    chat: embedded.source,
    native: embedded.native,
    workspacePath: workspace ?? undefined,
    onOpenWorkspaceFile: handleOpenFile,
    imageUploadSupported,
    webSearch,
    onWebSearchChange: setWebSearch,
  });

  // 顶栏属性：线程列表 / 切换 / 新建 / 重命名 / 删除 / 检索
  const rail = useEmbeddedChatRail({
    t,
    shell: embedded.shell,
    threads: embedded.threadsApi.threads.threads,
    currentId: embedded.threadsApi.threads.currentId,
    workspaceRoot: workspace ?? undefined,
    selectThread: embedded.threadsApi.selectThread,
    createThread: embedded.threadsApi.createThread,
    refreshThreads: async () => {
      await embedded.threadsApi.threads.refreshThreads();
    },
    awaitingReply: embedded.native.awaitingReply,
    onClose,
  });

  // 壳上下文（设置、工作区、主题、i18n）
  const shellProviders = useYunaShellProviders({
    theme: toTheme(colorScheme),
    workspacePath: workspace ?? undefined,
  });

  // 当前线程变化时同步通知宿主
  const threadId = embedded.threadsApi.threads.currentId;
  const threadIdRef = useRef<string | null>(threadId);
  useEffect(() => {
    if (threadIdRef.current === threadId) {
      return;
    }
    threadIdRef.current = threadId;
    adapterRef.current?.onThreadChange?.(threadId);
  }, [threadId]);

  // 初始会话：挂载后若指定了初始线程且与当前不同则切换
  const initialConsumedRef = useRef(false);
  useEffect(() => {
    if (initialConsumedRef.current || !initialThreadId) {
      return;
    }
    initialConsumedRef.current = true;
    if (initialThreadId !== threadId) {
      void embedded.threadsApi.selectThread(initialThreadId);
    }
  }, [embedded.threadsApi, initialThreadId, threadId]);

  // 只读快照
  const state = useMemo<AgentChatRuntimeState>(
    () => ({
      surface,
      variant: preset.variant,
      colorScheme,
      workspace,
      threadId,
      awaitingReply: embedded.native.awaitingReply,
      messageCount: embedded.native.persistedMessages.length,
      threads: embedded.threadsApi.threads.threads,
      autoApproveActive: embedded.autoApproveActive,
      unsupportedCapabilities: embedded.unsupportedCapabilities,
    }),
    [
      embedded.autoApproveActive,
      embedded.unsupportedCapabilities,
      colorScheme,
      embedded.native.awaitingReply,
      embedded.native.persistedMessages.length,
      embedded.threadsApi.threads.threads,
      preset.variant,
      surface,
      threadId,
      workspace,
    ],
  );

  // 带 capabilities 的发送：转发到会话层（permissionMode 等策略由会话层归一化）
  const send = useCallback<AgentChatSendFn>(
    async (text, options) => {
      await embedded.source.sendMessage(text, options?.modelId, undefined, options?.capabilities);
    },
    [embedded.source],
  );

  // 向输入区追加文本片段（Edge 元素上下文等宿主注入）
  const appendComposerText = useCallback(
    (text: string): void => {
      const scoped = composerSegmentsStore.forScope(panelProps.composerScope);
      scoped.setMain((prev) => [
        ...prev,
        {
          id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          kind: 'text',
          text,
        },
      ]);
    },
    [panelProps.composerScope],
  );

  // 命令集合
  const actions = useMemo<AgentChatRuntimeActions>(
    () => ({
      newThread: embedded.threadsApi.createThread,
      selectThread: embedded.threadsApi.selectThread,
      refreshThreads: async () => {
        await embedded.threadsApi.threads.refreshThreads();
      },
      send,
      appendComposerText,
    }),
    [
      appendComposerText,
      embedded.threadsApi.createThread,
      embedded.threadsApi.selectThread,
      embedded.threadsApi.threads,
      send,
    ],
  );

  // 诊断快照：供宿主探针读取
  const snapshot = useMemo<AgentChatRuntimeSnapshot>(
    () => ({
      threadId: state.threadId,
      awaitingReply: state.awaitingReply,
      messageCount: state.messageCount,
      autoApproveActive: state.autoApproveActive,
      unsupportedCapabilities: state.unsupportedCapabilities,
    }),
    [
      state.autoApproveActive,
      state.awaitingReply,
      state.messageCount,
      state.threadId,
      state.unsupportedCapabilities,
    ],
  );
  useEffect(() => {
    adapterRef.current?.onStateChange?.(snapshot);
  }, [snapshot]);

  // 对外发送入口注册（宿主可将带 capabilities 的发送挂到自有通道）
  useEffect(() => {
    const register = adapterRef.current?.registerSender;
    if (!register) {
      return undefined;
    }
    const cleanup = register(send);
    return () => {
      if (typeof cleanup === 'function') {
        cleanup();
      }
    };
  }, [send]);

  // 命令集通知：宿主命令式入口（元素上下文注入等）读取最新 actions
  useEffect(() => {
    adapterRef.current?.onActions?.(actions);
  }, [actions]);

  return { panelProps, rail, shellProviders, state, actions };
}
