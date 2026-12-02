/**
 * petApiState — 桌宠对外 API 的叶子化状态缓存与长轮询。
 *
 * 与 petDesktopStateCache（实例快照）互补：本模块按「区块 + 实例」两级叶子维护版本号，
 * 外部驱动按 since 计数器长轮询，任一叶变化立即返回，避免空转。
 */

/** 区块叶名称（全局状态分区） */
export type PetApiSectionKey =
  | 'balance'
  | 'workStatus'
  | 'notify'
  | 'config'
  | 'menu'
  | 'focusSession'
  | 'env';

/** 实例叶名称（每个宠物实例的状态分区） */
export type PetApiPetLeafKey = 'say' | 'anim' | 'position' | 'throw' | 'lock' | 'sleep';

/** 单叶数据（版本号 + 负载） */
export interface PetApiLeaf<T = unknown> {
  /** 版本号（每次写入单调递增） */
  counter: number;
  /** 叶子负载 */
  data: T;
}

/** 全局区块表 */
export type PetApiSections = Record<PetApiSectionKey, PetApiLeaf>;

/** 单实例叶表 */
export type PetApiPetLeaves = Record<PetApiPetLeafKey, PetApiLeaf>;

/** 完整状态（对外 state 响应体） */
export interface PetApiState {
  /** 全局区块 */
  sections: PetApiSections;
  /** 实例状态（petId → 叶表） */
  pets: Record<string, PetApiPetLeaves>;
}

/** 长轮询 since 计数器（与 state 结构同形，仅取计数） */
export interface PetApiSince {
  /** 区块计数 */
  sections: Partial<Record<PetApiSectionKey, number>>;
  /** 实例叶计数 */
  pets: Record<string, Partial<Record<PetApiPetLeafKey, number>>>;
}

/** 长轮询结果 */
export interface PetApiStateResult {
  /** 是否首拉（调用方只记基线不渲染） */
  initial: boolean;
  /** 当前状态 */
  state: PetApiState;
}

/** 区块叶名清单（用于初始化） */
const SECTION_KEYS: PetApiSectionKey[] = [
  'balance',
  'workStatus',
  'notify',
  'config',
  'menu',
  'focusSession',
  'env',
];

/** 实例叶名清单（用于初始化） */
const PET_LEAF_KEYS: PetApiPetLeafKey[] = ['say', 'anim', 'position', 'throw', 'lock', 'sleep'];

/** 空叶（版本 0，负载 null） */
const emptyLeaf = (): PetApiLeaf => ({ counter: 0, data: null });

/** 新区块表 */
const createSections = (): PetApiSections => {
  /** 结果表 */
  const sections = {} as PetApiSections;
  for (const key of SECTION_KEYS) {
    sections[key] = emptyLeaf();
  }
  return sections;
};

/** 新实例叶表 */
const createPetLeaves = (): PetApiPetLeaves => {
  /** 结果表 */
  const leaves = {} as PetApiPetLeaves;
  for (const key of PET_LEAF_KEYS) {
    leaves[key] = emptyLeaf();
  }
  return leaves;
};

/** 区块表实例 */
let sections = createSections();

/** 实例叶表实例 */
let pets: Record<string, PetApiPetLeaves> = {};

/** 长轮询等待者（任一叶变化全部唤醒） */
const waiters = new Set<() => void>();

/** 唤醒全部等待者 */
const wakeAll = (): void => {
  for (const finish of waiters) {
    finish();
  }
  waiters.clear();
};

/** 取或创建实例叶表 */
const ensurePetLeaves = (petId: string): PetApiPetLeaves => {
  const existing = pets[petId];
  if (existing) {
    return existing;
  }
  const created = createPetLeaves();
  pets[petId] = created;
  return created;
};

/**
 * 写入区块叶（版本号自增并唤醒等待者）
 * @param section 区块名
 * @param data 负载
 */
export function pushPetApiSection(section: PetApiSectionKey, data: unknown): void {
  const leaf = sections[section];
  if (!leaf) {
    return;
  }
  leaf.counter += 1;
  leaf.data = data;
  wakeAll();
}

/**
 * 写入实例叶（实例不存在时自动建档）
 * @param petId 实例 id
 * @param leaf 叶名
 * @param data 负载
 */
export function pushPetApiPetLeaf(petId: string, leaf: PetApiPetLeafKey, data: unknown): void {
  /** 归一实例 id */
  const key = petId.trim();
  if (!key) {
    return;
  }
  /** 目标叶 */
  const target = ensurePetLeaves(key)[leaf];
  if (!target) {
    return;
  }
  target.counter += 1;
  target.data = data;
  wakeAll();
}

/** 读取当前完整状态（深拷贝叶表，避免调用方改动缓存） */
export function getPetApiStateSnapshot(): PetApiState {
  /** 区块副本 */
  const sectionCopy = {} as PetApiSections;
  for (const key of SECTION_KEYS) {
    sectionCopy[key] = { ...sections[key] };
  }
  /** 实例副本 */
  const petCopy: Record<string, PetApiPetLeaves> = {};
  for (const [petId, leaves] of Object.entries(pets)) {
    /** 单实例叶副本 */
    const leafCopy = {} as PetApiPetLeaves;
    for (const key of PET_LEAF_KEYS) {
      leafCopy[key] = { ...leaves[key] };
    }
    petCopy[petId] = leafCopy;
  }
  return { sections: sectionCopy, pets: petCopy };
}

/**
 * 判断 since 是否为「首拉」。
 *
 * 首拉由「调用方未提供 since」判定：提供了 since（即便计数全 0）说明已在跟踪状态，
 * 直接按差异比较返回，避免把客户端基线误当成首拉而丢一次变更。
 */
export const isInitialSince = (since: PetApiSince | undefined): boolean =>
  !since || typeof since !== 'object';

/**
 * 判断相对 since 是否有任一叶版本前进
 * @param state 当前状态
 * @param since 基线计数
 * @returns 是否发生变化
 */
export const hasStateChanged = (state: PetApiState, since: PetApiSince | undefined): boolean => {
  if (!since || typeof since !== 'object') {
    return true;
  }
  for (const key of SECTION_KEYS) {
    const baseline = since.sections?.[key] ?? 0;
    if (state.sections[key].counter > baseline) {
      return true;
    }
  }
  for (const [petId, leaves] of Object.entries(state.pets)) {
    /** 该实例的基线叶表 */
    const baselineLeaves = since.pets?.[petId];
    for (const key of PET_LEAF_KEYS) {
      const baseline = baselineLeaves?.[key] ?? 0;
      if (leaves[key].counter > baseline) {
        return true;
      }
    }
  }
  return false;
};

/**
 * 长轮询等待状态变化
 * @param since 基线计数（缺失=首拉，立即返回）
 * @param timeoutMs 最长等待（毫秒）
 * @returns 首拉标记与当前状态
 */
export function waitPetApiStateSince(
  since: PetApiSince | undefined,
  timeoutMs: number,
): Promise<PetApiStateResult> {
  /** 首拉直接返回当前状态 */
  if (isInitialSince(since)) {
    return Promise.resolve({ initial: true, state: getPetApiStateSnapshot() });
  }
  /** 当前状态 */
  const current = getPetApiStateSnapshot();
  if (hasStateChanged(current, since)) {
    return Promise.resolve({ initial: false, state: current });
  }
  return new Promise((resolve) => {
    /** 完成标记（防唤醒与超时重复 resolve） */
    let done = false;
    /** 完成器 */
    const finish = (): void => {
      if (done) {
        return;
      }
      done = true;
      waiters.delete(finish);
      clearTimeout(timer);
      resolve({ initial: false, state: getPetApiStateSnapshot() });
    };
    /** 超时定时器 */
    const timer = setTimeout(finish, Math.max(0, timeoutMs));
    waiters.add(finish);
  });
}

/** 重置缓存（单测隔离用） */
export function resetPetApiState(): void {
  sections = createSections();
  pets = {};
  for (const finish of waiters) {
    finish();
  }
  waiters.clear();
}
