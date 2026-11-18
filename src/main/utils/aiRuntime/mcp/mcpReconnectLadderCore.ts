/**
 * mcpReconnectLadderCore — MCP 重连退避纯核心
 * stdio/inMemory：有限梯子（1/2/4/8/16s），耗尽返回 null → crashed 等人工。
 * 远程（sse/streamableHttp）：梯子耗尽转无限自愈退避（15s 指数 → 5min 封顶），
 * 无人值守场景网络恢复后自动重连，无需人工干预。
 */

// info 远程自愈退避基数（15s 起步）
export const REMOTE_SELF_HEAL_BASE_MS = 15_000;
// info 远程自愈退避封顶（5min）
export const REMOTE_SELF_HEAL_MAX_MS = 5 * 60_000;

// info 有限重连梯子（毫秒）：stdio/inMemory 用；首跳 500ms 快速恢复瞬断
export const RECONNECT_LADDER_MS = [500, 1000, 2000, 4000] as const;

/** 判断传输类型是否为远程连接（sse/streamableHttp） */
export function isRemoteTransport(transport: string): boolean {
  return transport === 'sse' || transport === 'streamableHttp';
}

/**
 * 计算第 attempts 次重连的延迟毫秒数。
 * 梯子内按 500ms/1s/2s/4s 表；梯子耗尽后非远程返回 null（crashed），
 * 远程转 15s 指数自愈（5min 封顶）。
 * @param transport 传输类型
 * @param attempts 已尝试次数（0 起计）
 * @returns 延迟毫秒；非远程梯子耗尽时 null
 */
export function computeReconnectDelayMs(transport: string, attempts: number): number | null {
  if (attempts < RECONNECT_LADDER_MS.length) {
    return RECONNECT_LADDER_MS[attempts];
  }
  if (!isRemoteTransport(transport)) {
    return null;
  }
  const shift = attempts - RECONNECT_LADDER_MS.length;
  const delay = REMOTE_SELF_HEAL_BASE_MS * 2 ** shift;
  return Math.min(delay, REMOTE_SELF_HEAL_MAX_MS);
}
