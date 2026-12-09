/**
 * petChatMemory — 桌宠对话记忆持久化（electron-store `pet-chat-memory`）。
 *
 * 记忆结构：`{ memories: { petId: [{ ts, role, text, attachmentId? }] }, threads: { petId: threadId } }`。
 * 轮次以 ts 成对（user + assistant 共享同一 ts），删除轮次即按 ts 成对删除；
 * 已删除宠物的残留记忆可按存活实例清单列出并一键清理。
 */
import Store from 'electron-store';

/** 单条记忆消息 */
export interface PetChatMemoryMessage {
  /** 轮次时间戳（同轮 user+assistant 共享，成对删除依据） */
  ts: number;
  /** 角色 */
  role: 'user' | 'assistant';
  /** 正文 */
  text: string;
  /** 附件引用（sha256 / 虚拟 relPath；记忆只存 id 不存本体） */
  attachmentId?: string;
  /** 该轮 AI 配的表情包名称（回放历史时用于展示对话气泡配图） */
  meme?: string;
  /** 该轮 AI 表演的动作名（回放历史时用于重演动作） */
  action?: string;
}

/** 单只宠物记忆条目 */
export interface PetChatMemoryEntry {
  /** 实例 id */
  petId: string;
  /** 消息列表（按时间追加） */
  messages: PetChatMemoryMessage[];
}

/** 单只宠物消息上限（防无限增长；超出丢弃最旧） */
const MAX_MESSAGES_PER_PET = 400;

/** 单条正文上限（字符；防超长文本写爆 electron-store） */
const MAX_MESSAGE_TEXT_LENGTH = 4000;

/** 渠道记忆命名空间分隔符（如 `<petId>#whisper`；同一实例的派生记忆不参与残留判定） */
const MEMORY_NAMESPACE_SEPARATOR = '#';

/** 取记忆键的实例归属（去掉渠道后缀；无后缀返回原键） */
const memoryOwnerOf = (key: string): string => {
  /** 分隔符下标 */
  const index = key.indexOf(MEMORY_NAMESPACE_SEPARATOR);
  return index > 0 ? key.slice(0, index) : key;
};

/** 存储 schema */
interface PetChatMemorySchema {
  /** 实例 id → 消息列表 */
  memories: Record<string, PetChatMemoryMessage[]>;
  /** 实例 id → 专属对话线程 id（重启后复用同一线程） */
  threads: Record<string, string>;
}

/** 存储默认值 */
const EMPTY_SCHEMA: PetChatMemorySchema = { memories: {}, threads: {} };

/** 内存存储单例 */
let store: Store<PetChatMemorySchema> | null = null;

/** 获取存储（惰性构造；name 固定 pet-chat-memory） */
const getStore = (): Store<PetChatMemorySchema> => {
  if (!store) {
    store = new Store<PetChatMemorySchema>({ name: 'pet-chat-memory', defaults: EMPTY_SCHEMA });
  }
  return store;
};

/** 读取全部记忆表（脏数据归一为对象） */
const readMemories = (): Record<string, PetChatMemoryMessage[]> => {
  const raw = getStore().get('memories');
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw
    : {};
};

/** 归一化单条消息（非法条目返回 null） */
const normalizeMessage = (raw: unknown): PetChatMemoryMessage | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const ts = typeof rec.ts === 'number' && Number.isFinite(rec.ts) ? rec.ts : 0;
  const role = rec.role === 'assistant' ? 'assistant' : rec.role === 'user' ? 'user' : null;
  // info 正文超长截断：记忆仅作对话上下文，超长条目按上限裁剪防存储膨胀
  const text = typeof rec.text === 'string' ? rec.text.slice(0, MAX_MESSAGE_TEXT_LENGTH) : '';
  if (!role || ts <= 0) {
    return null;
  }
  /** 单条消息（附件引用/配图/动作可选） */
  const message: PetChatMemoryMessage = { ts, role, text };
  if (typeof rec.attachmentId === 'string' && rec.attachmentId.trim()) {
    message.attachmentId = rec.attachmentId;
  }
  if (typeof rec.meme === 'string' && rec.meme.trim()) {
    message.meme = rec.meme.trim();
  }
  if (typeof rec.action === 'string' && rec.action.trim()) {
    message.action = rec.action.trim();
  }
  return message;
};

/** 追加一条记忆消息（同 petId 顺序追加；超上限丢弃最旧） */
export function appendPetMemory(petId: string, message: PetChatMemoryMessage): void {
  appendPetMemoryTurn(petId, [message]);
}

/**
 * 成对追加一轮记忆（user + assistant 一次落盘）。
 *
 * 两条消息共享同一 ts 且只做一次 electron-store 写入，避免两次独立写入间被中断
 * 导致半轮记忆残留；非法条目逐条丢弃，上限裁剪与单条追加同口径。
 */
export function appendPetMemoryTurn(petId: string, messages: readonly PetChatMemoryMessage[]): void {
  const key = petId.trim();
  if (!key || messages.length === 0) {
    return;
  }
  /** 归一化后的消息（非法直接丢弃） */
  const normalized = messages
    .map(normalizeMessage)
    .filter((item): item is PetChatMemoryMessage => item !== null);
  if (normalized.length === 0) {
    return;
  }
  /** 最新记忆表 */
  const memories = readMemories();
  /** 该实例消息列表 */
  const list = (memories[key] ?? []).slice();
  list.push(...normalized);
  memories[key] = list.length > MAX_MESSAGES_PER_PET ? list.slice(-MAX_MESSAGES_PER_PET) : list;
  getStore().set('memories', memories);
}

/** 读取指定实例记忆（按追加顺序；无记忆返回空数组） */
export function listPetMemory(petId: string): PetChatMemoryMessage[] {
  const key = petId.trim();
  if (!key) {
    return [];
  }
  const raw = (readMemories()[key] ?? []) as unknown[];
  return raw.map(normalizeMessage).filter((item): item is PetChatMemoryMessage => item !== null);
}

/** 轮次成对删除（指定 ts 的 user 与 assistant 一并移除） */
export function deletePetMemoryPairs(petId: string, tsList: number[]): void {
  const key = petId.trim();
  /** 待删 ts 集合 */
  const targets = new Set(tsList.filter((ts) => Number.isFinite(ts)));
  if (!key || targets.size === 0) {
    return;
  }
  /** 最新记忆表 */
  const memories = readMemories();
  const list = memories[key];
  if (!list) {
    return;
  }
  memories[key] = list.filter((item) => !targets.has(item.ts));
  if (memories[key].length === 0) {
    delete memories[key];
  }
  getStore().set('memories', memories);
}

/** 清空指定实例记忆 */
export function clearPetMemory(petId: string): void {
  const key = petId.trim();
  if (!key) {
    return;
  }
  /** 最新记忆表 */
  const memories = readMemories();
  if (!(key in memories)) {
    return;
  }
  delete memories[key];
  getStore().set('memories', memories);
}

/** 残留记忆条目（实例 id + 消息条数） */
export interface PetResidualMemory {
  /** 残留记忆键（实例 id 或派生命名空间） */
  petId: string;
  /** 消息条数 */
  messages: number;
}

/** 列出已删除宠物的残留记忆实例 id（存活清单之外的实例；派生命名空间随宿主实例存活） */
export function listResidualMemory(alivePetIds: string[]): string[] {
  /** 存活实例集合 */
  const alive = new Set(alivePetIds.map((id) => id.trim()).filter(Boolean));
  /** 记忆表快照 */
  const memories = readMemories();
  return Object.keys(memories).filter(
    (key) => !alive.has(memoryOwnerOf(key)) && (memories[key] ?? []).length > 0,
  );
}

/** 列出已删除宠物的残留记忆（附消息条数，供对话面板提示条展示） */
export function listResidualMemoryDetailed(alivePetIds: string[]): PetResidualMemory[] {
  /** 存活实例集合 */
  const alive = new Set(alivePetIds.map((id) => id.trim()).filter(Boolean));
  /** 记忆表快照 */
  const memories = readMemories();
  return Object.entries(memories)
    .filter(([key, list]) => !alive.has(memoryOwnerOf(key)) && (list ?? []).length > 0)
    .map(([key, list]) => ({ petId: key, messages: (list ?? []).length }));
}

/** 清理已删除宠物的残留记忆（保留存活实例及其派生命名空间） */
export function clearResidualMemory(alivePetIds: string[]): void {
  /** 存活实例集合 */
  const alive = new Set(alivePetIds.map((id) => id.trim()).filter(Boolean));
  /** 最新记忆表 */
  const memories = readMemories();
  /** 是否发生删除 */
  let changed = false;
  for (const key of Object.keys(memories)) {
    // info 派生命名空间（如 whisper）随宿主实例存活，不按独立实例清理
    if (!alive.has(memoryOwnerOf(key))) {
      delete memories[key];
      changed = true;
    }
  }
  if (changed) {
    getStore().set('memories', memories);
  }
}

/** 读取实例专属对话线程 id（未登记返回空串） */
export function getPetThreadId(petId: string): string {
  const key = petId.trim();
  if (!key) {
    return '';
  }
  const threads = getStore().get('threads');
  if (!threads || typeof threads !== 'object') {
    return '';
  }
  const value = threads[key];
  return typeof value === 'string' ? value : '';
}

/** 写入实例专属对话线程 id（空值清除） */
export function setPetThreadId(petId: string, threadId: string): void {
  const key = petId.trim();
  if (!key) {
    return;
  }
  /** 最新线程映射 */
  const threads = { ...(getStore().get('threads') ?? {}) };
  const value = threadId.trim();
  if (value) {
    threads[key] = value;
  } else {
    delete threads[key];
  }
  getStore().set('threads', threads);
}
