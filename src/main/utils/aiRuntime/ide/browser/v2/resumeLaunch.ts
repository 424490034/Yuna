// info Browser Relay v2 启动恢复参数消费：解析原生宿主传入的会话文件路径并接入既有恢复逻辑
// info 无参数时保持原有启动行为；非法参数 fail-loud 且不记录路径等敏感内容

import path from 'node:path';

import { selectPanelSessionResume, type PanelSessionFallback } from './sessionResume';

/** 原生宿主恢复启动参数前缀（与 host-core 产出的格式保持一致） */
export const PANEL_RESUME_LAUNCH_PREFIX = '--yuna-browser-resume=';

/** 会话路径长度上限 */
const MAX_RESUME_PATH_LENGTH = 4096;

/** 判断路径是否包含控制字符 */
function hasResumePathControlCharacter(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** 路径中的 URL 协议前缀 */
const RESUME_PATH_URL = /^[a-z][a-z0-9+.-]*:\/\//i;

/** 恢复参数消费状态 */
export type PanelResumeLaunchStatus = 'none' | 'resumed' | 'invalid' | 'fallback' | 'error';

/** 恢复参数解析结果 */
export interface PanelResumeLaunchParse {
  /** 是否携带恢复参数 */
  present: boolean;
  /** 规范化后的绝对路径 */
  path?: string;
  /** 被拒绝原因 */
  reason?: string;
}

/** 恢复参数消费结果 */
export interface PanelResumeLaunchResult {
  /** 消费状态 */
  status: PanelResumeLaunchStatus;
  /** 规范化后的会话路径 */
  path?: string;
  /** 失败或回退原因 */
  reason?: string;
  /** 历史会话未命中时的回退原因 */
  fallback?: PanelSessionFallback;
}

/** 恢复参数校验选项 */
export interface PanelResumeLaunchOptions {
  /** 用户主目录（用于展开 ~） */
  home?: string;
  /** 允许的会话根目录，缺省不限制目录范围 */
  roots?: readonly string[];
  /** 已知历史会话列表，缺省时信任调用方路径 */
  sessions?: unknown;
  /** 当前时间 */
  now?: number;
  /** 会话有效期 */
  maxAgeMs?: number;
}

/** 恢复日志接口，便于注入与断言 */
export interface PanelResumeLaunchLog {
  /** 成功日志 */
  info(message: string): void;
  /** 失败日志 */
  error(message: string): void;
}

/** 消费恢复参数输入 */
export interface ConsumePanelResumeLaunchInput {
  /** 命令行参数 */
  argv: readonly string[];
  /** 校验选项 */
  options?: PanelResumeLaunchOptions;
  /** 既有会话恢复动作 */
  restore(sessionPath: string): Promise<void> | void;
  /** 日志实现 */
  log?: PanelResumeLaunchLog;
}

/** 默认日志实现 */
const DEFAULT_LOG: PanelResumeLaunchLog = {
  info: (message) => console.info(`[browserRelay] ${message}`),
  error: (message) => console.error(`[browserRelay] ${message}`),
};

/** 展开路径开头的用户主目录 */
function expandResumeHome(value: string, home: string | undefined): string {
  if (!home) {
    return value;
  }
  if (value === '~') {
    return home;
  }
  if (value.startsWith('~/') || value.startsWith('~\\')) {
    return path.join(home, value.slice(2));
  }
  return value;
}

/** 判断规范化路径是否位于允许根目录内 */
export function isResumePathWithinRoots(target: string, roots: readonly string[]): boolean {
  const resolved = path.resolve(target);
  return roots.some((root) => {
    if (root.length === 0) {
      return false;
    }
    const relative = path.relative(path.resolve(root), resolved);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
}

/** 读取命令行中的恢复参数原始值；未携带时返回 null */
function readResumeArgValue(argv: readonly string[]): string | null {
  let raw: string | null = null;
  for (const arg of argv) {
    if (typeof arg === 'string' && arg.startsWith(PANEL_RESUME_LAUNCH_PREFIX)) {
      raw = arg.slice(PANEL_RESUME_LAUNCH_PREFIX.length);
    }
  }
  return raw;
}

/** 校验会话文件路径：绝对路径且不含控制字符、URL 前缀或越权片段 */
function validateResumePath(value: string, options: PanelResumeLaunchOptions): string | null {
  if (value.length === 0 || value.length > MAX_RESUME_PATH_LENGTH) {
    return null;
  }
  if (hasResumePathControlCharacter(value) || RESUME_PATH_URL.test(value)) {
    return null;
  }
  const expanded = expandResumeHome(value, options.home);
  if (!path.isAbsolute(expanded) || /^\\\\[.?]\\/.test(expanded)) {
    return null;
  }
  const segments = expanded.split(/[\\/]+/);
  if (segments.some((segment) => segment === '..')) {
    return null;
  }
  const normalized = path.normalize(expanded);
  if (normalized === '.' || normalized.length === 0) {
    return null;
  }
  return normalized;
}

/** 解析启动恢复参数：未携带返回 present=false，非法路径返回拒绝原因 */
export function parsePanelResumeLaunchArg(
  argv: readonly string[],
  options: PanelResumeLaunchOptions = {},
): PanelResumeLaunchParse {
  const raw = readResumeArgValue(argv);
  if (raw === null) {
    return { present: false };
  }
  if (raw.length === 0) {
    return { present: true, reason: 'empty' };
  }
  const safe = validateResumePath(raw, options);
  if (!safe) {
    return { present: true, reason: 'invalid-path' };
  }
  if (options.roots && options.roots.length > 0 && !isResumePathWithinRoots(safe, options.roots)) {
    return { present: true, reason: 'outside-roots' };
  }
  return { present: true, path: safe };
}

/** 消费启动恢复参数：有效时调用既有恢复逻辑，非法时失败且不调用恢复 */
export async function consumePanelResumeLaunch(
  input: ConsumePanelResumeLaunchInput,
): Promise<PanelResumeLaunchResult> {
  const options = input.options ?? {};
  const log = input.log ?? DEFAULT_LOG;
  const parsed = parsePanelResumeLaunchArg(input.argv, options);
  if (!parsed.present) {
    return { status: 'none' };
  }
  if (!parsed.path) {
    // info 非法参数直接失败，不静默回退且不输出路径内容
    log.error(`会话恢复参数被拒绝: ${parsed.reason ?? 'invalid-path'}`);
    return { status: 'invalid', reason: parsed.reason ?? 'invalid-path' };
  }
  let target = parsed.path;
  if (options.sessions !== undefined) {
    const selection = selectPanelSessionResume({
      sessions: options.sessions,
      resumeId: target,
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.maxAgeMs === undefined ? {} : { maxAgeMs: options.maxAgeMs }),
    });
    if (!selection.ok || !selection.session) {
      const fallback = selection.fallback ?? 'unknown-session';
      log.error(`会话恢复未命中，回退新会话: ${fallback}`);
      return {
        status: 'fallback',
        reason: fallback,
        ...(selection.fallback ? { fallback: selection.fallback } : {}),
      };
    }
    target = selection.session.path;
  }
  try {
    // info 启动 worker/daemon 前执行恢复，失败仅记录错误类型不输出敏感内容
    await input.restore(target);
    log.info('会话恢复完成');
    return { status: 'resumed', path: target };
  } catch (error) {
    log.error(`会话恢复失败: ${error instanceof Error ? error.name : 'unknown'}`);
    return { status: 'error', reason: 'restore-failed' };
  }
}
