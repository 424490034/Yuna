/**
 * 本地 API 服务器：把已加载的本地模型以 OpenAI 兼容接口（/v1/models、/v1/chat/completions）暴露给其他程序。
 */

// 服务器设置
export interface ApiServerSettings {
  // 应用启动时自动启动
  autoStart: boolean;
  port: number;
  // localhost = 仅 127.0.0.1；lan = 所有网卡
  bind: 'localhost' | 'lan';
  // 空 = 不鉴权
  apiKey: string;
  cors: boolean;
  // 请求没指定模型时的默认模型；空 = 已加载的模型
  defaultModelId: string;
  // 请求的模型不在模型库时，用已加载 / 默认模型代替而不是 404
  unknownModelFallback: boolean;
  // 请求指定模型未加载时自动加载（关闭时未加载直接返回 409）
  autoLoadOnRequest?: boolean;
  // 空闲多少分钟自动卸载实例（0 = 不自动卸载）
  idleUnloadMinutes?: number;
}

// 默认设置
export const DEFAULT_API_SERVER_SETTINGS: ApiServerSettings = {
  autoStart: false,
  port: 8765,
  bind: 'localhost',
  apiKey: '',
  cors: true,
  defaultModelId: '',
  unknownModelFallback: false,
  autoLoadOnRequest: true,
  idleUnloadMinutes: 0,
};

// 请求日志
export interface ApiRequestLog {
  id: string;
  at: number;
  method: string;
  path: string;
  model?: string;
  requestedModel?: string;
  status?: number;
  durationMs?: number;
  stream?: boolean;
  promptTokens?: number;
  completionTokens?: number;
  tokensPerSecond?: number;
  // 首包延迟（毫秒；流式为首数据块到达时间）
  ttftMs?: number;
  error?: string;
}

// 服务器状态
export interface ApiServerStatus {
  running: boolean;
  port: number | null;
  // 监听地址（http://127.0.0.1:port 或 http://0.0.0.0:port）
  address: string | null;
}
