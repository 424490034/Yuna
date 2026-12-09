/**
 * petChatMemoryRpc — 桌宠对话记忆读写删 RPC（POST `/ai/petDesktop/chat-memory`）。
 *
 * 动作：`memory:list` / `memory:append` / `memory:appendTurn` / `memory:deletePairs` / `memory:clear` /
 * `memory:residual` / `memory:clearResidual` / `thread:get` / `thread:ensure` / `thread:set` /
 * `policy:set` / `policy:clear`（人设注入走 setHeadlessTurnPolicy，进程内注册表只能主进程写）。
 * 专属线程固定 id `pet-desktop-<instanceId>`：不存在时在主进程会话快照登记，
 * 供首次发送前注册人设策略（会话线程不存在时人设无法注入）。
 * 记忆本体由 petChatMemory（electron-store）持久化，本 handler 只做参数校验与转发。
 */
import type { LogicFuncProps } from '../../../router';
import {
  appendPetMemory,
  appendPetMemoryTurn,
  clearPetMemory,
  clearResidualMemory,
  deletePetMemoryPairs,
  getPetThreadId,
  listPetMemory,
  listResidualMemoryDetailed,
  setPetThreadId,
  type PetChatMemoryMessage,
} from '../../../../petDesktop/petChatMemory';
import {
  readSnapshot,
  relocateThreadSessionFile,
  writeSnapshot,
} from '../../ideAsync/chatRpc';
import { clearHeadlessTurnPolicy, setHeadlessTurnPolicy } from '../../ideAsync/headlessTurnPolicy';
import { folderIdentityOf } from '../../ideAsync/workspaceSnapshot';
import { resolveYunaAiFeatureRoot } from '../../ideAsync/yunaFeatureWorkspaces';
import {
  PET_CHAT_THREAD_PREFIX,
  PET_CHAT_WORKSPACE_FEATURE,
} from '../../../../petDesktop/petThreadConstants';

/** 专属线程 id 前缀（实例级固定，重启后仍指向同一会话） */
const PET_THREAD_ID_PREFIX = PET_CHAT_THREAD_PREFIX;

/** 专属线程标题（侧栏可见，用户可辨识来源） */
const PET_THREAD_TITLE = '桌宠对话';

/** 解析桌宠专属工作区身份键（工作区目录不可用时返回 null） */
const resolvePetWorkspaceRoot = (): string | null => {
  /** 固定桌宠工作区绝对路径 */
  const featureRoot = resolveYunaAiFeatureRoot(PET_CHAT_WORKSPACE_FEATURE);
  return featureRoot ? folderIdentityOf(featureRoot) : null;
};

/** 确保专属线程存在（已登记直接返回；缺失时按固定 id 登记会话） */
const ensurePetThread = (petId: string): string => {
  /** 固定线程 id */
  const threadId = `${PET_THREAD_ID_PREFIX}${petId}`;
  /** 桌宠专属工作区身份键 */
  const workspaceRoot = resolvePetWorkspaceRoot();
  /** 会话快照 */
  const snapshot = readSnapshot();
  /** 已登记的同 id 线程 */
  const existing = snapshot.threads.find((item) => item.id === threadId);
  if (!existing) {
    /** 建线时间 */
    const now = Date.now();
    snapshot.threads.unshift({
      id: threadId,
      title: PET_THREAD_TITLE,
      createdAt: now,
      updatedAt: now,
      previewCount: 0,
      hasUserMessages: false,
      ...(workspaceRoot ? { workspaceRoot } : {}),
    });
    writeSnapshot(snapshot);
    return threadId;
  }
  // info 旧线程自愈：补齐/纠正专属工作区，并迁移原会话文件
  if (workspaceRoot && existing.workspaceRoot !== workspaceRoot) {
    /** 原工作区键（null 表示 untitled） */
    const fromWorkspaceKey = existing.workspaceRoot ?? null;
    existing.workspaceRoot = workspaceRoot;
    writeSnapshot(snapshot);
    void relocateThreadSessionFile(threadId, fromWorkspaceKey, workspaceRoot);
  }
  return threadId;
};

/** 请求体形状 */
interface PetChatMemoryBody {
  /** 动作名 */
  action?: string;
  /** 实例 id */
  petId?: string;
  /** 单条消息（append） */
  message?: PetChatMemoryMessage;
  /** 成对消息（appendTurn；一次原子写入 user+assistant） */
  messages?: PetChatMemoryMessage[];
  /** 待删 ts 列表（deletePairs） */
  tsList?: number[];
  /** 存活实例清单（residual/clearResidual） */
  alivePetIds?: string[];
  /** 专属线程 id（thread:set） */
  threadId?: string;
  /** 系统提示词覆盖（policy:set） */
  systemPrompt?: string;
  /** 历史窗口轮数（policy:set；0=不带历史轮，缺省不限） */
  historyRounds?: number;
  /** 跳过 goal / 通用自动续跑（policy:set） */
  suppressAutoContinuation?: boolean;
}

type PetChatMemoryRpcProps = LogicFuncProps<unknown, PetChatMemoryBody>;

/** 收窄 ts 列表（过滤非数字） */
const asNumberList = (value: unknown): number[] =>
  Array.isArray(value)
    ? value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
    : [];

/** 收窄字符串列表（过滤非字符串） */
const asStringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];

/** 桌宠对话记忆 RPC 入口 */
export default async (requestData: PetChatMemoryRpcProps) => {
  const body = requestData.requestBody?.body ?? {};
  /** 动作名 */
  const action = typeof body.action === 'string' ? body.action : '';
  /** 目标实例 id */
  const petId = typeof body.petId === 'string' ? body.petId : '';
  switch (action) {
    case 'memory:list':
      return { ok: true, messages: listPetMemory(petId) };
    case 'memory:append': {
      const message = body.message;
      if (!message || typeof message !== 'object') {
        return { ok: false, error: 'invalid-message' };
      }
      appendPetMemory(petId, message);
      return { ok: true };
    }
    case 'memory:appendTurn': {
      // info 成对写入：user + assistant 同 ts 一次落盘（半轮记忆不允许残留）
      const messages = Array.isArray(body.messages) ? body.messages : null;
      if (!messages || messages.length === 0) {
        return { ok: false, error: 'invalid-message' };
      }
      appendPetMemoryTurn(petId, messages);
      return { ok: true };
    }
    case 'memory:deletePairs':
      deletePetMemoryPairs(petId, asNumberList(body.tsList));
      return { ok: true };
    case 'memory:clear':
      clearPetMemory(petId);
      return { ok: true };
    case 'memory:residual': {
      /** 存活实例清单 */
      const alivePetIds = asStringList(body.alivePetIds);
      /** 残留明细（实例 id + 消息条数） */
      const orphans = listResidualMemoryDetailed(alivePetIds);
      return { ok: true, petIds: orphans.map((item) => item.petId), orphans };
    }
    case 'memory:clearResidual':
      clearResidualMemory(asStringList(body.alivePetIds));
      return { ok: true };
    case 'thread:get':
      return { ok: true, threadId: getPetThreadId(petId) };
    case 'thread:ensure': {
      // info 专属线程固定 id（pet-desktop-<instanceId>）；已登记复用，否则登记会话并记录映射
      const threadId = ensurePetThread(petId);
      setPetThreadId(petId, threadId);
      return { ok: true, threadId };
    }
    case 'thread:set':
      setPetThreadId(petId, typeof body.threadId === 'string' ? body.threadId : '');
      return { ok: true };
    case 'policy:set': {
      /** 目标线程 id（空值视为无效） */
      const threadId = typeof body.threadId === 'string' ? body.threadId.trim() : '';
      /** 人设系统提示覆盖 */
      const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : '';
      if (!threadId || !systemPrompt.trim()) {
        return { ok: false, error: 'invalid-policy' };
      }
      // info 历史窗口随策略下发：主进程按最近 N 轮裁剪本轮送入模型的历史
      const historyRounds =
        typeof body.historyRounds === 'number' && Number.isFinite(body.historyRounds)
          ? Math.max(0, Math.trunc(body.historyRounds))
          : undefined;
      // info 续跑抑制随策略下发：桌宠专属线程显式跳过 goal / 通用自动续跑
      const suppressAutoContinuation =
        body.suppressAutoContinuation === true ? true : undefined;
      setHeadlessTurnPolicy(threadId, {
        systemPromptOverride: systemPrompt,
        ...(historyRounds !== undefined ? { historyRounds } : {}),
        ...(suppressAutoContinuation !== undefined ? { suppressAutoContinuation } : {}),
      });
      return { ok: true };
    }
    case 'policy:clear':
      clearHeadlessTurnPolicy(typeof body.threadId === 'string' ? body.threadId : '');
      return { ok: true };
    default:
      return { ok: false, error: 'invalid-action' };
  }
};
