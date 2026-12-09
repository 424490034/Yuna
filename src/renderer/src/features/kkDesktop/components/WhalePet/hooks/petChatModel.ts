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
  /** 该轮 AI 配的表情包名称（历史面板回放配图） */
  meme?: string;
  /** 该轮 AI 表演的动作名（历史面板重演动作） */
  action?: string;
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

/** 历史里回填的配图/动作标记（只回填 assistant：让它记得自己前几轮配过哪张图、演过什么动作） */
const historyMarkersOf = (message: PetChatMessage): string => {
  if (message.role !== 'assistant') {
    return '';
  }
  const lines: string[] = [];
  if (message.action) {
    lines.push(`[动作:${message.action}]`);
  }
  if (message.meme) {
    lines.push(`[图:${message.meme}]`);
  }
  return lines.length > 0 ? `\n${lines.join('\n')}` : '';
};

/** 组装历史摘要（按追加顺序逐条「角色：正文」；助手条目回填配图/动作标记；空历史返回空串） */
export const buildHistoryDigest = (messages: readonly PetChatMessage[]): string =>
  messages
    .map((item) => `${item.role === 'user' ? '用户' : '桌宠'}：${item.text}${historyMarkersOf(item)}`)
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

/** 表情包候选条目 */
export interface PetMemeEntry {
  /** 名称（配置键 = 图片文件名去扩展名） */
  name: string;
  /** 给模型看的描述 */
  description: string;
}

/** 清单 → 候选条目（保留配置顺序） */
export const memeEntries = (manifest: PetMemeManifest): PetMemeEntry[] =>
  manifest.entries.map((entry) => ({ name: entry.name, description: entry.description }));

/** 按「对话配图张数上限」截断候选池（0/非法=不限；池序即配置书写顺序） */
export const limitMemeEntries = (entries: PetMemeEntry[], limit: number): PetMemeEntry[] => {
  const count = Math.floor(Number(limit));
  if (!Number.isFinite(count) || count <= 0) {
    return entries;
  }
  return entries.slice(0, count);
};

/** 模型选图校验：只在池内命中时才认（防幻觉名称） */
export const matchMeme = (entries: PetMemeEntry[], name: string): PetMemeEntry | undefined => {
  const key = String(name ?? '').trim();
  return key ? entries.find((entry) => entry.name === key) : undefined;
};

/** 配图标记：`[图:名称]` 附在回复末尾（容忍全角冒号与空白） */
const IMAGE_TAG = /\[图[:：]\s*([^\]\n]+?)\s*\]\s*$/;

/** 从模型回复里取配图（命中池内才采纳并剥离标记；否则正文原样保留） */
export const extractChatImage = (
  text: string,
  entries: PetMemeEntry[],
): { text: string; image?: string } => {
  const match = IMAGE_TAG.exec(text);
  if (!match) {
    return { text };
  }
  const hit = matchMeme(entries, match[1] ?? '');
  const body = text.slice(0, match.index).trim();
  if (!hit || !body) {
    return { text };
  }
  return { text: body, image: hit.name };
};

/** 表情包清单 → 给模型看的候选列表（一行一张：名称 + 描述） */
export const memeCatalog = (entries: PetMemeEntry[]): string =>
  entries.map((entry) => `- ${entry.name}：${entry.description}`).join('\n');

/** 配图指令：附在 user 正文之后（模型自己就是宠物，旁白口吻它不会照做） */
export const buildImageInstruction = (entries: PetMemeEntry[]): string =>
  '\n\n[配图] 回复结尾可选附一张表情包给用户看，从下列清单里挑最贴合当前语境的：\n' +
  memeCatalog(entries) +
  '\n挑中就在回复最后另起一行写 [图:名称]（名称原样照抄）；没有合适的就完全不要写这个标记。';

/** 动作指令：与配图指令并列附在 user 正文之后 */
export const buildActionInstruction = (names: readonly string[]): string =>
  '\n\n[动作] 回复结尾可选做一个动作给用户看，从下列清单里挑最贴合当前语境的：\n' +
  names.map((name) => `- ${name}`).join('\n') +
  '\n挑中就在回复最后另起一行写 [动作:名称]（名称原样照抄）；没有合适的就完全不要写这个标记。';

/** 动作标记（全局正则带 lastIndex，复用会漏匹配：每次新建） */
const ACTION_TAG = /\[动作[:：]\s*([^\]\n]+?)\s*\]/g;

/** 从模型回复里取动作：所有标记都剥掉，只在命中白名单时采纳第一个 */
export const extractChatAction = (
  text: string,
  names: readonly string[],
): { text: string; action?: string } => {
  let action: string | undefined;
  let tagged = false;
  const cleaned = text.replace(ACTION_TAG, (_tag, raw: string) => {
    tagged = true;
    const name = raw.trim();
    if (action === undefined && names.includes(name)) {
      action = name;
    }
    return '';
  });
  if (!tagged) {
    return { text };
  }
  const body = cleaned
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
  return action === undefined ? { text: body } : { text: body, action };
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
