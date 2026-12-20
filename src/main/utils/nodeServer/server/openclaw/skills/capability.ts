/**
 * ClawHub 能力探测
 * 探测 ClawHub 市场网络可达性与 CLI 配置是否齐全，供渲染层做能力门控
 */
import { existsSync } from 'node:fs';
import { deadline } from '@deepseek-ai/dsh-timeout';
import { getClawHubCliBinPath, getClawHubCliEntryPath } from '../../../../openclaw/utils/paths';
import { getClawHubService } from '../instance';

/* ClawHub 市场基础地址与探测超时 */
const CLAWHUB_PROBE_URL = 'https://clawhub.ai/api/v1/skills?limit=1';
const CLAWHUB_PROBE_TIMEOUT_MS = 5_000;

/** 能力探测结果 */
export interface ClawHubCapabilityResult {
  success: boolean;
  capability?: {
    mode: 'remote' | 'local-only' | 'unavailable';
    canSearch: boolean;
    canInstall: boolean;
    reason?: string;
    networkReachable?: boolean;
    cliConfigured?: boolean;
  };
  error?: string;
}

/**
 * 探测 ClawHub 市场能力
 * - 网络可达：GET /api/v1/skills 在超时内返回合法 JSON
 * - CLI 配置：clawhub 可执行文件 / 入口脚本存在
 */
export default async function (): Promise<ClawHubCapabilityResult> {
  /* CLI 配置检测 */
  const cliBinPath = getClawHubCliBinPath();
  const cliEntryPath = getClawHubCliEntryPath();
  const cliConfigured = existsSync(cliBinPath) || existsSync(cliEntryPath);

  /* 网络可达检测 */
  const probeDeadline = deadline(undefined, CLAWHUB_PROBE_TIMEOUT_MS, 'CLAWHUB_PROBE_TIMEOUT');
  let networkReachable = false;

  try {
    const response = await fetch(CLAWHUB_PROBE_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: probeDeadline.signal,
    });
    const contentType = response.headers.get('content-type')?.toLowerCase() || '';
    networkReachable = response.ok && contentType.includes('application/json');
  } catch {
    networkReachable = false;
  } finally {
    probeDeadline[Symbol.dispose]();
  }

  /* 组合能力判定：网络可达即可搜索/安装（安装走 CLI，需要 CLI 配置） */
  const canSearch = networkReachable;
  const canInstall = networkReachable && cliConfigured;

  const mode: 'remote' | 'local-only' | 'unavailable' = canInstall
    ? 'remote'
    : canSearch
      ? 'local-only'
      : 'unavailable';

  const reason = !networkReachable
    ? 'clawhub-network-unreachable'
    : !cliConfigured
      ? 'clawhub-cli-not-configured'
      : undefined;

  /* 实例化服务以触发 CLI 路径解析（与安装/列表使用同一套配置） */
  try {
    getClawHubService();
  } catch {
    /* 服务实例化失败不影响探测结果返回 */
  }

  return {
    success: true,
    capability: {
      mode,
      canSearch,
      canInstall,
      reason,
      networkReachable,
      cliConfigured,
    },
  };
}
