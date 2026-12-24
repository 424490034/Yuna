/**
 * DEV 环境调试日志（生产构建完全静默）。
 *
 * 默认静默：DevTools 打开时高频 `console.log` 的对象序列化开销巨大（实测 3 秒 600+ 条，
 * 每帧 80-110ms CPU 空转），因此 DEV 下也需要显式打开开关才输出；
 * 需要调试时在 DevTools 执行 `localStorage.setItem('YUNA_DEBUG_LOG', '1')` 后刷新，
 * 关闭：`localStorage.removeItem('YUNA_DEBUG_LOG')`。
 *
 * 另带折叠能力：首参 `[tag]` 前缀的调用在窗口期内重复只计数，
 * 窗口结束打印一次 `tag (xN in 1000ms)` 汇总。
 */

import { isDevEnv } from '../components/panel/devEnv';
import { readLocal } from './localStore';

/** localStorage 开关键（与 agentSegmentDebug 相同模式） */
const STORAGE_KEY = 'YUNA_DEBUG_LOG';

/** 折叠窗口时长（毫秒） */
const COLLAPSE_WINDOW_MS = 1000;

/** 开关读取缓存（读一次即可；开关变更需刷新页面生效） */
let enabledCache: boolean | null = null;

/** 窗口期内重复日志折叠状态：tag → 计数与窗口定时器 */
const collapseByTag = new Map<
  string,
  { count: number; timer: ReturnType<typeof setTimeout> | null }
>();

/**
 * 调试日志开关：生产构建恒静默；DEV 下读 localStorage 开关（读一次缓存）
 * @returns 是否允许输出
 */
function enabled(): boolean {
  if (!isDevEnv) {
    return false;
  }
  if (enabledCache !== null) {
    return enabledCache;
  }
  try {
    enabledCache = readLocal(STORAGE_KEY) === '1';
  } catch {
    enabledCache = false;
  }
  return enabledCache;
}

/**
 * 从日志首参提取折叠 tag：`[tag]` 形式取到 `]` 为止；其余返回 null（不折叠）
 * @param first 第一个日志参数
 * @returns 折叠 tag 或 null
 */
function extractTag(first: unknown): string | null {
  if (typeof first !== 'string' || !first.startsWith('[')) {
    return null;
  }
  const end = first.indexOf(']');
  if (end <= 1) {
    return null;
  }
  return first.slice(0, end + 1);
}

/**
 * DEV 调试日志（开关默认关；`localStorage.setItem('YUNA_DEBUG_LOG', '1')` 后刷新开启）。
 * 首参带 `[tag]` 前缀的调用按 tag 折叠：窗口期内重复只计数，窗口结束打印一次汇总。
 * @param args 日志参数
 */
export function debugLog(...args: unknown[]): void {
  if (!enabled()) {
    return;
  }
  // 无 `[tag]` 前缀：逐条输出（低频调试信息不折叠）
  const tag = extractTag(args[0]);
  if (!tag) {
    // eslint-disable-next-line no-console
    console.log(...args);
    return;
  }
  const entry = collapseByTag.get(tag);
  if (entry) {
    // 窗口期内重复：仅累计次数
    entry.count += 1;
    return;
  }
  // 窗口期首次：立即输出本条，登记折叠窗口
  // eslint-disable-next-line no-console
  console.log(...args);
  const fresh: { count: number; timer: ReturnType<typeof setTimeout> | null } = {
    count: 0,
    timer: null,
  };
  fresh.timer = setTimeout(() => {
    const cur = collapseByTag.get(tag);
    collapseByTag.delete(tag);
    if (cur && cur.count > 0) {
      // eslint-disable-next-line no-console
      console.log(`${tag} (x${cur.count + 1} in ${COLLAPSE_WINDOW_MS}ms)`);
    }
  }, COLLAPSE_WINDOW_MS);
  collapseByTag.set(tag, fresh);
}
