/**
 * Chat Compat Store
 *
 * v0.5.3 会话目录重写后，`useChatStore`（见 `./chat.ts`）只保留会话目录相关
 * 的纯 UI 状态：sessions / currentSessionKey / sessionLabels 等。运行时
 * 消息收发、流式、取消逻辑下沉到 `useAcpChatSessionStore`
 * （见 `./acp-chat-session.ts`），模型目录改为按需拉取（`apis/model`）。
 *
 * yuan 自己的跨功能 composer 组件
 * （`components/ai/shared/Messages/Inputbar/composer/`）以及 OpenClaw App
 * 仍引用旧 `ChatState` 上的运行时 API：`sending` / `sendMessage` /
 * `abortRun` / `switchChatModel` / `loadModelCatalog` / `chatModelOverrides` /
 * `modelCatalog*` / `defaultModelId`。为避免改动 v0.5.3 的核心 `useChatStore`
 * （保持与 ClawX 一致），这里提供一个 **兼容层 store**，把这些成员重新
 * 暴露给消费方，内部委托到新的运行时 store / API。
 *
 * 不破坏 v0.5.3 核心逻辑：本文件不修改 `useChatStore`，只是平行的另一个
 * zustand store。
 */
import { create } from 'zustand';
import type { ModelCatalogItem } from '../apis/model';
import { useAcpChatSessionStore } from './acp-chat-session';
import { useChatStore } from './chat';
import { openClawRequest } from '../lib/openclaw-request';
import { NodeIPCServerUrl } from '../../../consts/request';

/**
 * composer 旧版 sendMessage 的请求参数契约。
 *
 * 旧 `ChatState.sendMessage(params: SendMessageParams)` 的签名（见
 * `stores/chat/runtime-send-actions.ts`）。保留该形态以最小化 composer
 * 改动，compat store 内部再转换成 `AcpChatPromptPayload`。
 */
export interface SendMessageParams {
  text: string;
  /**
   * 旧版附件结构（composer 已 stage 好的本地文件）。compat store 会将其
   * 映射为 `AcpPromptMediaItem[]`。
   */
  attachments?: Array<{
    fileName: string;
    mimeType: string;
    fileSize: number;
    /** 已 stage 到磁盘的路径 */
    stagedPath: string;
    preview: string | null;
  }>;
  /** 目标子智能体（旧版多智能体路由；新架构下由 sessionKey 承载） */
  targetAgentId?: string | null;
  /** Claude skills 注入 */
  skills?: string[];
}

/** compat store 状态形态：与旧 ChatState 上的运行时成员一一对应。 */
export interface ChatCompatState {
  // ── 运行时状态（委托 useAcpChatSessionStore） ──
  /** 是否正在发送/接收（镜像 ACP session 的 sending） */
  sending: boolean;
  /** 发送消息（委托 useAcpChatSessionStore.sendPrompt） */
  sendMessage: (params: SendMessageParams) => Promise<void>;
  /** 中止当前生成（委托 useAcpChatSessionStore.cancel） */
  abortRun: () => Promise<void>;

  // ── 模型目录（本地缓存 + 按需拉取） ──
  /** 缓存的模型目录 */
  modelCatalog: ModelCatalogItem[];
  /** 模型目录是否正在加载 */
  modelCatalogLoading: boolean;
  /** 模型目录是否已加载过（区分未加载和加载后为空） */
  modelCatalogLoaded: boolean;
  /** 系统默认模型 ID（sessions.list 的 defaults.model，格式 provider/model） */
  defaultModelId: string | null;
  /** 加载模型目录（调用 /openclaw/models/catalog） */
  loadModelCatalog: () => Promise<void>;

  // ── 会话模型覆盖（乐观更新 + 后端持久化） ──
  /** 每个会话的模型覆盖映射 (sessionKey → modelId) */
  chatModelOverrides: Record<string, string>;
  /** 切换会话模型（乐观更新 + OpenClawSessionsPatch 持久化） */
  switchChatModel: (sessionKey: string, modelId: string) => Promise<void>;
}

/**
 * 解析目标 sessionKey。
 *
 * 旧版 `sendMessage` 支持通过 `targetAgentId` 路由到某个子智能体的 main
 * 会话；新架构下 ACP sendPrompt 必须指定一个已存在的 sessionKey。这里
 * 沿用旧逻辑：若指定了 targetAgentId，则解析到
 * `agent:<agentId>:main`；否则使用 chat store 的当前会话。
 */
function resolveTargetSessionKey(targetAgentId?: string | null): string | null {
  if (targetAgentId) {
    return `agent:${targetAgentId}:main`;
  }
  return null;
}

export const useChatCompatStore = create<ChatCompatState>((set, get) => ({
  // ── 运行时状态 ──
  sending: false,
  sendMessage: async (params) => {
    const { text, attachments, targetAgentId } = params;
    const trimmed = text.trim();
    // 与旧版一致：空文本且无附件时直接返回，不触发发送
    if (!trimmed && (!attachments || attachments.length === 0)) return;

    // 解析目标 sessionKey：targetAgentId 优先，否则回退当前会话
    const overrideKey = resolveTargetSessionKey(targetAgentId);
    const sessionKey = overrideKey ?? useChatStore.getState().currentSessionKey;

    const acp = useAcpChatSessionStore.getState();
    // 切到目标会话（与旧版 buildSessionSwitchPatch 语义一致：跨会话发送时先切会话）
    if (overrideKey && overrideKey !== useChatStore.getState().currentSessionKey) {
      useChatStore.getState().switchSession(overrideKey);
    }

    // 确保当前 ACP active session 与目标一致；若 ACP 还没有加载过该会话，
    // sendPrompt 会因 activeSessionKey 不匹配而拒绝。这里做一次轻量的
    // prepare，保证发送链路不中断。
    if (acp.activeSessionKey !== sessionKey) {
      await acp.loadSession({
        sessionKey,
        workspaceRoot: acp.workspaceRoot ?? '',
        cwd: acp.cwd ?? '',
        createIfMissing: true,
      });
    }

    // composer 的附件结构 → ACP 媒体结构
    const media = attachments && attachments.length > 0
      ? attachments.map((a) => ({
          filePath: a.stagedPath,
          // stagingId 新架构下由 main 侧补全，renderer 只给一个占位
          stagingId: a.stagedPath,
          fileName: a.fileName,
          mimeType: a.mimeType,
        }))
      : undefined;

    await useAcpChatSessionStore.getState().sendPrompt({
      sessionKey,
      cwd: useAcpChatSessionStore.getState().cwd ?? '',
      message: trimmed || (media && media.length > 0 ? 'Process the attached file(s).' : ''),
      ...(media ? { media } : {}),
    });
  },
  abortRun: async () => {
    await useAcpChatSessionStore.getState().cancel();
  },

  // ── 模型目录 ──
  modelCatalog: [],
  modelCatalogLoading: false,
  modelCatalogLoaded: false,
  defaultModelId: null,
  loadModelCatalog: async () => {
    if (get().modelCatalogLoading) return;
    set({ modelCatalogLoading: true });
    try {
      const response = await openClawRequest<{ result?: ModelCatalogItem[] }>({
        url: NodeIPCServerUrl.OpenClawModelsCatalog,
        data: {},
      });
      const catalog = Array.isArray(response.result) ? response.result : [];
      set({ modelCatalog: catalog, modelCatalogLoaded: true });
    } catch (err) {
      console.warn('[useChatCompatStore.loadModelCatalog] Failed to load model catalog:', err);
      set({ modelCatalogLoaded: true });
    } finally {
      set({ modelCatalogLoading: false });
    }
  },

  // ── 会话模型覆盖 ──
  chatModelOverrides: {},
  switchChatModel: async (sessionKey, modelId) => {
    /* 保存旧值用于回滚 */
    const previousModelId = get().chatModelOverrides[sessionKey];
    set((s) => ({
      chatModelOverrides: { ...s.chatModelOverrides, [sessionKey]: modelId },
    }));
    try {
      await openClawRequest<{ success: boolean; error?: string }>({
        url: NodeIPCServerUrl.OpenClawSessionsPatch,
        data: { sessionKey, model: modelId },
      });
    } catch (err) {
      console.warn('[useChatCompatStore.switchChatModel] Failed to persist model override:', err);
      /* 回滚乐观更新 */
      set((s) => {
        const overrides = { ...s.chatModelOverrides };
        if (previousModelId !== undefined) {
          overrides[sessionKey] = previousModelId;
        } else {
          delete overrides[sessionKey];
        }
        return { chatModelOverrides: overrides };
      });
    }
  },
}));

/**
 * 将 useAcpChatSessionStore.sending 镜像到 compat store。
 *
 * compat store 的 `sending` 是快照值；为了让 `useChatCompatStore((s) => s.sending)`
 * 的订阅者随 ACP 实时变化，这里订阅 ACP store 并把变化同步过来。模块加载时
 * 建立一次订阅即可，整个应用生命周期有效。
 */
useAcpChatSessionStore.subscribe((state, prev) => {
  if (state.sending !== prev.sending) {
    useChatCompatStore.setState({ sending: state.sending });
  }
});
// 初始化一次，避免首屏 sending 未同步
useChatCompatStore.setState({ sending: useAcpChatSessionStore.getState().sending });
