// info 系统 PATH 已安装 CLI 探测（对齐原版 availability.source=system 语义）
// info 识别用户系统已有安装，避免面板重复安装；命中即视为「已安装（系统）」，不参与升级/卸载
import { resolve } from 'node:path';
import { getRuntimeBinDir } from '../../binary/binaryEnv';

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
 * 命中返回系统绝对路径；未命中返回 null。任何异常静默降级为未命中。
 * info 延迟 require mcp/transport：其依赖 undici，jest 环境缺少 MessagePort，
 * info 顶层引入会连锁拖垮测试套件；运行时调用实际执行时才加载（模块级缓存，无性能损失）。
 */
async function doProbe(executable: string): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { findCommandInShellEnv, getShellEnv } = require('../mcp/transport') as {
      findCommandInShellEnv: (name: string, env?: Record<string, string | undefined>) => Promise<string | null>;
      getShellEnv: () => Promise<Record<string, string | undefined>>;
    };
    // info 用登录 shell 完整环境解析 PATH（GUI 进程 env 可能缺失用户 shell 配置）
    const env = await getShellEnv();
    const found = await findCommandInShellEnv(executable, env);
    if (!found) return null;
    if (isUnderOwnPrefix(found)) return null;
    return found;
  } catch {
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

// info 清空系统探测缓存（测试/会话切换用）
export function clearSystemProbeCache(): void {
  SYSTEM_PROBE_CACHE.clear();
  SYSTEM_PROBE_INFLIGHT.clear();
}

// info 失效系统探测缓存并刷新 shell 环境（安装/升级/卸载后调用）
// info 防止本次会话复用旧 PATH 下的探测结果（如用户新装系统 CLI 后仍判定未安装）
// info 延迟 require mcp/transport：避免 jest 环境顶层引入 undici/MessagePort 连锁问题
export async function refreshSystemProbe(): Promise<void> {
  clearSystemProbeCache();
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { refreshShellEnv } = require('../mcp/transport') as {
      refreshShellEnv: () => Promise<Record<string, string>>;
    };
    await refreshShellEnv();
  } catch {
    /* 刷新失败不阻断：下一次探测会重新获取 shell 环境 */
  }
}