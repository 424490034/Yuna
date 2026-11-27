// info MCP 数据面选择器：决定一个 server 走 host 还是 legacy
// info 选择依据：显式模式、server 传输/信任/内置事实、以及运行期 host 失败回退记录
// info 默认 legacy（保持既有链路稳定）；auto/host 通过环境变量或显式设置开启

import type { McpServerConfig } from '../types';
import type { McpDataPlaneDecision, McpDataPlaneMode } from './types';

// info 运行期回退记录：host 失败后固定降级 legacy，直到显式重置
const hostFailures = new Map<string, string>();

// info 测试/嵌入方显式覆盖模式
let modeOverride: McpDataPlaneMode | undefined;

// info 读取生效模式：显式覆盖 > 环境变量 > 默认 legacy
export function getMcpDataPlaneMode(): McpDataPlaneMode {
  if (modeOverride) return modeOverride;
  const env = process.env.YUNA_MCP_DATA_PLANE;
  if (env === 'legacy' || env === 'host' || env === 'auto') return env;
  return 'legacy';
}

// info 显式设置模式；传 undefined 恢复默认
export function setMcpDataPlaneMode(mode: McpDataPlaneMode | undefined): void {
  modeOverride = mode;
}

// info 判断 server 是否具备走 host 的能力
// info host 不处理 inMemory/内置、未信任 stdio；远程 server 交给 host，鉴权失败由回退兜底
export function isHostEligible(config: McpServerConfig): { eligible: boolean; reason: string } {
  if (config.isBuiltin || config.builtinId || config.transport === 'inMemory') {
    return { eligible: false, reason: 'builtin/inMemory 只走 legacy' };
  }
  if (config.transport === 'stdio') {
    if (!config.command) return { eligible: false, reason: 'stdio 缺少 command' };
    if (config.isTrusted !== true) return { eligible: false, reason: 'stdio 未信任，legacy 处理信任门' };
    return { eligible: true, reason: '已信任 stdio' };
  }
  if (!config.baseUrl) return { eligible: false, reason: '远程 server 缺少 baseUrl' };
  return { eligible: true, reason: '远程 server' };
}

// info 解析一个 server 的实际执行栈
export function resolveDataPlaneDecision(config: McpServerConfig): McpDataPlaneDecision {
  const mode = getMcpDataPlaneMode();
  if (mode === 'legacy') return { target: 'legacy', reason: 'legacy 模式' };
  const failure = hostFailures.get(config.id);
  if (failure) return { target: 'legacy', reason: `host 已回退：${failure}` };
  const eligibility = isHostEligible(config);
  if (!eligibility.eligible) return { target: 'legacy', reason: eligibility.reason };
  return { target: 'host', reason: `${mode} 模式：${eligibility.reason}` };
}

// info host 运行失败：按 server 粒度记录回退原因
export function markHostFailure(serverId: string, reason: string): void {
  hostFailures.set(serverId, reason);
}

// info 清除单个 server 的回退记录（重连/配置变更后）
export function clearDataPlaneDecision(serverId: string): void {
  hostFailures.delete(serverId);
}

// info 清空全部回退记录（测试/全局重置）
export function resetDataPlaneDecisions(): void {
  hostFailures.clear();
}
