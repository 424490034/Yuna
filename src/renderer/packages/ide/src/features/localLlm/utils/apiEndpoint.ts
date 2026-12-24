/**
 * 本地 OpenAI 统一接口端口展示计算（运行中优先用实际监听端口，未运行显示配置端口）。
 */

// 端口展示结果
export interface UnifiedApiPortView {
  // 实际监听端口（未运行时为 null）
  listeningPort: number | null;
  // 用于展示与复制的端口数字（未运行时回退为配置端口）
  displayPort: number;
  // 完整 /v1 基础地址
  baseUrl: string;
}

// 计算端口展示值（避免未运行出现 — 或地址消失，也避免运行中显示未生效的旧配置端口）
export function resolveUnifiedApiPort(
  status: { running: boolean; port: number | null },
  configuredPort: number,
): UnifiedApiPortView {
  const listeningPort = status.running && typeof status.port === 'number' && status.port > 0 ? status.port : null;
  const displayPort = listeningPort ?? configuredPort;
  return {
    listeningPort,
    displayPort,
    baseUrl: `http://127.0.0.1:${displayPort}/v1`,
  };
}
