/**
 * petChatModel — 桌宠对话契约与纯函数（类型 + 人设/提示词/动作标签/记忆轮/配图选择）。
 *
 * 纯逻辑与 React 解耦便于单测；hook（usePetChat）只负责编排与 RPC 调用。
 */

/** 单条记忆消息（与主进程 petChatMemory 同构） */
export interface PetChatMessage {
  /** 轮次时间戳（同轮 user+assistant 共享） */
  ts: number;
  /** 角色 */
  role: 'user' | 'assistant';
  /** 正文 */
  text: string;
  /** 附件引用（sha256 / 虚拟 relPath） */
  attachmentId?: string;
}

/** 发送附件（图片/文件引用；只影响本轮记忆不进气泡） */
export interface PetChatAttachment {
  /** 附件 id（记忆只存 id） */
  attachmentId: string;
  /** 附件虚拟相对路径（随 parts 派发给模型） */
  relPath: string;
  /** 附件种类 */
  kind: 'image_ref' | 'file_ref';
  /** 完整 sha256（可选；主进程据此判定附件在附加后是否被改动） */
  sha256?: string;
}

/** 单轮发送结果 */
export interface PetChatReply {
  /** 是否成功 */
  ok: boolean;
  /** 回复正文（已剥离动作标签） */
  text: string;
  /** 解析出的动作名（须在动作清单内） */
  action?: string;
  /** 选中的表情包名称（chatImageEnabled 时） */
  image?: string;
  /** 失败原因 */
  error?: string;
}

/** 表情包目录清单（名称→描述映射；放图即扩展） */
export interface PetMemeManifest {
  /** 条目列表 */
  entries: Array<{ name: string; description: string }>;
}

/** 三层人设候选（实例级 → pack 级 → 内置默认） */
export interface PetPersonaLayers {
  /** 实例级人设 */
  instance?: string;
  /** pack 条目级人设 */
  pack?: string;
  /** 内置默认人设（缺省用内置文案） */
  default?: string;
}

/** 内置默认人设 */
export const PET_DEFAULT_PERSONA =
  '你是一只陪伴用户写代码的桌面小宠物，说话简短、温柔、可爱，不打扰用户工作。';

/** 按三层优先级取最高优先级非空人设 */
export const resolvePetPersona = (layers: PetPersonaLayers): string => {
  const instance = layers.instance?.trim() ?? '';
  if (instance) {
    return instance;
  }
  const pack = layers.pack?.trim() ?? '';
  if (pack) {
    return pack;
  }
  return layers.default?.trim() || PET_DEFAULT_PERSONA;
};

/** 组装历史摘要（按追加顺序逐条「角色：正文」；空历史返回空串） */
export const buildHistoryDigest = (messages: readonly PetChatMessage[]): string =>
  messages
    .map((item) => `${item.role === 'user' ? '用户' : '桌宠'}：${item.text}`)
    .join('\n');

/** 组装 systemPromptOverride（人设 + 记忆轮说明 + 历史摘要 + 当下环境行） */
export const buildSystemPrompt = (
  persona: string,
  memoryRounds: number,
  envLine: string,
  historyDigest = '',
): string => {
  /** 生效人设 */
  const effectivePersona = persona.trim() || PET_DEFAULT_PERSONA;
  /** 记忆轮说明 */
  const memoryLine =
    memoryRounds > 0
      ? `对话时请衔接最近 ${memoryRounds} 轮历史，保持人称与事实一致。`
      : '本轮不携带历史对话，按全新话题回应。';
  /** 历史摘要（裁剪后；空值省略） */
  const digest = historyDigest.trim();
  /** 环境行（空值省略） */
  const env = envLine.trim();
  return [
    effectivePersona,
    memoryLine,
    digest ? `最近对话：\n${digest}` : '',
    env ? `当下：${env}` : '',
  ]
    .filter((line) => line.length > 0)
    .join('\n\n');
};

/** 动作标签解析（名称须在动作清单内才采纳并剥离） */
export const parseActionTag = (
  reply: string,
  allowedActions: readonly string[],
): { text: string; action?: string } => {
  /** 动作标签匹配 */
  const match = /\[动作[:：]\s*([^\]]+)\]/.exec(reply);
  if (!match) {
    return { text: reply };
  }
  /** 标签内动作名 */
  const name = match[1].trim();
  if (!allowedActions.includes(name)) {
    return { text: reply };
  }
  /** 剥离标签后的正文 */
  const text = reply.replace(match[0], '').trim();
  return { text, action: name };
};

/** 按轮成对截取最近 N 轮（0=不带；N 超出总轮数时返回全量） */
export const trimMemoryRounds = (
  history: readonly PetChatMessage[],
  rounds: number,
): PetChatMessage[] => {
  if (rounds <= 0) {
    return [];
  }
  /** 用户轮下标（轮边界） */
  const userIndices = history
    .map((item, index) => (item.role === 'user' ? index : -1))
    .filter((index) => index >= 0);
  if (userIndices.length === 0) {
    return [];
  }
  if (rounds >= userIndices.length) {
    return [...history];
  }
  /** 窗口起点（第 N 个最近用户轮） */
  const start = userIndices[userIndices.length - rounds];
  return history.slice(start);
};

/** 从 memes 清单按回复关键词选图（上限 0=不限；无命中回落窗口首图） */
export const pickMeme = (
  manifest: PetMemeManifest,
  replyText: string,
  limit: number,
): string | null => {
  /** 可选窗口（上限收缩） */
  const window = limit > 0 ? manifest.entries.slice(0, limit) : manifest.entries;
  if (window.length === 0) {
    return null;
  }
  for (const entry of window) {
    /** 描述关键词命中 */
    const hit = entry.description
      .split(/\s+/)
      .filter((word) => word.length > 0)
      .some((word) => replyText.includes(word));
    if (hit) {
      return entry.name;
    }
  }
  return window[0].name;
};

/**
 * 解析 memes 清单（目录为空/格式非法回落空清单，即无图）。
 * 支持两种落盘形态：`{ 名称: 描述 }` 映射与 `[{ name, description }]` 数组。
 */
export const parseMemeManifest = (raw: unknown): PetMemeManifest => {
  if (Array.isArray(raw)) {
    /** 数组形态条目 */
    const entries = raw
      .map((item) => {
        if (!item || typeof item !== 'object') {
          return null;
        }
        const rec = item as Record<string, unknown>;
        const name = typeof rec.name === 'string' ? rec.name.trim() : '';
        if (!name) {
          return null;
        }
        return {
          name,
          description: typeof rec.description === 'string' ? rec.description : '',
        };
      })
      .filter((item): item is { name: string; description: string } => item !== null);
    return { entries };
  }
  if (raw && typeof raw === 'object') {
    /** 映射形态条目（名称→描述；下划线前缀为说明键，不参与筛选） */
    const entries = Object.entries(raw as Record<string, unknown>)
      .filter(([name]) => !name.trim().startsWith('_'))
      .map(([name, description]) => ({
        name: name.trim(),
        description: typeof description === 'string' ? description : '',
      }))
      .filter((item) => item.name.length > 0);
    return { entries };
  }
  return { entries: [] };
};
