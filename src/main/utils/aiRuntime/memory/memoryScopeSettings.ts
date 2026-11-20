/**
 * memoryScopeSettings — 记忆/知识库作用域与限额配置面（纯函数层）
 *
 * 职责（W4 知识库等价层）：
 * - bank 稳定派生：projectBankSegment 以项目根单一输入派生 bank id（不依赖 git root 等
 *   易变输入，同 root 跨进程同 id）；超长名 64 字符截断加确定性 hash 后缀；
 *   computeBankScope 按三种作用域给出写入/召回 bank 布局；
 * - 注入/召回限额配置面：truncateApproxTokens 按 token*4 字符折算截断；
 *   resolveMemoryInjectionLimits 汇集召回条数/上下文轮数/查询长度/注入 token 上限
 *   （带下限保护），项目记忆模块散落的阈值常量统一改源本文件。
 */

import * as path from 'node:path';

/** bank 作用域模式（global 共享 / per-project 项目隔离 / tagged 项目写+共享召回） */
export type MemoryBankScoping = 'global' | 'per-project' | 'per-project-tagged';

/** 共享 bank 缺省名（配置未指定或净化后为空时回退） */
const DEFAULT_SHARED_BANK = 'default';

/** bank 名长度上限（超长截断加 hash 后缀） */
const BANK_NAME_MAX_CHARS = 64;

/**
 * 稳定字符串哈希（base36；双 32 位 lane 拼 64 位，跨进程确定性）。
 * 供 bank id 派生与超长名截断后缀使用，替代宿主运行时私有能力。
 * @param input 待哈希字符串
 * @returns base36 哈希串
 */
export function stableStringHashBase36(input: string): string {
  /** lane1：标准偏移基数 */
  const hi = fnv1a32(input, 0x811c9dc5);
  /** lane2：异化偏移基数（同算法不同种子，扩大碰撞距离） */
  const lo = fnv1a32(input, 0x19dc5811);
  /** 双 lane 拼 64 位后转 base36 */
  const combined = (BigInt(hi) << 32n) | BigInt(lo);
  return combined.toString(36);
}

/** FNV-1a 32 位哈希单 lane 计算 */
function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * bank 名净化：非字母数字连字符下划线折叠为连字符，剥离首尾连字符。
 * @param value 原始配置名
 * @returns 净化后名称；空白/纯符号返回 undefined
 */
export function sanitizeBankName(value: string | undefined): string | undefined {
  const raw = value?.trim();
  if (!raw) {
    return undefined;
  }
  const sanitized = raw.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return sanitized ? limitBankName(sanitized) : undefined;
}

/**
 * bank 名限长：64 字符以内原样返回；超长截断为「前缀-hash」确定性形态。
 * @param name 原 bank 名
 * @returns 限长后的 bank 名
 */
export function limitBankName(name: string): string {
  if (name.length <= BANK_NAME_MAX_CHARS) {
    return name;
  }
  const hash = stableStringHashBase36(name);
  const prefixLength = Math.max(1, BANK_NAME_MAX_CHARS - 1 - hash.length);
  const prefix = name.slice(0, prefixLength).replace(/-+$/g, '') || 'bank';
  return `${prefix}-${hash}`;
}

/**
 * 稳定项目标识段：`<净化目录名>-<hash36>`，输入只依赖项目根路径。
 * 记忆库与项目存储按同一约定派生目录键，保证两套子系统寻址一致。
 * @param projectRoot 项目根绝对路径
 * @returns 项目 bank 标识段
 */
export function projectBankSegment(projectRoot: string): string {
  const resolved = path.resolve(projectRoot || '.');
  const project = sanitizeBankName(path.basename(resolved)) ?? 'default';
  return limitBankName(`${project}-${stableStringHashBase36(resolved)}`);
}

/**
 * 项目 bank id 派生：配置前缀（可选）+ 项目标识段，整体限长。
 * @param configured 配置的 bank 名前缀（缺省无前缀）
 * @param cwd 会话工作目录
 * @returns 项目 bank id
 */
export function projectBankId(configured: string | undefined, cwd: string): string {
  const project = projectBankSegment(path.resolve(cwd || '.'));
  const base = sanitizeBankName(configured);
  return limitBankName(base ? `${base}-${project}` : project);
}

/** bank 作用域解析结果（写入面 + 召回面） */
export interface MemoryBankScope {
  /** 基础 bank（作用域解析前的共享基准） */
  baseBank: string;
  /** 本会话写入 bank */
  bank: string;
  /** 共享 bank 名 */
  globalBank: string;
  /** 留存（写入）bank 名 */
  retainBank: string;
  /** 召回可见 bank 集合 */
  recallBanks: readonly string[];
}

/**
 * 按作用域模式解析写入/召回 bank 布局：
 * - global：全部读写走单一共享 bank；
 * - per-project：项目 bank 隔离读写；
 * - per-project-tagged：项目 bank 写入，召回并入共享 bank。
 * @param configured 配置 bank 名（可空）
 * @param cwd 会话工作目录
 * @param scoping 作用域模式
 * @returns bank 作用域布局
 */
export function computeBankScope(
  configured: string | undefined,
  cwd: string,
  scoping: MemoryBankScoping,
): MemoryBankScope {
  const project = projectBankId(configured, cwd);
  const globalBank = sanitizeBankName(configured) ?? DEFAULT_SHARED_BANK;
  if (scoping === 'global') {
    return {
      baseBank: globalBank,
      bank: globalBank,
      globalBank,
      retainBank: globalBank,
      recallBanks: [globalBank],
    };
  }
  if (scoping === 'per-project') {
    return {
      baseBank: globalBank,
      bank: project,
      globalBank,
      retainBank: project,
      recallBanks: [project],
    };
  }
  return {
    baseBank: globalBank,
    bank: project,
    globalBank,
    retainBank: project,
    recallBanks: project === globalBank ? [project] : [project, globalBank],
  };
}

/**
 * 注入文本按近似 token 折算截断：上限 token 数 × 4 字符折算，超限截断收拢尾空白
 * 并追加省略号标记。
 * @param text 原文本
 * @param tokenLimit token 上限
 * @returns 截断后文本（未超限原样返回）
 */
export function truncateApproxTokens(text: string, tokenLimit: number): string {
  const maxChars = Math.max(0, Math.floor(tokenLimit) * 4);
  if (text.length <= maxChars) {
    return text;
  }
  return `${text.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}

/** 记忆注入/召回限额组（配置面汇聚结果） */
export interface MemoryInjectionLimits {
  /** 记忆摘要/召回注入共享 token 预算 */
  summaryInjectionTokenLimit: number;
  /** 召回注入 token 上限（召回面独立配置入口） */
  injectionTokenLimit: number;
  /** 单次召回最大条数 */
  recallLimit: number;
  /** 召回查询覆盖的上下文轮数 */
  recallContextTurns: number;
  /** 召回查询文本最大字符数 */
  recallMaxQueryChars: number;
  /** 自动留存间隔轮数 */
  retainEveryNTurns: number;
}

/** 限额缺省组（与记忆生态缺省一致） */
const DEFAULT_INJECTION_LIMITS: MemoryInjectionLimits = {
  summaryInjectionTokenLimit: 5000,
  injectionTokenLimit: 5000,
  recallLimit: 8,
  recallContextTurns: 3,
  recallMaxQueryChars: 4000,
  retainEveryNTurns: 4,
};

/** 限额下限（条数/轮数下限 1；token/字符下限 256） */
const LIMIT_MIN_ONE = 1;
const LIMIT_MIN_256 = 256;

/** 从设置快照读取点分键数值（非法值返回 undefined） */
function readNumericSetting(raw: Record<string, unknown> | undefined, key: string): number | undefined {
  const value = raw?.[key];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

/** 按下限保护归一单个限额值（非法回退缺省） */
function clampLimit(value: number | undefined, fallback: number, floor: number): number {
  if (value === undefined) {
    return fallback;
  }
  return Math.max(floor, Math.floor(value));
}

/**
 * 汇集记忆注入/召回限额配置面：从设置快照读取 memoryScope.* 点分键，
 * 非法值回退缺省组，全部值经下限保护。
 * @param raw 设置快照（可空）
 * @returns 限额组
 */
export function resolveMemoryInjectionLimits(
  raw?: Record<string, unknown>,
): MemoryInjectionLimits {
  return {
    summaryInjectionTokenLimit: clampLimit(
      readNumericSetting(raw, 'memoryScope.summaryInjectionTokenLimit'),
      DEFAULT_INJECTION_LIMITS.summaryInjectionTokenLimit,
      LIMIT_MIN_256,
    ),
    injectionTokenLimit: clampLimit(
      readNumericSetting(raw, 'memoryScope.injectionTokenLimit'),
      DEFAULT_INJECTION_LIMITS.injectionTokenLimit,
      LIMIT_MIN_256,
    ),
    recallLimit: clampLimit(
      readNumericSetting(raw, 'memoryScope.recallLimit'),
      DEFAULT_INJECTION_LIMITS.recallLimit,
      LIMIT_MIN_ONE,
    ),
    recallContextTurns: clampLimit(
      readNumericSetting(raw, 'memoryScope.recallContextTurns'),
      DEFAULT_INJECTION_LIMITS.recallContextTurns,
      LIMIT_MIN_ONE,
    ),
    recallMaxQueryChars: clampLimit(
      readNumericSetting(raw, 'memoryScope.recallMaxQueryChars'),
      DEFAULT_INJECTION_LIMITS.recallMaxQueryChars,
      LIMIT_MIN_256,
    ),
    retainEveryNTurns: clampLimit(
      readNumericSetting(raw, 'memoryScope.retainEveryNTurns'),
      DEFAULT_INJECTION_LIMITS.retainEveryNTurns,
      LIMIT_MIN_ONE,
    ),
  };
}
