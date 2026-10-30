// info 嵌入会话测试桩状态：流式仓库 + 线程/消息最小状态

// info 消息最小结构
export interface EmbeddedChatMessage {
  // info 角色
  role: 'user' | 'assistant';
  // info 正文
  content: string;
  // info 失败态
  status?: 'failed' | 'aborted';
}

// info 线程摘要
export interface EmbeddedThreadRow {
  // info 线程 id
  id: string;
  // info 线程标题
  title: string;
  // info 线程级模型覆盖（空=回落全局默认）
  modelId?: string;
}

// info 测试桩共享状态
export const embeddedChatState = {
  // info 流式正文
  streaming: '',
  // info 流式思考正文
  thinking: '',
  // info 工具参数预览
  toolPreview: null as unknown,
  // info 实时工具块
  liveBlocks: { blocks: [] as unknown[] },
  // info 等待模型输出
  awaitingReply: false,
  // info 流式线程 id
  streamingThreadId: null as string | null,
  // info 各线程思考耗时
  thoughtSeconds: {} as Record<string, number>,
  // info 线程列表
  threads: [{ id: 't1', title: '会话一' }] as EmbeddedThreadRow[],
  // info 当前线程
  currentId: 't1' as string | null,
  // info 当前线程消息
  messages: [] as EmbeddedChatMessage[],
  // info 消息所属线程
  messagesThreadId: 't1' as string | null,
  // info 审批卡
  toolApproval: null as { approvalId: string; toolName: string } | null,
  // info 最后一轮用量
  lastTurnUsage: null as unknown,
};

// info 解析函数式/直接值更新器
export function applyUpdater<T>(current: T, updater: T | ((prev: T) => T)): T {
  return typeof updater === 'function' ? (updater as (prev: T) => T)(current) : updater;
}

// info 流式仓库桩（与 streamingStore 同形）
export const embeddedChatStreamingStore = {
  // info 读取流式正文
  getStreaming: (): string => embeddedChatState.streaming,
  // info 写入流式正文
  setStreaming: (updater: string | ((prev: string) => string)) => {
    embeddedChatState.streaming = applyUpdater(embeddedChatState.streaming, updater);
  },
  // info 写入流式思考
  setStreamingThinking: (updater: string | ((prev: string) => string)) => {
    embeddedChatState.thinking = applyUpdater(embeddedChatState.thinking, updater);
  },
  // info 写入工具参数预览
  setStreamingToolPreview: (updater: unknown) => {
    embeddedChatState.toolPreview = applyUpdater(embeddedChatState.toolPreview, updater);
  },
  // info 写入实时工具块
  setLiveAssistantBlocks: (updater: unknown) => {
    embeddedChatState.liveBlocks = applyUpdater(embeddedChatState.liveBlocks, updater) as {
      blocks: unknown[];
    };
  },
  // info 清空实时工具块
  resetLiveBlocks: () => {
    embeddedChatState.liveBlocks = { blocks: [] };
  },
};
