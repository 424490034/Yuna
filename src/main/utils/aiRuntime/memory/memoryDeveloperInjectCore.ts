/**
 * memoryDeveloperInjectCore — 记忆 developer 块注入面与 legacy bank 救援钩子
 *
 * 职责（W4 知识库等价层）：
 * - K6 注入面：renderMemoryDeveloperBlock 将「记忆摘要 + 沉淀教训」合并为单一 developer
 *   块，两段共享 summaryInjectionTokenLimit 单一预算（token*4 字符折算；摘要耗尽预算时
 *   教训先弃置，空摘要时教训独占预算），双空零注入；
 * - 双缓存：createMemoryDeveloperInstructionsCache 提供按会话键与按项目根两级的
 *   快照/渲染值缓存承接（会话内跨轮复用同一字节串，护前缀缓存）；
 * - K7 救援钩子：extendRecallWithLegacyBanks 扫描历史 bank id 派生缺陷遗留的旧 bank
 *   （probe 判定全部行 cwd 匹配才召回、扫描上限 64、损坏静默跳过），仅扩召回集合，
 *   不触碰写入 bank。
 */

import { truncateApproxTokens } from './memoryScopeSettings';
import { createLearnedLessonsStore, type LearnedLessonsStoreOptions } from './learnedLessonsStore';

/** 记忆摘要注入共享 token 预算缺省值 */
export const DEFAULT_SUMMARY_INJECTION_TOKEN_LIMIT = 5000;

/**
 * 从记忆根构建 learned 槽位独立数据源快照（K6 偏差②收口接线）：
 * learned.md 沉淀教训经二次中立化后作为 learned 槽位数据，
 * 摘要缺失时教训独占共享预算（renderMemoryDeveloperBlock 预算语义承接）。
 * @param memoryRoot 记忆根目录
 * @param storeOptions 存储上限配置（可注入）
 * @returns 快照（summary 恒缺省由调用方填充；learned 为中立化文本，空为无教训）
 */
export async function readLearnedSnapshotFromRoot(
  memoryRoot: string,
  storeOptions?: LearnedLessonsStoreOptions,
): Promise<{ summary?: string; learned?: string }> {
  const store = createLearnedLessonsStore(memoryRoot, storeOptions);
  const learned = await store.readLessonsNeutralized();
  return learned ? { learned } : {};
}

/** 会话记忆快照（摘要与沉淀教训两槽位） */
export interface MemoryDeveloperSnapshot {
  /** 记忆摘要段（缺省/空白视为无摘要） */
  summary?: string;
  /** 沉淀教训段（缺省/空白视为无教训） */
  learned?: string;
}

/** 双缓存条目（会话键绑定 + 快照 + 渲染值） */
export interface MemoryDeveloperCacheEntry {
  /** 绑定的会话键（键漂移视为新会话不命中） */
  sessionKey: string;
  /** 渲染值（undefined 表示零注入） */
  value: string | undefined;
}

/**
 * 构造记忆 developer 块双缓存（按会话键 Map + 按项目根 Map）。
 * @returns 缓存读写句柄
 */
export function createMemoryDeveloperInstructionsCache(): {
  getSession: (sessionKey: string) => MemoryDeveloperCacheEntry | undefined;
  setSession: (sessionKey: string, entry: MemoryDeveloperCacheEntry) => void;
  clearSession: (sessionKey: string) => void;
  getRootSnapshot: (rootKey: string) => MemoryDeveloperSnapshot | undefined;
  setRootSnapshot: (rootKey: string, snapshot: MemoryDeveloperSnapshot | undefined) => void;
} {
  /** 会话级缓存（键 = 会话键） */
  const bySession = new Map<string, MemoryDeveloperCacheEntry>();
  /** 根级快照缓存（键 = 项目根） */
  const byRoot = new Map<string, MemoryDeveloperSnapshot | undefined>();
  return {
    getSession: (sessionKey) => bySession.get(sessionKey),
    setSession: (sessionKey, entry) => {
      bySession.set(sessionKey, entry);
    },
    clearSession: (sessionKey) => {
      bySession.delete(sessionKey);
    },
    getRootSnapshot: (rootKey) => byRoot.get(rootKey),
    setRootSnapshot: (rootKey, snapshot) => {
      byRoot.set(rootKey, snapshot);
    },
  };
}

/**
 * 渲染记忆 developer 块：摘要与教训合并为单一注入块，共享 token 预算。
 * 预算耗尽时教训先弃置；空摘要时教训独占预算；双空返回 undefined（零注入）。
 * @param snapshot 记忆快照（摘要 + 教训）
 * @param options tokenLimit 缺省取共享预算缺省值
 * @returns developer 块文本；无可注入内容时 undefined
 */
export function renderMemoryDeveloperBlock(
  snapshot: MemoryDeveloperSnapshot,
  options?: { tokenLimit?: number },
): string | undefined {
  const limit =
    typeof options?.tokenLimit === 'number' && Number.isFinite(options.tokenLimit) && options.tokenLimit > 0
      ? Math.floor(options.tokenLimit)
      : DEFAULT_SUMMARY_INJECTION_TOKEN_LIMIT;
  const summaryRaw = snapshot.summary?.trim() ?? '';
  const learnedRaw = snapshot.learned?.trim() ?? '';
  if (!summaryRaw && !learnedRaw) {
    return undefined;
  }

  // info 摘要先占预算：截断附省略号可能略超上限，教训预算按实际摘要长度折算并钳零
  const summaryOut = summaryRaw ? truncateApproxTokens(summaryRaw, limit).trim() : '';
  const learnedBudget = Math.max(0, limit - Math.ceil(summaryOut.length / 4));
  const learnedOut =
    learnedRaw && learnedBudget > 0 ? truncateApproxTokens(learnedRaw, learnedBudget).trim() : '';
  if (!summaryOut && !learnedOut) {
    return undefined;
  }

  // info 合并块分段渲染：摘要段在前，教训段仅在有预算余量时出现
  const sections: string[] = [];
  if (summaryOut) {
    sections.push(`【记忆上下文（跨会话沉淀，可能与当前状态过时；引用前先核对）】\n${summaryOut}`);
  }
  if (learnedOut) {
    sections.push(`【沉淀教训（历史经验，使用前核对当前仓库）】\n${learnedOut}`);
  }
  return sections.join('\n\n');
}

/** legacy bank 扫描上限（ pathological 目录不拖垮召回启动） */
export const LEGACY_BANK_SCAN_LIMIT = 64;

/** legacy bank 救援参数（候选列举与单 bank 匹配判定均注入，存储形态无关） */
export interface LegacyBankScanParams {
  /** 当前已解析的召回 bank 集合 */
  resolvedBanks: readonly string[];
  /** 列举候选 bank 名（目录缺失/不可读返回空数组） */
  listBanks: () => Promise<readonly string[]>;
  /** 单 bank 救援判定：全部行 cwd 匹配返回 true；损坏/不可读抛错或返回 false */
  probeBank: (bankName: string) => Promise<boolean>;
  /** 扫描上限（缺省 64） */
  scanLimit?: number;
}

/**
 * 扩展召回集合（K7 救援钩子）：逐个扫描候选 bank，probe 判定安全的旧 bank 追加进
 * 召回集合。仅返回扩展后的召回列表，不改变入参数组、不产生写入面。
 * @param params 救援参数
 * @returns 扩展后的召回 bank 集合（无新增时原集返回）
 */
export async function extendRecallWithLegacyBanks(
  params: LegacyBankScanParams,
): Promise<readonly string[]> {
  let candidates: readonly string[];
  try {
    candidates = await params.listBanks();
  } catch {
    return params.resolvedBanks;
  }
  const have = new Set(params.resolvedBanks);
  const extras: string[] = [];
  let scanned = 0;
  const limit = params.scanLimit ?? LEGACY_BANK_SCAN_LIMIT;
  for (const name of candidates) {
    if (have.has(name)) {
      continue;
    }
    if (scanned >= limit) {
      break;
    }
    scanned += 1;
    try {
      // info 损坏 bank（probe 抛错）静默跳过，不拖垮主召回
      if (await params.probeBank(name)) {
        extras.push(name);
      }
    } catch {
      continue;
    }
  }
  return extras.length === 0 ? params.resolvedBanks : [...params.resolvedBanks, ...extras];
}
