/**
 * toolRuntimeSettingsCore — 工具运行时设置的类型与纯读取。
 *
 * 只覆盖三类设置面的契约读取：命令全局超时上限、图片自动缩放开关、工具拦截规则。
 * 注册项由设置目录维护方统一登记；本模块只做纯归一化，不写存储、不依赖 electron。
 */

/** 拦截规则在何种审批策略下生效 */
export type ToolInterceptorPolicy = 'prompt' | 'allow';

/** 工具拦截规则（按顺序评估；命中后拦截并回传引导信息） */
export interface ToolInterceptorRule {
  /** 目标工具名或通配模式（缺省 `*` 表示全部） */
  tools?: string | readonly string[];
  /** 命中后建议改用的替代工具（需在会话中可用） */
  suggestedTool?: string;
  /** 仅在指定审批策略下生效 */
  whenPolicy?: ToolInterceptorPolicy;
  /** 匹配工具调用的正则源（与 question 二选一或组合为预筛） */
  pattern?: string;
  /** 正则标志（如 `i` / `m`） */
  flags?: string;
  /** 交由判官模型评估的是/否问题 */
  question?: string;
  /** question 判定的最小命中概率（0–1） */
  threshold?: number;
  /** 命中后回传给模型的引导信息 */
  message: string;
}

/** 工具运行时设置快照 */
export interface ToolRuntimeSettings {
  /** 命令截止时间全局上限（秒；0 表示不设上限） */
  maxTimeoutSec: number;
  /** 图片关闭自动缩放（反义开关；仅显式 true 生效） */
  imagesNoAutoResize: boolean;
  /** 工具拦截规则（未配置为空数组） */
  toolInterceptorRules: ToolInterceptorRule[];
}

/** 读取普通对象记录 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** 读取非空字符串（去首尾空白） */
function readTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

/** 归一化命令全局超时上限：有限非负整数，其余回落 0（不设上限） */
export function normalizeToolMaxTimeoutSec(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return Math.min(Math.floor(raw), 24 * 60 * 60);
}

/** 归一化图片关闭自动缩放开关：仅显式 true 生效 */
export function normalizeImagesNoAutoResize(raw: unknown): boolean {
  return raw === true;
}

/** 归一化单条拦截规则（无引导信息或无可评估条件时丢弃） */
function normalizeToolInterceptorRule(raw: unknown): ToolInterceptorRule | null {
  const record = asRecord(raw);
  if (!record) {
    return null;
  }
  const message = readTrimmedString(record.message);
  const pattern = readTrimmedString(record.pattern);
  const question = readTrimmedString(record.question);
  // info 无引导信息或既无正则也无判官问题时，规则无法产生行为
  if (!message || (!pattern && !question)) {
    return null;
  }
  const toolsRaw = record.tools;
  const tools = Array.isArray(toolsRaw)
    ? toolsRaw
        .map((item) => readTrimmedString(item))
        .filter((item): item is string => item !== undefined)
    : readTrimmedString(toolsRaw);
  const suggestedTool = readTrimmedString(record.suggestedTool);
  const flags = readTrimmedString(record.flags);
  const threshold =
    typeof record.threshold === 'number' &&
    Number.isFinite(record.threshold) &&
    record.threshold >= 0 &&
    record.threshold <= 1
      ? record.threshold
      : undefined;
  const whenPolicy =
    record.whenPolicy === 'prompt' || record.whenPolicy === 'allow'
      ? record.whenPolicy
      : undefined;
  return {
    ...(tools !== undefined && (!Array.isArray(tools) || tools.length > 0) ? { tools } : {}),
    ...(suggestedTool ? { suggestedTool } : {}),
    ...(whenPolicy ? { whenPolicy } : {}),
    ...(pattern ? { pattern } : {}),
    ...(flags ? { flags } : {}),
    ...(question ? { question } : {}),
    ...(threshold !== undefined ? { threshold } : {}),
    message,
  };
}

/** 归一化拦截规则列表：非数组回落空，逐条丢弃不可用项 */
export function normalizeToolInterceptorRules(raw: unknown): ToolInterceptorRule[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .map((item) => normalizeToolInterceptorRule(item))
    .filter((item): item is ToolInterceptorRule => item !== null);
}

/**
 * 从设置根记录读取工具运行时设置（纯函数，不访问存储）。
 * @param root 设置根记录（形如 electron-store 的顶层对象）
 * @returns 归一化后的设置快照
 */
export function readToolRuntimeSettings(root: unknown): ToolRuntimeSettings {
  const record = asRecord(root);
  const tools = asRecord(record?.tools);
  const images = asRecord(record?.images);
  const interceptor = asRecord(record?.toolInterceptor);
  return {
    maxTimeoutSec: normalizeToolMaxTimeoutSec(tools?.maxTimeout),
    imagesNoAutoResize: normalizeImagesNoAutoResize(images?.noAutoResize),
    toolInterceptorRules: normalizeToolInterceptorRules(interceptor?.rules),
  };
}
