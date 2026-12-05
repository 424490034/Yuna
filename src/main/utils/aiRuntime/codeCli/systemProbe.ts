// info 系统 PATH 已安装 CLI 探测（availability.source=system 语义）
// info 识别用户系统已有安装，避免面板重复安装；命中即视为「已安装（系统）」，不参与升级/卸载
import { resolve } from 'node:path';
import { aiLogger } from '../../logger';
import { getRuntimeBinDir } from '../../binary/binaryEnv';
import { findCommandInShellEnv, getShellEnv, refreshShellEnv } from '../../shellEnv';

// info 进程级缓存：executable -> 系统路径 | null（声明式缓存本次会话探测结果）
const SYSTEM_PROBE_CACHE = new Map<string, string | null>();
// info 进行中的探测 promise（并发去重，避免多入口同时触发重复 spawn）
const SYSTEM_PROBE_INFLIGHT = new Map<string, Promise<string | null>>();

/**
 * 判断候选路径是否位于自家运行时目录内
 * mise 托管安装（shims/installs/mise 数据）与 bundled 二进制均在 ~/.yuan-platform/bin 下，
 * 命中应归为托管安装（managed），不算系统来源
 */
function isUnderOwnPrefix(candidate: string): boolean {
  const own = resolve(getRuntimeBinDir());
  const c = resolve(candidate);
  const lower = (s: string) => (process.platform === 'win32' ? s.toLowerCase() : s);
  const sep = process.platform === 'win32' ? '\\' : '/';
  const ownNorm = lower(own);
  const cNorm = lower(c);
  return cNorm === ownNorm || cNorm.startsWith(ownNorm + sep);
}

/**
 * 探测系统 PATH 上的 CLI 可执行文件（排除自家前缀）
 * 命中返回系统绝对路径；未命中返回 null。异常记录日志后降级为未命中。
 * info transport 随主入口静态加载，此处直接静态引入（rolldown 下动态 import 静态可达模块
 * info 会触发跨 chunk 孤儿符号 panic，见 OAUTH_CALLBACK_TIMEOUT_MS 案例）
 */
async function doProbe(executable: string): Promise<string | null> {
  try {
    // info 用登录 shell 完整环境解析 PATH（GUI 进程 env 可能缺失用户 shell 配置）
    const env = await getShellEnv();
    const found = await findCommandInShellEnv(executable, env);
    if (!found) return null;
    if (isUnderOwnPrefix(found)) return null;
    return found;
  } catch (err) {
    // info 探测失败留痕：静默吞错会导致系统安装识别整链失效且无从排查
    aiLogger.warn(`[SystemProbe] 探测系统可执行文件失败(${executable}): ${String(err)}`);
    return null;
  }
}

/**
 * 探测系统安装（带缓存与并发去重）
 */
export async function probeSystemExecutable(executable: string): Promise<string | null> {
  if (SYSTEM_PROBE_CACHE.has(executable)) {
    return SYSTEM_PROBE_CACHE.get(executable) ?? null;
  }
  const inFlight = SYSTEM_PROBE_INFLIGHT.get(executable);
  if (inFlight) return inFlight;

  const promise = doProbe(executable);
  SYSTEM_PROBE_INFLIGHT.set(executable, promise);
  try {
    const result = await promise;
    SYSTEM_PROBE_CACHE.set(executable, result);
    return result;
  } finally {
    SYSTEM_PROBE_INFLIGHT.delete(executable);
  }
}

// info 系统探测刷新 TTL（进入面板默认走 TTL，避免每次重读注册表 + 重探 PATH）
const SYSTEM_PROBE_REFRESH_TTL_MS = 30_000;

// info 上次刷新时间戳（TTL 判定依据；clearSystemProbeCache 归零）
let lastRefreshAt = 0;

// info 清空系统探测缓存（测试/会话切换用）
export function clearSystemProbeCache(): void {
  SYSTEM_PROBE_CACHE.clear();
  SYSTEM_PROBE_INFLIGHT.clear();
  lastRefreshAt = 0;
}

// info 失效系统探测缓存并刷新 shell 环境
// info 默认走 TTL：窗口内复用已探测结果，避免面板每次进入都触发 reg/where 子进程风暴；
// info force：安装/升级/卸载后强制失效并重读（防止复用旧 PATH 判定）
export async function refreshSystemProbe(opts?: { force?: boolean }): Promise<void> {
  const force = opts?.force === true;
  // info TTL 内且非强制：保留现有探测缓存直接返回
  if (!force && lastRefreshAt > 0 && Date.now() - lastRefreshAt < SYSTEM_PROBE_REFRESH_TTL_MS) {
    return;
  }
  clearSystemProbeCache();
  try {
    await refreshShellEnv();
  } catch (err) {
    // info 刷新失败不阻断：下一次探测会重新获取 shell 环境，留痕便于排查
    aiLogger.warn(`[SystemProbe] 刷新 shell 环境失败: ${String(err)}`);
  } finally {
    // info 记录刷新时间（失败也记录，避免短时间反复重读造成风暴）
    lastRefreshAt = Date.now();
  }
}
