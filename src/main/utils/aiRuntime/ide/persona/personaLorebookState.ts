/**
 * personaLorebookState — 世界书计时效果的线程级持久化。
 *
 * 状态文件位于 personas/<id>/lorebook.state.json，按 threadId 保存
 * sticky/cooldown 区间；写入串行化并清理过期线程。
 */
import { createEmptyLorebookThreadState } from './personaLorebookCore';
import { defaultPersonaStore, type PersonaStore } from './personaStore';
import type {
  LorebookStateFile,
  LorebookThreadState,
  LorebookTimedEffect,
} from './personaLorebookTypes';

/** 状态文件版本 */
const STATE_VERSION = 1;

/** 单个人设最多保留的线程数 */
const MAX_THREADS = 50;

/** 线程状态过期时间（30 天） */
const THREAD_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/** 按人设串行写入队列 */
const writeQueues = new Map<string, Promise<void>>();

/** 读取记录 */
function toRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 归一计时效果 */
function normalizeEffect(raw: unknown): LorebookTimedEffect | null {
  const record = toRecord(raw);
  if (!record) {
    return null;
  }
  const start = record.start;
  const end = record.end;
  if (
    typeof start !== 'number' ||
    !Number.isFinite(start) ||
    typeof end !== 'number' ||
    !Number.isFinite(end)
  ) {
    return null;
  }
  return {
    start: Math.max(0, Math.floor(start)),
    end: Math.max(0, Math.floor(end)),
    protected: record.protected === true,
  };
}

/** 归一效果表 */
function normalizeEffects(raw: unknown): Record<string, LorebookTimedEffect> {
  const record = toRecord(raw);
  if (!record) {
    return {};
  }
  const effects: Record<string, LorebookTimedEffect> = {};
  for (const [key, value] of Object.entries(record)) {
    const effect = normalizeEffect(value);
    if (effect) {
      effects[key] = effect;
    }
  }
  return effects;
}

/**
 * 归一状态文件
 * @param raw 原始值
 * @returns 状态文件
 */
export function normalizeLorebookStateFile(raw: unknown): LorebookStateFile {
  const record = toRecord(raw);
  const rawThreads = toRecord(record?.threads) ?? {};
  const threads: Record<string, LorebookThreadState> = {};
  for (const [threadId, value] of Object.entries(rawThreads)) {
    const thread = toRecord(value);
    if (!thread || !threadId) {
      continue;
    }
    threads[threadId] = {
      turn:
        typeof thread.turn === 'number' && Number.isFinite(thread.turn)
          ? Math.max(0, Math.floor(thread.turn))
          : 0,
      sticky: normalizeEffects(thread.sticky),
      cooldown: normalizeEffects(thread.cooldown),
      updatedAt:
        typeof thread.updatedAt === 'number' && Number.isFinite(thread.updatedAt)
          ? Math.max(0, Math.floor(thread.updatedAt))
          : 0,
    };
  }
  return { version: STATE_VERSION, threads };
}

/** 清理过期与超额线程 */
function pruneThreads(file: LorebookStateFile, now: number): void {
  for (const [threadId, thread] of Object.entries(file.threads)) {
    if (now - thread.updatedAt > THREAD_TTL_MS) {
      delete file.threads[threadId];
    }
  }
  const entries = Object.entries(file.threads);
  if (entries.length <= MAX_THREADS) {
    return;
  }
  entries
    .sort((left, right) => left[1].updatedAt - right[1].updatedAt)
    .slice(0, entries.length - MAX_THREADS)
    .forEach(([threadId]) => {
      delete file.threads[threadId];
    });
}

/**
 * 读取线程状态
 * @param personaId 人设标识
 * @param threadId 线程标识
 * @param store 人设存储
 * @returns 线程状态
 */
export async function readLorebookThreadState(
  personaId: string,
  threadId: string,
  store: PersonaStore = defaultPersonaStore,
): Promise<LorebookThreadState> {
  if (!threadId) {
    return createEmptyLorebookThreadState();
  }
  const file = normalizeLorebookStateFile(await store.readLorebookState(personaId));
  return file.threads[threadId] ?? createEmptyLorebookThreadState();
}

/**
 * 保存线程状态（串行写入 + 过期清理）
 * @param personaId 人设标识
 * @param threadId 线程标识
 * @param state 线程状态
 * @param store 人设存储
 */
export async function saveLorebookThreadState(
  personaId: string,
  threadId: string,
  state: LorebookThreadState,
  store: PersonaStore = defaultPersonaStore,
): Promise<void> {
  if (!threadId) {
    return;
  }
  const previous = writeQueues.get(personaId) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const file = normalizeLorebookStateFile(await store.readLorebookState(personaId));
      file.threads[threadId] = state;
      pruneThreads(file, Date.now());
      await store.writeLorebookState(personaId, file);
    });
  writeQueues.set(personaId, next);
  try {
    await next;
  } finally {
    if (writeQueues.get(personaId) === next) {
      writeQueues.delete(personaId);
    }
  }
}
